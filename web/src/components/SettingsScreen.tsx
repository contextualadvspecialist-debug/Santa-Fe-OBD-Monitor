import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, ComponentType } from 'react';
import {
  Check,
  Minus,
  Monitor,
  Moon,
  Palette,
  Plus,
  RotateCcw,
  Sun,
  Wrench,
  X,
} from 'lucide-react';
import type {
  AccentTheme,
  ContrastMode,
  CustomTelemetryFont,
  DashboardSettings,
  FrameMode,
  ScalePreset,
  ThemeMode,
} from '../types/dashboard';
import {
  buildCustomFontCssFamily,
  createCustomFontRecord,
} from '../utils/customFonts';
import { saveCustomFonts } from '../utils/storage';
import {
  DEFAULT_SETTINGS,
  ICON_STYLE_OPTIONS,
  TELEMETRY_FONT_OPTIONS,
} from '../utils/telemetry';
import { DashboardCard } from './ui/DashboardCard';
import { AutomotiveNavIcon } from './ui/NavIcons';

interface SettingsScreenProps {
  settings: DashboardSettings;
  resolvedTheme: 'dark' | 'light';
  onUpdateSettings: (patch: Partial<DashboardSettings>) => void;
  customFonts: CustomTelemetryFont[];
  onAddCustomFont: (font: CustomTelemetryFont, loadedFace: FontFace) => void;
  onRemoveCustomFont: (fontId: string) => void;
}

const THEME_OPTIONS: Array<{
  id: ThemeMode;
  label: string;
  icon: ComponentType<{ className?: string }>;
}> = [
  { id: 'dark', label: 'Тёмная (Ночь)', icon: Moon },
  { id: 'light', label: 'Светлая (День)', icon: Sun },
  { id: 'auto', label: 'Авто (ГУ)', icon: Monitor },
];

const ACCENT_OPTIONS: Array<{
  id: AccentTheme;
  label: string;
  swatchDark: string;
  swatchLight: string;
}> = [
  { id: 'cyan', label: 'Штатный', swatchDark: '#38BDF8', swatchLight: '#0369A1' },
  { id: 'amber', label: 'Янтарь', swatchDark: '#F59E0B', swatchLight: '#B45309' },
  { id: 'emerald', label: 'Изумруд', swatchDark: '#34D399', swatchLight: '#047857' },
  { id: 'ice', label: 'Кобальт', swatchDark: '#60A5FA', swatchLight: '#1D4ED8' },
];

const SCALE_OPTIONS: Array<{ id: ScalePreset; label: string }> = [
  { id: 'compact', label: 'Компактный' },
  { id: 'standard', label: 'Стандарт' },
  { id: 'large', label: 'Крупный' },
];

const FRAME_OPTIONS: Array<{ id: FrameMode; label: string }> = [
  { id: 'bezel', label: '9″ · 1280×720' },
  { id: 'fullscreen', label: 'Во весь экран' },
];

const CONTRAST_OPTIONS: Array<{ id: ContrastMode; label: string }> = [
  { id: 'standard', label: 'Базовый' },
  { id: 'high', label: 'Чёткие грани' },
];

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
    reader.readAsDataURL(file);
  });
}

export function SettingsScreen({
  settings,
  resolvedTheme,
  onUpdateSettings,
  customFonts,
  onAddCustomFont,
  onRemoveCustomFont,
}: SettingsScreenProps) {
  const fontFileInputRef = useRef<HTMLInputElement>(null);
  const [fontUploadError, setFontUploadError] = useState<string | null>(null);
  const [confirmingSettingsReset, setConfirmingSettingsReset] = useState(false);
  const [confirmingFontDeleteId, setConfirmingFontDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!confirmingSettingsReset) return;
    const timer = window.setTimeout(() => setConfirmingSettingsReset(false), 5_000);
    return () => window.clearTimeout(timer);
  }, [confirmingSettingsReset]);

  useEffect(() => {
    if (!confirmingFontDeleteId) return;
    const timer = window.setTimeout(() => setConfirmingFontDeleteId(null), 5_000);
    return () => window.clearTimeout(timer);
  }, [confirmingFontDeleteId]);

  const handleLoadLocalFont = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFontUploadError(null);
    try {
      const [buffer, dataUrl] = await Promise.all([
        file.arrayBuffer(),
        readFileAsDataUrl(file),
      ]);
      const record = createCustomFontRecord(file.name, dataUrl);
      const face = new FontFace(record.familyName, buffer, {
        weight: '100 900',
        style: 'normal',
      });
      const loaded = await face.load();
      const writeResult = saveCustomFonts([...customFonts, record]);
      if (!writeResult.ok) {
        setFontUploadError(
          writeResult.quotaExceeded
            ? 'Недостаточно места в памяти браузера для сохранения шрифта — удалите лишние шрифты или выберите файл поменьше.'
            : 'Не удалось сохранить шрифт в локальную память браузера.',
        );
        return;
      }
      onAddCustomFont(record, loaded);
    } catch {
      setFontUploadError(
        'Не удалось загрузить файл шрифта. Используйте .ttf, .otf или .woff2.',
      );
    } finally {
      e.target.value = '';
    }
  };

  const stepCoolant = (delta: number) => {
    const next = Math.min(110, Math.max(95, settings.coolantWarnC + delta));
    onUpdateSettings({ coolantWarnC: next });
  };

  const stepAtf = (delta: number) => {
    const next = Math.min(110, Math.max(85, settings.atfWarnC + delta));
    onUpdateSettings({ atfWarnC: next });
  };

  const stepLowVoltage = (delta: number) => {
    const next = Number(
      Math.min(12.6, Math.max(11.5, settings.lowVoltageWarnV + delta)).toFixed(1),
    );
    onUpdateSettings({ lowVoltageWarnV: next });
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto pr-0.5">
      {/* Sub-header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--border-divider)] pb-2.5">
        <div>
          <h1 className="text-base font-bold tracking-tight text-[var(--text-primary)]">
            Настройки интерфейса
          </h1>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Формат 9″ (1280×720), темы «Ночной кокпит» / «Дневной антиблик», шрифты
            цифр и пороги предупреждений
          </p>
        </div>

        {confirmingSettingsReset ? (
          <div
            role="group"
            aria-label="Подтверждение сброса настроек"
            className="inline-flex items-center gap-2"
          >
            <button
              type="button"
              onClick={() => {
                setConfirmingSettingsReset(false);
                onUpdateSettings(DEFAULT_SETTINGS);
              }}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border px-4 text-xs font-semibold whitespace-nowrap transition-colors"
              style={{
                borderColor: 'var(--status-crit-badge-border)',
                backgroundColor: 'var(--status-crit-badge-bg)',
                color: 'var(--status-crit-badge-text)',
              }}
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>Подтвердить сброс</span>
            </button>
            <button
              type="button"
              onClick={() => setConfirmingSettingsReset(false)}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-card)] px-4 text-xs font-medium text-[var(--text-secondary)] whitespace-nowrap transition-colors hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              <span>Отмена</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmingSettingsReset(true)}
            className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-card)] px-4 text-xs font-medium text-[var(--text-primary)] whitespace-nowrap transition-colors hover:border-[var(--accent-border)]"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>Сбросить настройки</span>
          </button>
        )}
      </div>

      {/* 2-column configuration grid */}
      <div className="grid shrink-0 grid-cols-1 gap-3.5 pb-2 lg:grid-cols-2">
        {/* Card 1: Visual & Design Refinement Controls */}
        <DashboardCard
          icon={<Palette className="h-4 w-4" />}
          title="ДИЗАЙН И ТЕМА ЭКРАНА"
          bodyClassName="gap-3 pt-2"
        >
          {/* Theme Mode Selector (Dark / Light / Auto) */}
          <div>
            <p className="mb-1 text-[11px] font-medium text-[var(--text-secondary)]">
              Цветовая схема салона (Ночь / День / Авто)
            </p>
            <div
              role="group"
              aria-label="Выбор темы интерфейса"
              className="grid grid-cols-3 rounded-xl border border-[var(--border-divider)] bg-[var(--bg-card-recessed)] p-1"
            >
              {THEME_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const isActive = settings.themeMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ themeMode: opt.id })}
                    aria-pressed={isActive}
                    className={`inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                      isActive
                        ? ''
                        : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                    style={
                      isActive
                        ? {
                            borderColor: 'var(--accent-border)',
                            backgroundColor: 'var(--accent-soft)',
                            color: 'var(--accent-bright)',
                          }
                        : undefined
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Automotive Telemetry Font Selector (Built-in + Additive Custom Fonts) */}
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                Шрифт цифр приборки (табличный tnum)
              </p>
              <button
                type="button"
                onClick={() => fontFileInputRef.current?.click()}
                title="Добавить свой файл шрифта (.ttf/.otf/.woff2) в список, не затирая встроенные"
                className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--border-divider)] bg-[var(--bg-card-recessed)] px-3 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent-bright)]"
              >
                <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Добавить шрифт</span>
              </button>
              <input
                ref={fontFileInputRef}
                type="file"
                accept=".ttf,.otf,.woff,.woff2"
                onChange={handleLoadLocalFont}
                className="hidden"
                aria-label="Добавить свой файл шрифта"
              />
            </div>
            {fontUploadError && (
              <p className="mb-1 text-[10.5px] text-[var(--status-crit)]" role="alert">
                {fontUploadError}
              </p>
            )}
            <div
              role="group"
              aria-label="Выбор шрифта цифр"
              className="grid grid-cols-3 gap-1.5"
            >
              {TELEMETRY_FONT_OPTIONS.map((opt) => {
                const isActive = settings.telemetryFont === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ telemetryFont: opt.id })}
                    aria-pressed={isActive}
                    className={`flex min-h-[60px] cursor-pointer flex-col items-center justify-center rounded-xl border px-2 py-1.5 text-center transition-colors ${
                      isActive
                        ? ''
                        : 'border-[var(--border-divider)] bg-[var(--bg-card-recessed)] text-[var(--text-secondary)] hover:border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                    }`}
                    style={
                      isActive
                        ? {
                            borderColor: 'var(--accent-border)',
                            backgroundColor: 'var(--accent-soft)',
                            color: 'var(--accent-bright)',
                          }
                        : undefined
                    }
                  >
                    <span
                      className="text-base leading-none tracking-tight"
                      style={{
                        fontFamily: opt.cssFamily,
                        fontWeight: opt.weight,
                        fontVariantNumeric: 'tabular-nums',
                        fontFeatureSettings: '"tnum" 1',
                      }}
                    >
                      110
                    </span>
                    <span
                      className={`mt-1 block max-w-full truncate text-[11px] font-semibold ${
                        isActive ? '' : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {opt.shortName}
                    </span>
                    <span className="block max-w-full truncate text-[9.5px] text-[var(--text-muted)]">
                      {opt.character}
                    </span>
                  </button>
                );
              })}

              {customFonts.map((font) => {
                const isActive = settings.telemetryFont === font.id;
                const isConfirmingDelete = confirmingFontDeleteId === font.id;
                return (
                  <div
                    key={font.id}
                    className={`group relative flex min-h-[60px] flex-col items-center justify-center rounded-xl border px-2 py-1.5 text-center transition-colors ${
                      isConfirmingDelete
                        ? 'border-[var(--status-crit-badge-border)] bg-[var(--status-crit-badge-bg)]'
                        : isActive
                          ? ''
                          : 'border-[var(--border-divider)] bg-[var(--bg-card-recessed)] text-[var(--text-secondary)] hover:border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                    }`}
                    style={
                      !isConfirmingDelete && isActive
                        ? {
                            borderColor: 'var(--accent-border)',
                            backgroundColor: 'var(--accent-soft)',
                            color: 'var(--accent-bright)',
                          }
                        : undefined
                    }
                  >
                    {isConfirmingDelete ? (
                      <div
                        role="group"
                        aria-label={`Подтвердить удаление шрифта ${font.name}`}
                        className="flex w-full flex-col items-center justify-center gap-1.5"
                      >
                        <span className="max-w-full truncate text-[11px] font-semibold text-[var(--status-crit-badge-text)]">
                          Удалить?
                        </span>
                        <div className="flex w-full items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmingFontDeleteId(null);
                              onRemoveCustomFont(font.id);
                            }}
                            aria-label={`Подтвердить удаление шрифта ${font.name}`}
                            className="min-h-[38px] flex-1 cursor-pointer rounded-lg border border-[var(--status-crit-badge-border)] bg-[var(--status-crit)] px-2 text-xs font-bold text-white transition-opacity hover:opacity-90"
                          >
                            Да
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmingFontDeleteId(null)}
                            aria-label={`Отменить удаление шрифта ${font.name}`}
                            className="min-h-[38px] flex-1 cursor-pointer rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
                          >
                            Нет
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onUpdateSettings({ telemetryFont: font.id })}
                          aria-pressed={isActive}
                          className="flex w-full cursor-pointer flex-col items-center justify-center pr-6 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)]"
                        >
                          <span
                            className="text-base leading-none tracking-tight"
                            style={{
                              fontFamily: buildCustomFontCssFamily(font.familyName),
                              fontWeight: 700,
                              fontVariantNumeric: 'tabular-nums',
                              fontFeatureSettings: '"tnum" 1',
                            }}
                          >
                            110
                          </span>
                          <span
                            className={`mt-1 block max-w-full truncate px-1 text-[11px] font-semibold ${
                              isActive ? '' : 'text-[var(--text-primary)]'
                            }`}
                          >
                            {font.name}
                          </span>
                          <span className="block max-w-full truncate text-[9.5px] text-[var(--text-muted)]">
                            Свой шрифт
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmingFontDeleteId(font.id)}
                          aria-label={`Удалить шрифт ${font.name}`}
                          title={`Удалить шрифт ${font.name}`}
                          className="absolute top-0.5 right-0.5 flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-[var(--text-muted)] opacity-85 transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--status-crit)] hover:opacity-100"
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Sidebar Automotive Icon Style Selector (4 Variants) */}
          <div>
            <p className="mb-1 text-[11px] font-medium text-[var(--text-secondary)]">
              Стиль иконок бокового меню (4 варианта)
            </p>
            <div
              role="group"
              aria-label="Выбор стиля иконок"
              className="grid grid-cols-2 gap-1.5 sm:grid-cols-4"
            >
              {ICON_STYLE_OPTIONS.map((opt) => {
                const isActive = settings.iconStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ iconStyle: opt.id })}
                    aria-pressed={isActive}
                    className={`flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-2 text-xs font-semibold transition-colors ${
                      isActive
                        ? ''
                        : 'border-[var(--border-divider)] bg-[var(--bg-card-recessed)] text-[var(--text-secondary)] hover:border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                    }`}
                    style={
                      isActive
                        ? {
                            borderColor: 'var(--accent-border)',
                            backgroundColor: 'var(--accent-soft)',
                            color: 'var(--accent-bright)',
                          }
                        : undefined
                    }
                  >
                    {opt.id === 'cockpit-badge' ? (
                      <span
                        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md"
                        style={
                          isActive
                            ? {
                                backgroundColor: 'var(--accent)',
                                color: 'var(--accent-on-solid)',
                              }
                            : {
                                backgroundColor: 'var(--bg-card)',
                                border: '1px solid var(--border-subtle)',
                              }
                        }
                      >
                        <AutomotiveNavIcon
                          tab="engine"
                          styleVariant={opt.id}
                          isActive={isActive}
                          className="h-3.5 w-3.5"
                        />
                      </span>
                    ) : (
                      <AutomotiveNavIcon
                        tab="engine"
                        styleVariant={opt.id}
                        isActive={isActive}
                        className="h-4 w-4 shrink-0"
                      />
                    )}
                    <span
                      className={`truncate text-xs font-semibold ${
                        isActive ? '' : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {opt.shortLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Accent Theme (compact 4-col strip) */}
          <div>
            <p className="mb-1 text-[11px] font-medium text-[var(--text-secondary)]">
              Акцентный цвет (ночью ледяной синий, днём сапфир)
            </p>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {ACCENT_OPTIONS.map((opt) => {
                const isActive = settings.accentTheme === opt.id;
                const swatch =
                  resolvedTheme === 'light' ? opt.swatchLight : opt.swatchDark;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ accentTheme: opt.id })}
                    aria-pressed={isActive}
                    className={`flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-2 text-xs font-semibold transition-colors ${
                      isActive
                        ? 'text-[var(--text-primary)]'
                        : 'border-[var(--border-divider)] bg-[var(--bg-card-recessed)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                    style={
                      isActive
                        ? {
                            borderColor: 'var(--accent-border)',
                            backgroundColor: 'var(--accent-soft)',
                            color: 'var(--accent-bright)',
                          }
                        : undefined
                    }
                  >
                    <span
                      className="h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: swatch }}
                      aria-hidden="true"
                    />
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Numeric Typography Scale */}
          <div>
            <p className="mb-1 text-[11px] font-medium text-[var(--text-secondary)]">
              Масштаб цифр телеметрии
            </p>
            <div className="grid grid-cols-3 rounded-xl border border-[var(--border-divider)] bg-[var(--bg-card-recessed)] p-1">
              {SCALE_OPTIONS.map((opt) => {
                const isActive = settings.scalePreset === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ scalePreset: opt.id })}
                    aria-pressed={isActive}
                    className={`min-h-[44px] cursor-pointer rounded-lg border text-xs font-semibold transition-colors ${
                      isActive
                        ? ''
                        : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                    style={
                      isActive
                        ? {
                            borderColor: 'var(--accent-border)',
                            backgroundColor: 'var(--accent-soft)',
                            color: 'var(--accent-bright)',
                          }
                        : undefined
                    }
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Frame Mode & Border Contrast */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <p className="mb-1 text-[11px] font-medium text-[var(--text-secondary)]">
                Формат экрана
              </p>
              <div className="grid grid-cols-2 rounded-xl border border-[var(--border-divider)] bg-[var(--bg-card-recessed)] p-1">
                {FRAME_OPTIONS.map((opt) => {
                  const isActive = settings.frameMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateSettings({ frameMode: opt.id })}
                      aria-pressed={isActive}
                      className={`min-h-[44px] cursor-pointer rounded-lg border px-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                        isActive
                          ? ''
                          : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                      style={
                        isActive
                          ? {
                              borderColor: 'var(--accent-border)',
                              backgroundColor: 'var(--accent-soft)',
                              color: 'var(--accent-bright)',
                            }
                          : undefined
                      }
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="mb-1 text-[11px] font-medium text-[var(--text-secondary)]">
                Контраст карточек
              </p>
              <div className="grid grid-cols-2 rounded-xl border border-[var(--border-divider)] bg-[var(--bg-card-recessed)] p-1">
                {CONTRAST_OPTIONS.map((opt) => {
                  const isActive = settings.contrastMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateSettings({ contrastMode: opt.id })}
                      aria-pressed={isActive}
                      className={`min-h-[44px] cursor-pointer rounded-lg border px-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                        isActive
                          ? ''
                          : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                      style={
                        isActive
                          ? {
                              borderColor: 'var(--accent-border)',
                              backgroundColor: 'var(--accent-soft)',
                              color: 'var(--accent-bright)',
                            }
                          : undefined
                      }
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Toggles */}
          <div className="grid grid-cols-1 gap-2 border-t border-[var(--border-divider)] pt-2 sm:grid-cols-2">
            <label className="flex min-h-[48px] cursor-pointer items-center justify-between gap-2 rounded-xl border border-[var(--border-divider)] bg-[var(--bg-card-recessed)] px-3 py-2">
              <div className="min-w-0">
                <span className="block truncate text-xs font-semibold text-[var(--text-primary)]">
                  PID-коды в заголовках
                </span>
                <span className="block truncate text-[10.5px] text-[var(--text-muted)]">
                  0105, 2101[36], 0142
                </span>
              </div>
              <input
                type="checkbox"
                checked={settings.showPidCodes}
                onChange={(e) =>
                  onUpdateSettings({ showPidCodes: e.target.checked })
                }
                className="h-5 w-5 shrink-0 cursor-pointer accent-[var(--accent)]"
              />
            </label>

            <label className="flex min-h-[48px] cursor-pointer items-center justify-between gap-2 rounded-xl border border-[var(--border-divider)] bg-[var(--bg-card-recessed)] px-3 py-2">
              <div className="min-w-0">
                <span className="block truncate text-xs font-semibold text-[var(--text-primary)]">
                  Свечение шкал
                </span>
                <span className="block truncate text-[10.5px] text-[var(--text-muted)]">
                  LED-ореол активных делений
                </span>
              </div>
              <input
                type="checkbox"
                checked={settings.rpmGlow}
                onChange={(e) => onUpdateSettings({ rpmGlow: e.target.checked })}
                className="h-5 w-5 shrink-0 cursor-pointer accent-[var(--accent)]"
              />
            </label>
          </div>
        </DashboardCard>

        {/* Card 2: Alert Thresholds */}
        <div className="flex flex-col gap-3">
          <DashboardCard
            icon={<Wrench className="h-4 w-4" />}
            title="ПОРОГИ ПРЕДУПРЕЖДЕНИЙ"
            className="flex-1"
            bodyClassName="justify-start gap-5 pt-4"
          >
            {/* Coolant threshold */}
            <div className="block">
              <div className="mb-1.5 flex items-baseline justify-between text-xs">
                <label
                  htmlFor="threshold-coolant"
                  className="font-medium text-[var(--text-secondary)]"
                >
                  Порог нагрева ОЖ (шаг 1 °C)
                </label>
                <span className="font-telemetry tabular-nums text-sm font-semibold text-[var(--text-primary)]">
                  {settings.coolantWarnC}{' '}
                  <span className="font-ui text-xs font-normal opacity-85">°C</span>
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => stepCoolant(-1)}
                  disabled={settings.coolantWarnC <= 95}
                  aria-label="Уменьшить порог нагрева ОЖ на 1 °C"
                  className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card-recessed)] text-[var(--text-primary)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent-bright)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Minus className="h-4 w-4" aria-hidden="true" />
                </button>
                <input
                  id="threshold-coolant"
                  type="range"
                  min={95}
                  max={110}
                  step={1}
                  value={settings.coolantWarnC}
                  onChange={(e) =>
                    onUpdateSettings({ coolantWarnC: Number(e.target.value) })
                  }
                  className="h-11 min-w-0 flex-1 cursor-pointer accent-[var(--accent)]"
                />
                <button
                  type="button"
                  onClick={() => stepCoolant(1)}
                  disabled={settings.coolantWarnC >= 110}
                  aria-label="Увеличить порог нагрева ОЖ на 1 °C"
                  className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card-recessed)] text-[var(--text-primary)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent-bright)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* ATF threshold */}
            <div className="block">
              <div className="mb-1.5 flex items-baseline justify-between text-xs">
                <label
                  htmlFor="threshold-atf"
                  className="font-medium text-[var(--text-secondary)]"
                >
                  Порог нагрева АКПП (ATF, шаг 1 °C)
                </label>
                <span className="font-telemetry tabular-nums text-sm font-semibold text-[var(--text-primary)]">
                  {settings.atfWarnC}{' '}
                  <span className="font-ui text-xs font-normal opacity-85">°C</span>
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => stepAtf(-1)}
                  disabled={settings.atfWarnC <= 85}
                  aria-label="Уменьшить порог нагрева АКПП на 1 °C"
                  className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card-recessed)] text-[var(--text-primary)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent-bright)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Minus className="h-4 w-4" aria-hidden="true" />
                </button>
                <input
                  id="threshold-atf"
                  type="range"
                  min={85}
                  max={110}
                  step={1}
                  value={settings.atfWarnC}
                  onChange={(e) =>
                    onUpdateSettings({ atfWarnC: Number(e.target.value) })
                  }
                  className="h-11 min-w-0 flex-1 cursor-pointer accent-[var(--accent)]"
                />
                <button
                  type="button"
                  onClick={() => stepAtf(1)}
                  disabled={settings.atfWarnC >= 110}
                  aria-label="Увеличить порог нагрева АКПП на 1 °C"
                  className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card-recessed)] text-[var(--text-primary)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent-bright)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Battery low voltage threshold */}
            <div className="block">
              <div className="mb-1.5 flex items-baseline justify-between text-xs">
                <label
                  htmlFor="threshold-voltage"
                  className="font-medium text-[var(--text-secondary)]"
                >
                  Нижний порог АКБ (ЭБУ, шаг 0.1 В)
                </label>
                <span className="font-telemetry tabular-nums text-sm font-semibold text-[var(--text-primary)]">
                  {settings.lowVoltageWarnV.toFixed(1)}{' '}
                  <span className="font-ui text-xs font-normal opacity-85">В</span>
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => stepLowVoltage(-0.1)}
                  disabled={settings.lowVoltageWarnV <= 11.5}
                  aria-label="Уменьшить нижний порог АКБ на 0.1 В"
                  className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card-recessed)] text-[var(--text-primary)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent-bright)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Minus className="h-4 w-4" aria-hidden="true" />
                </button>
                <input
                  id="threshold-voltage"
                  type="range"
                  min={11.5}
                  max={12.6}
                  step={0.1}
                  value={settings.lowVoltageWarnV}
                  onChange={(e) =>
                    onUpdateSettings({ lowVoltageWarnV: Number(e.target.value) })
                  }
                  className="h-11 min-w-0 flex-1 cursor-pointer accent-[var(--accent)]"
                />
                <button
                  type="button"
                  onClick={() => stepLowVoltage(0.1)}
                  disabled={settings.lowVoltageWarnV >= 12.6}
                  aria-label="Увеличить нижний порог АКБ на 0.1 В"
                  className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card-recessed)] text-[var(--text-primary)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent-bright)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </DashboardCard>
        </div>
      </div>
    </div>
  );
}
