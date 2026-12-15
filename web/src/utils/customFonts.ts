import type {
  CustomTelemetryFont,
  TelemetryFontId,
} from '../types/dashboard';
import { TELEMETRY_FONT_OPTIONS } from './telemetry';

// DS-Digital is a CSS-connected @font-face: deleting it from document.fonts
// throws, and isolated custom fonts can never shadow it anyway.
const BUILT_IN_FAMILIES = new Set(
  TELEMETRY_FONT_OPTIONS.filter((f) => f.id !== 'ds-digital').map((f) =>
    f.primaryFamily.toLowerCase(),
  ),
);

export function formatUploadedFontName(fileName: string): string {
  const withoutExt = fileName.replace(/\.(ttf|otf|woff2?|eot)$/i, '');
  const normalized = withoutExt
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return 'Пользовательский шрифт';
  return normalized.slice(0, 28);
}

export function createCustomFontRecord(
  fileName: string,
  dataUrl: string,
  uid = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
): CustomTelemetryFont {
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '');
  return {
    id: `custom-${safeUid}`,
    name: formatUploadedFontName(fileName),
    fileName,
    familyName: `SantaFeCustom_${safeUid.replace(/-/g, '_')}`,
    dataUrl,
  };
}

export function buildCustomFontCssFamily(familyName: string): string {
  return `'${familyName}', 'Arimo', sans-serif`;
}

export function isValidTelemetryFontId(
  fontId: string,
  customFonts: CustomTelemetryFont[],
): fontId is TelemetryFontId {
  if (TELEMETRY_FONT_OPTIONS.some((f) => f.id === fontId)) {
    return true;
  }
  return customFonts.some((f) => f.id === fontId);
}

export function resolveActiveCustomFont(
  fontId: TelemetryFontId,
  customFonts: CustomTelemetryFont[],
): CustomTelemetryFont | undefined {
  return customFonts.find((f) => f.id === fontId);
}

export function removeCustomFontFromList(
  customFonts: CustomTelemetryFont[],
  idToRemove: string,
  activeFontId: TelemetryFontId,
): {
  nextFonts: CustomTelemetryFont[];
  nextActiveFontId: TelemetryFontId;
} {
  const nextFonts = customFonts.filter((f) => f.id !== idToRemove);
  const nextActiveFontId: TelemetryFontId =
    activeFontId === idToRemove ? 'helios' : activeFontId;
  return { nextFonts, nextActiveFontId };
}

/**
 * Removes any dynamically injected FontFace entries that previously shadowed
 * built-in preset family names ('Helios', 'TT Fors', 'TT Commons Pro') so
 * built-in fonts are cleanly restored.
 */
export function purgeShadowedBuiltInFonts(fontSet?: FontFaceSet): number {
  if (!fontSet) return 0;
  let removed = 0;
  const toDelete: FontFace[] = [];
  fontSet.forEach((face) => {
    const cleanFamily = face.family.replace(/^['"]|['"]$/g, '').toLowerCase();
    if (BUILT_IN_FAMILIES.has(cleanFamily)) {
      toDelete.push(face);
    }
  });
  for (const face of toDelete) {
    if (fontSet.delete(face)) {
      removed += 1;
    }
  }
  return removed;
}
