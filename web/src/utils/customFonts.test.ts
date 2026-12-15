import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  buildCustomFontCssFamily,
  createCustomFontRecord,
  formatUploadedFontName,
  isValidTelemetryFontId,
  purgeShadowedBuiltInFonts,
  removeCustomFontFromList,
  resolveActiveCustomFont,
} from './customFonts';

test('formatUploadedFontName cleans extensions and separators into readable names', () => {
  assert.equal(formatUploadedFontName('DIN_Pro-Bold.woff2'), 'DIN Pro Bold');
  assert.equal(formatUploadedFontName('MyFont.TTF'), 'MyFont');
  assert.equal(formatUploadedFontName('.woff2'), 'Пользовательский шрифт');
});

test('createCustomFontRecord creates an isolated family name that never shadows built-in fonts', () => {
  const font = createCustomFontRecord('Helios.ttf', 'data:font/ttf;base64,AAA', '123-abc');
  assert.equal(font.id, 'custom-123-abc');
  assert.equal(font.name, 'Helios');
  assert.equal(font.familyName, 'SantaFeCustom_123_abc');
  assert.notEqual(font.familyName, 'Helios');
  assert.equal(
    buildCustomFontCssFamily(font.familyName),
    "'SantaFeCustom_123_abc', 'Arimo', sans-serif",
  );
});

test('isValidTelemetryFontId and removeCustomFontFromList preserve built-ins and handle active fallback', () => {
  const customA = createCustomFontRecord('Eurostile.woff2', 'data:font/woff2;base64,A', 'a1');
  const customB = createCustomFontRecord('Orbitron.ttf', 'data:font/ttf;base64,B', 'b2');
  const list = [customA, customB];

  assert.equal(isValidTelemetryFontId('helios', list), true);
  assert.equal(isValidTelemetryFontId('tt-fors', list), true);
  assert.equal(isValidTelemetryFontId('tt-commons', list), true);
  assert.equal(isValidTelemetryFontId('ds-digital', list), true);
  assert.equal(isValidTelemetryFontId(customA.id, list), true);
  assert.equal(isValidTelemetryFontId('custom-missing', list), false);

  assert.equal(resolveActiveCustomFont(customB.id, list)?.name, 'Orbitron');
  assert.equal(resolveActiveCustomFont('helios', list), undefined);

  // Removing inactive font keeps active font unchanged
  const res1 = removeCustomFontFromList(list, customA.id, customB.id);
  assert.equal(res1.nextFonts.length, 1);
  assert.equal(res1.nextActiveFontId, customB.id);

  // Removing active font falls back cleanly to Helios
  const res2 = removeCustomFontFromList(list, customB.id, customB.id);
  assert.equal(res2.nextFonts.length, 1);
  assert.equal(res2.nextActiveFontId, 'helios');
});

test('purgeShadowedBuiltInFonts skips the CSS-connected DS-Digital face', () => {
  const faces = [
    { family: 'DS-Digital' },
    { family: '"Helios"' },
    { family: 'TT Fors' },
    { family: 'SomeOtherFont' },
  ];
  const deleted: string[] = [];
  const fontSet = {
    forEach(callback: (face: { family: string }) => void) {
      faces.forEach((face) => callback(face));
    },
    delete(face: { family: string }) {
      deleted.push(face.family);
      return true;
    },
  };

  assert.equal(purgeShadowedBuiltInFonts(fontSet as unknown as FontFaceSet), 2);
  assert.deepEqual(deleted, ['"Helios"', 'TT Fors']);
});
