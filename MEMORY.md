# Santa Fe OBD Monitor — Project Memory (Hot Index)

> Публичный репозиторий: `https://github.com/contextualadvspecialist-debug/Santa-Fe-OBD-Monitor` (ветка `main`). Публичное описание, скриншоты и инструкция по установке — в [README.md](README.md).

## Автомобиль и целевая платформа
- **Авто:** Hyundai Santa Fe III (DM), 2012, 2.4 4WD (G4KE MPI, 6AT A6MF1/A6MF2). VIN скрыт перед публикацией; CalID `ADM4CT0A`, CVN `1FD9B90C`.
- **Целевое ГУ:** Teyes CC3 (Android 10, 1280×720 landscape).
- **Топология питания (подтверждено владельцем):** USB ELM327 адаптер подключён постоянно; питается **только от USB магнитолы**, не от контакта 16 OBD-разъёма (паразитного разряда при выключенном ГУ нет).
- **Политика безопасности OBD:** строго **read-only** во всех модулях (Web, Android Monitor, OBD Scout). Разрешены только Mode `01/03/06/07/09/0A/21/22` и безопасные `AT`-команды (`ATZ/ATE0/ATL0/ATS0/ATCAF1/ATH1/ATSP6/ATAT1/ATRV/ATSH/ATST`). Mode `04` (сброс DTC) и любые сервисы записи/активации программно заблокированы.

## Текущий стек и структура репозитория
- **Web-приложение:** `web/` (React 19 + TypeScript 5.7 + Vite 6 + Tailwind v4 + Vitest). 9 экранов: Главная, Дашборд, Двигатель, АКПП, Моточасы, АКБ, Графики, Топливо, Настройки (4 вкладки). Тесты: `npx vitest run` = **30 файлов / 219 тестов** passed; `npx tsc --noEmit` = 0. Без симулятора в боевом UI; данные только с реального ЭБУ.
- **Android-приложение (Monitor для Teyes CC3):** `app/` (Kotlin; `versionName 1.0.1`, `versionCode 2`, WebView + нативный USB-мост CH340 через `usb-serial-for-android`, `ObdSession`, foreground-сервисы `EngineHoursService` и `FloatingPillService`, `BootReceiver`, `SplashOverlayView`, FileProvider для шаринга CSV). `gradlew :app:testDebugUnitTest` — 39 тестов.
- **OBD Scout (разведка ЭБУ — этап закрыт):** `OBD Scout/` (Kotlin + Compose, 76/76 тестов).

## Ключевые возможности
- **Подключение:** только проводной USB. На CC3 — нативный CH340/CH341/CH340K (VID `1A86`), авто-подключение 38400; в настольном Chrome — Web Serial. BLE и WebSocket-шлюз удалены.
- **Моточасы:** PID `011F`, wall-якорь поездки, резервная копия в `SharedPreferences`, фоновый FGS с `PARTIAL_WAKE_LOCK` только при `rpm ≥ 300` и подключённом адаптере, автозапуск через штатный список Teyes.
- **Плавающая панель:** нативный overlay (`SYSTEM_ALERT_WINDOW`), режимы `hours` / `temps` / `mix`, 5 тем, видимость «в фоне» / «всегда», long-press 550 мс со сменой режима, щипок 0.75–1.6× с сохранением позиции/масштаба, приоритет тревог, OEM-звук, зимний сигнал «ДВС прогрет» (40/50/60 °C).
- **Графики:** лог поездки 1 Гц (кольцо 14 400 точек, 4 ч), 6 каналов, пресеты, окна 2м/10м/30м/вся, Live, инспекция касанием; «Поделиться» → CSV одной поездки через системное меню Android (FileProvider + `ACTION_SEND`); «Сохранить» и PNG-экспорт удалены.
- **Топливо:** STFT `0106`, LTFT `0107`, контур `0103`, IAT `010F`, MAP `010B`; 60-секундные графики, баланс STFT+LTFT, алерты пилюли и звук по LTFT.
- **Настройки:** Оформление (тема, 8 акцентов, стиль иконок, рамка/весь экран, контраст, свечение, PID-коды), Шрифты и масштаб (4 встроенных шрифта + свой `.ttf/.otf/.woff2`, 3 масштаба), Пороги и ТО (ОЖ, АКПП, АКБ, интервал масла 50–500 ч, зимний сигнал), Плавающая панель; модалка «О приложении и поддержка» (CloudTips, AutoStat PRO).

## Карта документов
- [README.md](README.md) — публичное описание, скриншоты, PID-карта, настройка на Teyes CC3, сборка и тесты.
- [PRODUCT.md](PRODUCT.md) — продуктовое описание и границы.
- [docs/screenshots/](docs/screenshots/) — 21 скриншот экранов (день и ночь).
- [`.memory/decisions.md`](.memory/decisions.md) — архитектурные и продуктовые решения (ADR-0001..0003 и последующие).
- [`.memory/CONTEXT.md`](.memory/CONTEXT.md) — доменный глоссарий и таблица согласованных параметров/формул ЭБУ.
- [`.memory/current-task.md`](.memory/current-task.md) — оперативный чекпоинт текущей задачи.
- [docs/adr/0001-monitor-engine-hours-power-and-screens.md](docs/adr/0001-monitor-engine-hours-power-and-screens.md) — ADR по моточасам, питанию USB на CC3 и экранам.
- [docs/plan-background-engine-hours.md](docs/plan-background-engine-hours.md) — план фонового учёта.
- [docs/performance-audit-report.md](docs/performance-audit-report.md) — отчёт по производительности WebView.
- [web/DESIGN.md](web/DESIGN.md) — дизайн-контракт (исторический снимок этапа заморозки UI).
- [`OBD Scout/PROJECT_CONTEXT.md`](OBD%20Scout/PROJECT_CONTEXT.md) — журнал полевой разведки ЭБУ.

## Открытые живые проверки на авто / ГУ
1. Фоновый учёт моточасов при закрытом приложении и выключенном экране, автозапуск через штатный список Teyes — проверить на CC3.
2. Системный share sheet CSV на CC3 (выбор почты/мессенджера).
3. Сохранение моточасов после ночи и жёсткого отключения питания.
4. Long-press-пульс пилюли и щипок-ресайз на CC3 (позиция/масштаб после перезапуска).
5. В положении `ACC`: отдаёт ли USB-адаптер напряжение АКБ по `ATRV`.
6. Поведение USB-дескриптора Teyes CC3 при выходе из сна (`sleep/standby`).
