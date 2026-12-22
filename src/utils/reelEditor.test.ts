import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampTrimRange,
  computeEffectiveReelDuration,
  formatDurationClock,
  getReelFilterCss,
  normalizeReelEdits,
  parseHashtags,
} from './reelEditor.ts';

test('clampTrimRange guarantees at least 1s span within total duration', () => {
  assert.deepEqual(clampTrimRange(-5, 0, 20), { trimStart: 0, trimEnd: 1 });
  assert.deepEqual(clampTrimRange(18, 25, 20), { trimStart: 18, trimEnd: 20 });
  assert.deepEqual(clampTrimRange(2, 12.4, 30), { trimStart: 2, trimEnd: 12.4 });
});

test('computeEffectiveReelDuration scales properly by playback speed', () => {
  assert.equal(computeEffectiveReelDuration(0, 20, 2), 10);
  assert.equal(computeEffectiveReelDuration(0, 10, 0.5), 20);
  assert.equal(formatDurationClock(75), '01:15');
});

test('parseHashtags deduplicates and caps hashtags cleanly', () => {
  const tags = parseHashtags('Kigali night #kigali #PKAll #Kigali #fyp #dance');
  assert.deepEqual(tags, ['#kigali', '#PKAll', '#fyp', '#dance']);
});

test('getReelFilterCss and normalizeReelEdits enforce safe defaults', () => {
  assert.notEqual(getReelFilterCss('cyber-green'), 'none');
  const norm = normalizeReelEdits({
    filter: 'warm',
    speed: 1.5,
    overlayText: '  Hello Kigali  ',
    mirrored: true,
    rotationDeg: 90,
    privacy: 'friends',
  });
  assert.equal(norm.filter, 'warm');
  assert.equal(norm.speed, 1.5);
  assert.equal(norm.overlayText, 'Hello Kigali');
  assert.equal(norm.mirrored, true);
  assert.equal(norm.rotationDeg, 90);
  assert.equal(norm.privacy, 'friends');
});
