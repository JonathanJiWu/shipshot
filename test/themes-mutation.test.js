import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveTheme, themes } from '../src/themes.js';

test('resolveTheme never changes the built-in themes', () => {
  const before = JSON.stringify(themes);
  resolveTheme('night', { glow: ['x', 'y'], glowAt: ['1% 1%', '2% 2%'] });
  resolveTheme({ glow: ['z'] });
  assert.equal(JSON.stringify(themes), before);
});
