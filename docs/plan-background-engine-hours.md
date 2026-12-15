# План: фоновый учёт моточасов и автозапуск Santa Fe OBD Monitor на Teyes CC3

Статус: реализовано (2026-12-15), debug APK собран; живая проверка на Teyes CC3 — за пользователем. Пропущено: хук `__SANTA_FE_SERVICE_STOP__` не понадобился (используется существующий `__SANTA_FE_FLUSH_HOURS__`), нативный пинок таймера не добавлялся до замера троттлинга на устройстве.

## Цель

Закрыть сценарий «адаптер подключён постоянно, приложение может быть запущено или нет»: учёт моточасов должен работать непрерывно, пока ГУ включено, независимо от того, открыто ли окно приложения. Дополнительно — автозапуск при включении ГУ.

## Ответ по автозапуску при включении ГУ

- **Да, возможно.**
- Надёжная часть: `BroadcastReceiver` на `BOOT_COMPLETED` запускает foreground-сервис (`startForegroundService`), и сервис сам поднимает headless WebView-сессию с текущим TS-стеком. Это работает без видимого окна.
- Открытие `MainActivity` на экране при загрузке: на Android 10+ фоновый запуск Activity ограничен, поэтому `startActivity` из boot-receiver — best effort. На Teyes/FYT CC3 есть штатный список автозапуска приложений в настройках ГУ; при добавлении туда приложения оно открывается само при старте. Реализация будет пытаться открыть Activity и документировать шаг для CC3.
- **Нюанс USB-разрешения:** после перезагрузки ГУ Android заново запрашивает доступ к USB-адаптеру. Если Activity не открылся, диалог показать некому. Поэтому запрос разрешения — только при видимом Activity (или через штатную прошивку ГУ), с backoff в фоне; иначе цикл переподключения будет спамить диалогом.

## Архитектура (вариант A)

Один живой экземпляр WebView + `NativeObdBridge` + `UsbCh340Transport` принадлежит сессии, а не `MainActivity`. Foreground-сервис держит сессию и процесс в фоне; Activity только показывает/прячет этот же WebView. Вся логика моточасов остаётся в `web/src/domain/hours/EngineHoursTracker.ts`, без дублирования на Kotlin.

### 1. Android: `ObdSession`

- Новый singleton (например, `ObdSession.kt`), владеющий:
  - `WebView` с `WebViewAssetLoader` и `https://appassets.androidplatform.net/assets/www/index.html`;
  - `NativeObdBridge(UsbCh340Transport(applicationContext), ...)`;
  - колбэками доставки результатов JS и flush моточасов.
- `MainActivity`:
  - больше не создаёт и не уничтожает WebView/мост;
  - прикрепляет `session.webView` в контейнер при `onCreate`/`onStart`, открепляет при уходе в фон без `destroy()`;
  - `onDestroy` не вызывает `webView.destroy()` и `nativeBridge.dispose()`;
  - кнопка Back переводит задачу в фон (`moveTaskToBack(true)`), чтобы сессия оставалась живой;
  - сохраняет текущий flush моточасов в `onPause`/`onStop`, добавляет flush при остановке сервиса.
- Повторный запуск Activity не создаёт второй WebView и второй USB-мост.

### 2. Android: `EngineHoursService`

- Foreground-сервис с `START_STICKY`:
  - постоянное уведомление низкой важности «Учёт моточасов» (тап открывает `MainActivity`), канал уведомлений создаётся при старте;
  - при старте поднимает `ObdSession` (headless WebView), даже если Activity не открыт;
  - `PARTIAL_WAKE_LOCK` на время работы, чтобы WebView-таймеры и цикл опроса не засыпали;
  - в `onDestroy` — flush моточасов, освобождение wakelock.
- Android 14 (targetSdk 34): тип сервиса `specialUse`, разрешение `FOREGROUND_SERVICE_SPECIAL_USE` (сайдлоад, без требований Play-политик).
- Манифест: добавить `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SPECIAL_USE`, `POST_NOTIFICATIONS`, `WAKE_LOCK`, `RECEIVE_BOOT_COMPLETED`; объявить сервис и receiver.
- `POST_NOTIFICATIONS` (Android 13+) запрашивать один раз в `MainActivity`.

### 3. Android: автозапуск

- `BootReceiver` на:
  - `BOOT_COMPLETED`,
  - `MY_PACKAGE_REPLACED`,
  - `UsbManager.ACTION_USB_DEVICE_ATTACHED`.
- Действия receiver: `startForegroundService(EngineHoursService)` и best-effort `startActivity(MainActivity, FLAG_ACTIVITY_NEW_TASK)`.
- Receiver `exported=true` только для системных broadcast с соответствующими intent-filter; остальные компоненты — `exported=false`.
- Проверка на CC3; при необходимости — инструкция добавить приложение в штатный список автозапуска Teyes.

### 4. USB-доступ и устойчивость

- При отсутствии USB-разрешения в фоне — не крутить бесконечный запрос диалога: пауза с backoff, запрос при открытом Activity; после выдачи разрешения — автоподключение через существующий `window.__SANTA_FE_NATIVE_RESUME__`.
- Проверить на реальном устройстве, что WebView в фоне не троттлит `setTimeout` и опрос `011F` идёт с нужной периодичностью. Если троттлинг проявится — добавить нативный «пинок» таймера или отдельное решение после замера.

### 5. Web-слой

- Логика моточасов не дублируется: при загрузке страницы приложение уже само вызывает `resumeNativeUsb()` и стартует опрос.
- При необходимости добавить хук `window.__SANTA_FE_SERVICE_STOP__` для flush перед уничтожением сервиса.
- Сохранение трекера: текущий throttle 20 с и flush на `visibilitychange(hidden)`/`pagehide`/`beforeunload` сохраняются; добавить flush по команде сервиса.

### 6. Проверка

- `npx tsc --noEmit` и `npx vitest run` в `web/` — зелёные (сейчас 19 файлов / 111 тестов).
- `./gradlew assembleDebug --console=plain` — собрать debug APK, установку на телефон не выполнять.
- Чек-лист на Teyes CC3 (пользователь проверяет вручную):
  1. Холодная загрузка ГУ: сервис стартует, уведомление видно; приложение открывается при настроенном автозапуске.
  2. Приложение в фоне (открыта навигация/музыка), двигатель работает → моточасы растут, `011F` опрашивается.
  3. В фоне: остановка двигателя, затем новый запуск (в том числе новый прогон длиннее старого) → поездки учитываются без потерь и двойного счёта.
  4. Закрытие Activity кнопкой Back → сессия и опрос продолжаются.
  5. Повторное открытие приложения → тот же WebView, второй USB-мост не создаётся, показания на месте.
  6. Перезагрузка ГУ → сервис поднимается заново, USB-разрешение обрабатывается без спама диалогом.
  7. Force-stop приложения → после перезагрузки ГУ автозапуск срабатывает (системное поведение Android).

## Файлы (предполагаемые изменения)

- Android:
  - новый `app/src/main/java/com/northdevstudio/santafeobd/ObdSession.kt`;
  - новый `app/src/main/java/com/northdevstudio/santafeobd/EngineHoursService.kt`;
  - новый `app/src/main/java/com/northdevstudio/santafeobd/BootReceiver.kt`;
  - правки `MainActivity.kt`, `AndroidManifest.xml`, при необходимости `UsbCh340Transport.kt` (backoff при отсутствии разрешения).
- Web:
  - при необходимости небольшие правки `web/src/App.tsx` (хук flush по команде сервиса).

## Вне рамок

- Не менять OBD-логику read-only (не трогать `assertReadOnlyCommand` в `Elm327Client.ts` и `ObdReadOnlyPolicy.kt`).
- Не трогать `OBD Scout/`.
- Не делать release-сборку (отложена пользователем).
- Не устанавливать APK на телефон/ГУ без явной просьбы.
- Не менять `DESIGN.md` и UI без отдельной необходимости.
