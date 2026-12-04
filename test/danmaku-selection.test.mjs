import test from 'node:test';
import assert from 'node:assert/strict';

import { selectDanmaku } from '../dist/src/index.js';

function d(text, time) {
  return { text, time, color: '#FFFFFF', border: false, mode: 1 };
}

test('a non-zero episode accepts only its numeric key', () => {
  const selection = selectDanmaku(
    {
      1: [d('episode one', 1)],
      2: [d('episode two', 2)],
    },
    { episodeNumber: 2 },
  );
  assert.equal(selection.key, '2');
  assert.equal(selection.usedLegacyFallback, false);
  assert.deepEqual(selection.items.map((item) => item.text), ['episode two']);
});

test('a missing episode does not fall back to another episode', () => {
  const selection = selectDanmaku(
    {
      1: [d('episode one', 1)],
      2: [d('episode two', 2)],
    },
    { episodeNumber: 3 },
  );
  assert.equal(selection.key, null);
  assert.deepEqual(selection.items, []);
  assert.equal(selection.usedLegacyFallback, false);
});

test('an existing but empty episode key is reported and stays empty', () => {
  const selection = selectDanmaku({ 2: [] }, { episodeNumber: 2 });
  assert.equal(selection.key, '2');
  assert.deepEqual(selection.items, []);
  assert.equal(selection.usedLegacyFallback, false);
});

test('whole-work requests prefer the named default key', () => {
  const selection = selectDanmaku(
    {
      default: [d('whole work', 3)],
      0: [d('legacy zero', 4)],
    },
    { episodeNumber: 0 },
  );
  assert.equal(selection.key, 'default');
  assert.equal(selection.usedLegacyFallback, false);
  assert.deepEqual(selection.items.map((item) => item.text), ['whole work']);
});

test('an empty default key still wins over legacy keys', () => {
  const selection = selectDanmaku(
    {
      default: [],
      0: [d('legacy zero', 4)],
    },
    { episodeNumber: 0, allowLegacyKeyFallback: true },
  );
  assert.equal(selection.key, 'default');
  assert.deepEqual(selection.items, []);
  assert.equal(selection.usedLegacyFallback, false);
});

test('legacy zero/one fallback is opt-in', () => {
  const disabled = selectDanmaku(
    { 0: [d('legacy zero', 1)] },
    { episodeNumber: 0 },
  );
  assert.equal(disabled.key, null);
  assert.deepEqual(disabled.items, []);
  assert.equal(disabled.usedLegacyFallback, false);

  const enabled = selectDanmaku(
    { 0: [d('legacy zero', 1)] },
    { episodeNumber: 0, allowLegacyKeyFallback: true },
  );
  assert.equal(enabled.key, '0');
  assert.equal(enabled.usedLegacyFallback, true);
  assert.deepEqual(enabled.items.map((item) => item.text), ['legacy zero']);

  const one = selectDanmaku(
    { 1: [d('legacy one', 1)] },
    { episodeNumber: 0, allowLegacyKeyFallback: true },
  );
  assert.equal(one.key, '1');
  assert.equal(one.usedLegacyFallback, true);
});

test('a single title-keyed payload is a legacy fallback when enabled', () => {
  const enabled = selectDanmaku(
    { 'Some Show': [d('title keyed', 1)] },
    { episodeNumber: 0, allowLegacyKeyFallback: true },
  );
  assert.equal(enabled.key, 'Some Show');
  assert.equal(enabled.usedLegacyFallback, true);
  assert.deepEqual(enabled.items.map((item) => item.text), ['title keyed']);

  const disabled = selectDanmaku(
    { 'Some Show': [d('title keyed', 1)] },
    { episodeNumber: 0 },
  );
  assert.equal(disabled.key, null);
  assert.deepEqual(disabled.items, []);
  assert.equal(disabled.usedLegacyFallback, false);
});

test('drops blank, negative, and non-finite times and sorts stably', () => {
  const selection = selectDanmaku(
    {
      3: [
        d('   ', 5),
        d('late', 9),
        d('early', 1),
        d('negative', -1),
        d('infinite', Number.POSITIVE_INFINITY),
        d('nan', Number.NaN),
        d('tie-first', 2),
        d('tie-second', 2),
      ],
    },
    { episodeNumber: 3 },
  );
  assert.deepEqual(
    selection.items.map((item) => item.text),
    ['early', 'tie-first', 'tie-second', 'late'],
  );
  assert.deepEqual(
    selection.items.map((item) => item.time),
    [1, 2, 2, 9],
  );
});

test('an empty payload selects nothing', () => {
  const selection = selectDanmaku(
    {},
    { episodeNumber: 0, allowLegacyKeyFallback: true },
  );
  assert.equal(selection.key, null);
  assert.deepEqual(selection.items, []);
  assert.equal(selection.usedLegacyFallback, false);
});
