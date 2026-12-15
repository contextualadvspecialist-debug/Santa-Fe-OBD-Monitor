# Аудит производительности Santa Fe OBD Monitor — отчёт о выполнении P0–P2

Дата: 2026-12-15  
Область: `web/` (React 19 + Vite 6 + Tailwind v4), влияние на Android WebView Teyes CC3 (1280×720).  
Контекст: после переработки экрана «Главная» (`DashDualDials`) появились визуальные артефакты (серая шумовая полоса, чёрный прямоугольник с RGB-шумом), подтормаживание стрелок и задержка переключения экранов.

## 1. Итог

Выполнены все пункты P0, P1 и P2 из аудита.

- P0 — устранены основные причины артефактов и просадок на «Главной»: убран покадровый мусор в DOM/CSS, `clipPath`, `will-change`, тяжёлые ambient-слои, лишние обновления `ThermalArcSlot`; статичные дуги переведены на `visibility`/`transform`, значения квантуются, обновления стилей кэшируются.
- P1 — переключение экранов ускорено: экраны вынесены в ленивые чанки (`lazy` + `Suspense`), переключение через `startTransition`, простой префетч всех чанков; `BatteryScreen`, `Sidebar`, `TopBar` мемоизированы, алерты мемоизированы.
- P2 — убраны SVG-фильтры (`feGaussianBlur`/`feDropShadow`), `mask`, CSS `filter: blur()/drop-shadow()`, бесконечные CSS-анимации и `animate-ping`; пружинные rAF-хуки ограничены публикацией ~30 FPS; `VoltmeterGauge3D` обновляется императивно и с ранним выходом; `BatteryScreen` уже работал через императивный `renderFrame`.

Проверка (2026-12-15, `web/`):

- `npx tsc --noEmit` — успешно.
- `npx vitest run` — 19 файлов, 113 тестов, все пройдены.
- `npm run build` — успешно; экраны разделены на отдельные JS/CSS-чанки (`EngineHoursScreen`, `TransmissionScreen`, `BatteryScreen`, `SettingsScreen`, `EngineScreen`, `HomeScreen` и др.).
- Сборка APK и установка на устройство не выполнялись (по правилам задачи). Живая проверка на Teyes CC3 и замер FPS ещё впереди.

---

## 2. P0 — «Главная» (`DashDualDials`) и артефакты GPU

Файлы: [DashDualDials.tsx](C:/Santa%20Fe%20OBD%20Monitor/web/src/components/fullscreen/DashDualDials.tsx), [DualDialChrome.tsx](C:/Santa%20Fe%20OBD%20Monitor/web/src/components/fullscreen/DualDialChrome.tsx), [dualDialsPhysics.ts](C:/Santa%20Fe%20OBD%20Monitor/web/src/utils/dualDialsPhysics.ts), [index.css](C:/Santa%20Fe%20OBD%20Monitor/web/src/index.css).

Что сделано:

1. **Квантование динамических цветов и состояний.** RGB-компоненты mood-цветов округляются до шага 8, blend/proximity/intensity — до шага 0.05. Это резко снизило число уникальных значений CSS-переменных и перерисовок.
2. **Кэширование CSS-переменных и живых стилей.** `setCssVar` сравнивается с кэшем (`cssVarCacheRef`), для DOM-обновлений используются `WeakMap`-кэши `setLiveText` / `setLiveAttr` / `setLiveStyle` / `toggleLiveClass` — запись в DOM идёт только при фактическом изменении.
3. **Прозрачность ambient-пулов.** `poolOpacity` квантуется до 2 знаков; два больших (460×460) radial-gradient слоя больше не получают новую `opacity` каждый кадр.
4. **Статичные короткие trail-дуги.** Вместо пересчёта путей каждый кадр используются фиксированные дуги (`TRAIL_OUTER_D`, `TRAIL_RIM_D`, `COMET_D`) шириной 5.15°; анимация — `visibility` и `transform: rotate(...)`. Показан/скрыт только нужный сегмент.
5. **Убран `will-change: transform` c SVG-`<g>`** — он провоцировал выделение лишних композитных слоёв и артефакты тайлинга WebView.
6. **Убран `clipPath` / `glass-clip`** в хромированных колодцах: микро-борозды рисуются без обрезки (в пределах радиуса), диагональный `brushed-sheen` наложен градиентом на круг `r=188`, сапфировый блик — предвычисленным клипованным путём (без SVG `clipPath`).
7. **Квантование proximity** тиков и подписей до 0.05 — меньше перерисовок цифр.
8. **`ThermalArcSlot`** обновляет состояние только при изменении температуры ≥ 0.2 °C и не чаще чем раз в 220 мс; убран второй `rAF` + `setState`, который перерисовывал `DualThermalArc` в том же SVG.
9. **Порог и квантование** для `setLiveStyle`/цветов — см. п. 1–2.

Ожидаемый эффект: устранение «чёрного прямоугольника с RGB-шумом» и серой полосы (сбой GPU-тайлов/композитинга), снижение нагрузки на GPU при 60 FPS на слабом GPU Teyes.

Визуальный нюанс: при малом угле хвост trail обрезается (скрытые сегменты), голова последнего сегмента выступает примерно на 0.35°.

---

## 3. P1 — задержка переключения экранов

Файл: [App.tsx](C:/Santa%20Fe%20OBD%20Monitor/web/src/App.tsx).

Что сделано:

1. **Ленивые экраны.** `lazy` + `Suspense fallback={null}` для `HomeScreen`, `EngineScreen`, `TransmissionScreen`, `EngineHoursScreen`, `BatteryScreen`, `SettingsScreen`. Каждый экран — отдельный Vite-чанк (подтверждено сборкой).
2. **Именованные адаптеры** (`LazyHomeScreen`, `LazyEngineScreen`, `LazyTransmissionScreen`, `LazyEngineHoursScreen`, `LazyBatteryScreen`, `LazySettingsScreen`) с функциями загрузки (`load*Screen = () => import(...)`), чтобы не создавать новый lazy-компонент на каждый рендер.
3. **`startTransition`** при переключении вкладки в `handleSelectTab` — переключение UI остаётся отзывчивым, пока монтируется тяжёлый экран.
4. **Простой префетч** всех шести чанков через `setTimeout(..., 1500)` после старта — к моменту переключения модули уже в памяти.
5. Подтверждено, что `BatteryScreen`, `Sidebar`, `TopBar` уже `memo`; `activeAlerts` / `tabAlerts` уже `useMemo`.

**Почему не keep-alive всех экранов:** в экранах есть фоновые `rAF`-циклы и анимации; постоянное поддержание смонтированных экранов удерживало бы CPU/GPU и память даже вне активной вкладки. Ленивое монтирование + префетч даёт быстрый переход без этого побочного эффекта. Если понадобится keep-alive, сначала нужно гарантировать остановку всех rAF/анимаций при скрытии вкладки.

---

## 4. P2 — остальные экраны, фильтры, анимации, rAF-хуки

### 4.1. Sidebar и TopBar
- [Sidebar.tsx](C:/Santa%20Fe%20OBD%20Monitor/web/src/components/Sidebar.tsx): `animate-ping` у критической точки заменён на статичный полупрозрачный ореол.
- [TopBar.tsx](C:/Santa%20Fe%20OBD%20Monitor/web/src/components/TopBar.tsx): убран `animate-ping` у алерта и у halo статуса ЭБУ; убран `blur(1.5px)` и масштабирование пульсации — статичный ореол.

### 4.2. Аккумулятор
- [VoltmeterGauge3D.tsx](C:/Santa%20Fe%20OBD%20Monitor/web/src/components/battery/VoltmeterGauge3D.tsx):
  - удалены SVG-фильтры `glowOptic` и `ambientGlowSoft` из `<defs>`;
  - убран покадровый атрибут `filter` со значения и лучей/колец;
  - вместо фильтров — слоистые полупрозрачные штрихи/обводки (bloom зон, статичный halo у core-ring);
  - угол стрелки квантуется до 0.25°, добавлен ранний выход, если угол и акцент не изменились;
  - обновления тиков/подписей кэшируются по квантованному `lit`.
- [batteryScreen.css](C:/Santa%20Fe%20OBD%20Monitor/web/src/components/battery/batteryScreen.css): `--bat-gauge-shadow` (dark/light) → `none`; удалена бесконечная `batCritPulse`.
- [BatteryScreen.tsx](C:/Santa%20Fe%20OBD%20Monitor/web/src/components/BatteryScreen.tsx): подтверждено, что `startNeedleLoop`/`renderGaugesNow` уже обновляют оба прибора императивно через `renderFrame` без `setState` каждый кадр.

### 4.3. Приборы ДВС и Home
- [GearIndicator.tsx](C:/Santa%20Fe%20OBD%20Monitor/web/src/components/ui/GearIndicator.tsx): убран `filter: blur(4px)` у bloom-подложки, радиальный градиент немного расширен.
- [RpmTachometer.tsx](C:/Santa%20Fe%20OBD%20Monitor/web/src/components/ui/RpmTachometer.tsx): убран `filter: blur(4px)`; `useSmoothRpm` публикует `setState` не чаще ~30 FPS (шаг 32 мс), физика сглаживания по-прежнему считается каждый кадр, финальное значение публикуется сразу.
- [SpeedometerCard.tsx](C:/Santa%20Fe%20OBD%20Monitor/web/src/components/ui/SpeedometerCard.tsx): аналогично — `useSmoothSpeed` с публикацией ~30 FPS; удалён `filter: drop-shadow(...)` у chevron SVG.
- [EngineScreen.tsx](C:/Santa%20Fe%20OBD%20Monitor/web/src/components/EngineScreen.tsx): удалён `drop-shadow(...)` у chevron SVG.
- [ThermalGauge.tsx](C:/Santa%20Fe%20OBD%20Monitor/web/src/components/ui/ThermalGauge.tsx): удалены `<mask>` и градиент `areaMaskGradId`; площадь под графиком теперь заливается `fillOpacity="0.16"` без SVG-маски.

### 4.4. Моточасы
- [OilResourceCard.tsx](C:/Santa%20Fe%20OBD%20Monitor/web/src/components/engine-hours/OilResourceCard.tsx):
  - удалены SVG-фильтры `needle-glow`, `needle-shadow`, `hero-depth` и их применения (след стрелки, подписи, стрелка, hero-число);
  - удалены `bottom-fade-grad` и `<mask panoramic-mask>`; группа больше не оборачивается в маску;
  - группа латунных борозд больше не оборачивается в `clipPath`: диагональный блик рисуется кругом `r=160.8` с градиентом, а не обрезанным квадратом;
  - удалён CSS `drop-shadow(...)` у chevron таймлайна.
- [TripStatsGrid.tsx](C:/Santa%20Fe%20OBD%20Monitor/web/src/components/engine-hours/TripStatsGrid.tsx):
  - `useQuadSpringNumbers` публикует `setDisplay` не чаще ~30 FPS (шаг 32 мс), финальное значение — сразу;
  - удалён `drop-shadow(...)` у chevron SVG.
- [useEngineHoursMotion.ts](C:/Santa%20Fe%20OBD%20Monitor/web/src/components/engine-hours/useEngineHoursMotion.ts): `useSpringNumber` публикует `setDisplay` не чаще ~30 FPS (шаг 32 мс), пружина шагает каждый кадр, при `settled` публикация гарантирована.
- [engineHours.css](C:/Santa%20Fe%20OBD%20Monitor/web/src/components/engine-hours/engineHours.css): бесконечные `ehLiveBreathe` и `ehBeaconPing` заменены статичными состояниями (`opacity: 1`, у кольца — `opacity: 0.26; transform: scale(1.35)`).

### 4.5. АКПП
- [TorqueConverterCard.tsx](C:/Santa%20Fe%20OBD%20Monitor/web/src/components/transmission/TorqueConverterCard.tsx):
  - удалён SVG-фильтр `needle-glow`; свечение стрелки заменено полупрозрачной линией под стрелкой;
  - группа борозд больше не оборачивается в `clipPath`: блик рисуется кругом `r=103.5`.
- [GearWellCard.tsx](C:/Santa%20Fe%20OBD%20Monitor/web/src/components/transmission/GearWellCard.tsx): удалён фильтр `digit-glow` и его применение на цифре; группа борозд переведена на круглый блик без `clipPath`.
- [AtfTemperatureCard.tsx](C:/Santa%20Fe%20OBD%20Monitor/web/src/components/transmission/AtfTemperatureCard.tsx): удалён `drop-shadow(...)` у chevron SVG.
- [useTransmissionMotion.ts](C:/Santa%20Fe%20OBD%20Monitor/web/src/components/transmission/useTransmissionMotion.ts): `useSpringNumber` публикует `setDisplay` не чаще ~30 FPS (шаг 32 мс).
- [transmission.css](C:/Santa%20Fe%20OBD%20Monitor/web/src/components/transmission/transmission.css): бесконечные `txFlowForward`/`txFlowReverse`, `txAtfBreathe`, `txOverheatPulse`, `txBeaconPing` заменены статичными состояниями (штрихи без движения, фиксированные opacity, статичное кольцо-ореол).

### 4.6. Общие стили
- [index.css](C:/Santa%20Fe%20OBD%20Monitor/web/src/index.css): убраны бесконечные анимации `oled-redline-active`, `oled-warn-pulse`, `cockpit-photon-flow`, `cockpit-breath-glow`, `cockpit-gear-orbit`, `cockpit-redline-corona`, `dual-shift-pulse`, `dual-thermal-crit-pulse`, `dual-thermal-icon-pulse`. Одноразовые анимации (появление, вспышка, шеврон) сохранены; критическое состояние тепловой дуги по-прежнему выделено цветом и базовой прозрачностью.
- [settingsM3.css](C:/Santa%20Fe%20OBD%20Monitor/web/src/components/settings/settingsM3.css): тяжёлых фильтров не найдено (только `brightness` на hover и две одноразовые анимации модалки); оставлено без изменений.

### 4.7. Итоговая проверка остатков
Поиск по `web/src` показал: нет `feGaussianBlur`, `feDropShadow`, `<filter>`, `<mask>`, `drop-shadow`, `blur(`, `animate-ping`, `backdrop-filter`, `will-change`, `animation: ... infinite`. Остались только:
- `clipPath` для сапфирового блика в `OilResourceCard` (группа `dial-clip`), `GearWellCard` и `TorqueConverterCard` (`glass-clip`);
- CSS `clipPath: inset(...)` на активной ленте в `RpmTachometer`.

---

## 5. Предложения по дальнейшим правкам

1. **Живая приёмка на Teyes CC3.** Собрать debug APK и проверить «Главную» (артефакты, плавность стрелок), переключение всех вкладок и экраны АКПП/Моточасов/АКБ. Оценить FPS через Chrome DevTools/`chrome://inspect` на WebView, обратить внимание на стабильность тайлов GPU.
2. **Если артефакты на «Главной» останутся:** упростить GPU-нагрузку SVG — убрать большие radial-gradient круги ambient-пулов (заменить на один слой или статичную подложку), снизить число одновременно анимируемых SVG-элементов, ограничить частоту перерисовки «Главной» до 30 FPS, либо перевести «Главную» на Canvas (один слой вместо сотен DOM/SVG-узлов).
3. **Полностью императивные пружинные хуки.** Сейчас `useSpringNumber` / `useQuadSpringNumbers` / `useSmoothRpm` / `useSmoothSpeed` публикуют состояние в React ~30 раз/с (перерисовка крупных SVG-карточек). Следующий шаг — перевести стрелки/полосы на прямые DOM-обновления через `ref` (как в `VoltmeterGauge3D`), оставив React только для статичной геометрии.
4. **Хвост trail в `TorqueConverterCard`.** Сейчас 14 сегментов хвоста пересчитываются на каждый рендер; стоит перевести на статичные дуги с `visibility`/`transform: rotate()` по образцу P0.
5. **Остаточные `clipPath`.** Заменить обрезку сапфирового блика предвычисленными путями (пересечение эллипса и круга) в `OilResourceCard`, `GearWellCard`, `TorqueConverterCard`; в `RpmTachometer` заменить `clipPath: inset(...)` на `width`/маску-градиент без композитного клипа.
6. **Проверка шрифтовой сборки.** Vite предупреждает, что `./fonts/fonts.css` отсутствует на этапе сборки и резолвится в рантайме — убедиться, что на устройстве локальные шрифты грузятся без FOUT и без лишних перерисовок.
7. **Замер энергопотребления фонового режима.** После включения фонового учёта моточасов проверить, что фоновые экраны не держат rAF/анимации, и что WebView не крутит лишние кадры при выключенном экране ГУ.
8. **Регресс-тесты.** Добавить unit-тесты на квантование/пороговую логику `DashDualDials` и на ограничение частоты публикации пружин, чтобы дальнейшие правки не вернули покадровые `setState`.

---

## 6. Ограничения и что не трогалось

- OBD-логика строго read-only: `assertReadOnlyCommand` в `Elm327Client.ts` не изменялась; `ObdReadOnlyPolicy.kt` — новый файл (нативное зеркало веб-политики, тот же список запрещённых сервисов: 04, 10, 11, 14, 2E, 2F, 31, 34–37, 3D), политика не ослаблена.
- `OBD Scout/` не трогался.
- APK не пересобирался и не устанавливался; release-подпись и установка — отдельным шагом по команде.
- Коммиты не создавались.
- `DESIGN.md` в рамках P0–P2 не изменялся. Файл содержит более ранние решения владельца (7 экранов, удаление DTC и WebSocket-шлюза, лимит масла 50–500 ч, шрифт ds-digital), они не относятся к этим правкам.

---

## 7. Правки по итогам независимого аудита (2026-12-15)

- `PollingController`: `lastTcuGear` начинается с «—» в каждой сессии; сбрасывается после 5 подряд неудачных опросов TCU и при `selector` вне D/M; при реконнекте `gear` в телеметрии сбрасывается в «—». Тесты: серия из 5 промахов, реконнект, одиночный промах не меняет передачу.
- `RpmTachometer`: вместо анимируемого `clipPath: inset()` ширина контейнера по RPM + внутренний слой градиента полной ширины (зоны 75% / 82,5% на месте).
- `index.css`: shift-light и критическая температура — одноразовые анимации на вход в состояние (без `infinite`); неиспользуемые `@keyframes` удалены; `prefers-reduced-motion` сохранён.
- Android: `ObdSession.shutdown()` в `onDestroy` сервиса (не трогает WebView при видимой Activity); wakelock с таймаутом 10 мин и продлением раз в 5 мин, удерживается только при работающем двигателе и подключённом адаптере (веб сообщает состояние через `setEngineActive`); `BootReceiver` без USB-фильтра и `exported="false"`.
