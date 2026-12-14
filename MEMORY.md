# Santa Fe OBD Monitor — Project Memory (Hot Index)

## Автомобиль и целевая платформа
- **Авто:** Hyundai Santa Fe III (DM), 2012, 2.4 4WD (G4KE MPI, 6AT A6MF1/A6MF2), `VIN: <VIN hidden>`, `CalID: ADM4CT0A`, `CVN: 1FD9B90C`.
- **Целевое ГУ:** Teyes CC3 (Android, 1280×720 landscape).
- **Топология питания (подтверждено владельцем):** USB ELM327 адаптер подключён постоянно; питается **только от USB магнитолы**, не от контакта 16 OBD-разъёма (паразитного разряда при выключенном ГУ нет).
- **Политика безопасности OBD:** строго **read-only** во всех модулях (Web, Android Monitor, OBD Scout). Разрешены только Mode `01/03/06/07/09/0A/21/22` и безопасные `AT`-команды (`ATZ/ATE0/ATL0/ATS0/ATCAF1/ATH1/ATSP6/ATAT1/ATRV/ATSH/ATST`). Mode `04` (сброс DTC) и любые сервисы записи/активации программно заблокированы.

## Текущий стек и структура репозитория
- **GitHub-репозиторий (private):** `https://github.com/contextualadvspecialist-debug/Santa-Fe-OBD-Monitor` (ветка `main`).
- **Web-приложение (Blind Gate APPROVED, 2026-12-14):** `C:\Santa Fe OBD Monitor\web` (React 19 + TypeScript + Vite 6 + Tailwind v4 + Vitest). 8 экранов, замороженный UI 1:1 (38/38 UI-файлов идентичны эталонному архиву `santa-fe-iii-obd-dashboard (3).zip`), проверенные парсеры и контроллер опроса (`npx tsc --noEmit` = 0, `vitest run` = 18 файлов / 105 тестов passed, `vite build` = 0), без симулятора в боевом UI. Следующий шаг — упаковка/интеграция в Android WebView (`base: './'` в `vite.config.ts`, preload шрифта в `index.html:18`).
- **Android-приложение (Monitor для Teyes CC3):** `C:\Santa Fe OBD Monitor\app` (Kotlin + Jetpack Compose; ожидает интеграции/переноса утверждённой Web-версии).
- **OBD Scout (разведка ЭБУ — этап закрыт):** `C:\Santa Fe OBD Monitor\OBD Scout` (Kotlin + Compose, 76/76 тестов, установлен на Pixel).

## Карта памяти и документов
- [`.memory/decisions.md`](.memory/decisions.md) — **полные архитектурные и продуктовые решения (ADRs)**:
  - **ADR-0001:** Счётчик моточасов на базе `011F` (Session Watermark), защита от потерь/дублей, продуктовая логика замены масла, бонусные метрики, честная политика без дорисовывания.
  - **ADR-0002:** Постоянный USB-адаптер на Teyes CC3 (автостарт `USB_DEVICE_ATTACHED`, Foreground Service, выход из сна, тишина на ACC off) и режим «музыка на парковке» (`ACC Standby` vs `IGN ON`).
  - **ADR-0003:** Подтверждённые улучшения экранов «АКПП» (ГДТ + проскальзывание из `7E1 21A0`), «АКБ» (пороги AMS, дельта `0142 − ATRV`, просадка стартера), «Ошибки» (read-only 4 канала).
- [`.memory/CONTEXT.md`](.memory/CONTEXT.md) — доменный глоссарий, таблица согласованных параметров/формул ЭБУ, структура 8 экранов и верхней шапки.
- [`.memory/current-task.md`](.memory/current-task.md) — оперативный чекпоинт текущей задачи.
- [`docs/adr/0001-monitor-engine-hours-power-and-screens.md`](docs/adr/0001-monitor-engine-hours-power-and-screens.md) — зеркало/индекс ключевых ADR в `docs/adr/`.
- [`OBD Scout/PROJECT_CONTEXT.md`](OBD%20Scout/PROJECT_CONTEXT.md) — архив и доказательная база разведки ЭБУ.

## Открытые живые проверки на авто (отложены до переноса / выезда)
1. Проверить в положении `ACC`, отдаёт ли USB-адаптер напряжение АКБ по `ATRV` (контакт 16 под постоянным +12 В).
2. Проверить поведение USB-дескриптора Teyes CC3 при выходе из сна (`sleep/standby`).
3. При желании вернуть уличную температуру: проверить `7E0:2111[19]` (`raw - 40`) в день с температурой `−5 °C` или `+3…+5 °C` (стандартный `0146` отклонён из-за смещения ~−10 °C).
