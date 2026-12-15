import { test } from 'vitest';
import assert from 'node:assert/strict';
import { buildLimitMilestones } from './useEngineHoursMotion';

test('buildLimitMilestones preserves 250 and 300 reference labels', () => {
  const m250 = buildLimitMilestones(250);
  assert.deepEqual(
    m250.map((m) => m.topLabel),
    ['0 ч', '50', '100', '150 ч', '200 ч', '250 ч'],
  );
  assert.deepEqual(
    m250.map((m) => m.bottomLabel),
    ['Старт', undefined, undefined, 'Проверка', 'Внимание', 'Лимит замены'],
  );

  const m300 = buildLimitMilestones(300);
  assert.deepEqual(
    m300.map((m) => m.topLabel),
    ['0 ч', '50', '100', '150', '200 ч', '250 ч', '300 ч'],
  );
  assert.deepEqual(
    m300.map((m) => m.bottomLabel),
    ['Старт', undefined, undefined, undefined, 'Проверка', undefined, 'Лимит замены'],
  );
});

test('buildLimitMilestones adapts to arbitrary custom limits without overflow', () => {
  const m333 = buildLimitMilestones(333);
  const last333 = m333[m333.length - 1];
  assert.equal(last333.hours, 333);
  assert.equal(last333.ratio, 1);
  assert.equal(last333.topLabel, '333 ч');
  assert.equal(last333.bottomLabel, 'Лимит замены');
  assert.ok(m333.every((m) => m.hours >= 0 && m.hours <= 333));
  assert.ok(m333.some((m) => m.topLabel === '233 ч'));
  assert.ok(m333.some((m) => m.topLabel === '283 ч'));
  const attention333 = m333.find((m) => m.topLabel === '283 ч');
  assert.equal(attention333?.bottomLabel, undefined);

  const m500 = buildLimitMilestones(500);
  assert.equal(m500[0].hours, 0);
  assert.equal(m500[0].bottomLabel, 'Старт');
  assert.equal(m500[m500.length - 1].hours, 500);
  assert.equal(m500[m500.length - 1].ratio, 1);
  assert.ok(m500.every((m) => m.hours >= 0 && m.hours <= 500));
});
