import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browser, css, desktop, phone } from '../src/frames.js';
import { resolveTheme, themes } from '../src/themes.js';

const box = { x: 10.123, y: 20, w: 400, h: 300, src: 'data:image/png;base64,AAAA' };

test('browser shows the address it is given, and no address bar text without one', () => {
  assert.match(browser({ ...box, address: 'me.github.io/<b>app</b>' }), /<span>me\.github\.io\/<b>app<\/b><\/span>/);
  assert.doesNotMatch(browser({ ...box, address: null }), /class="url"/);
  assert.match(browser(box), /left:10\.12px/);
});

test('desktop escapes its title and puts the controls on the side the style asks', () => {
  const win = desktop({ ...box, title: '<script>x</script>' });
  assert.match(win, /&lt;script&gt;x&lt;\/script&gt;/);
  assert.match(win, /class="ctl"/);
  const mac = desktop({ ...box, title: 'App', style: 'mac' });
  assert.match(mac, /class="bar desk mac"/);
  assert.doesNotMatch(mac, /class="ctl"/);
});

test('phone escapes its status bar values', () => {
  const html = phone({ ...box, bar: 'red"><x', ink: '#fff"/><y', time: '<9:41>' });
  assert.doesNotMatch(html, /<x|<y|<9/);
  assert.match(html, /&lt;9:41&gt;/);
});

test('image position and filter go into the style, escaped', () => {
  const html = browser({ ...box, position: 'center 20%', filter: 'brightness(1.1) url("x")' });
  assert.match(html, /style="object-position:center 20%;filter:brightness\(1\.1\) url\(&quot;x&quot;\)"/);
});

test('css uses the theme and the font', () => {
  const sheet = css({ width: 1600, height: 1000, theme: resolveTheme('paper'), font: 'data:font/woff2;base64,AA' });
  assert.match(sheet, /src: url\(data:font\/woff2;base64,AA\)/);
  assert.ok(sheet.includes(themes.paper.background));
  assert.ok(sheet.includes('#ffffff'), 'light chrome');
});

test('resolveTheme applies a project glow', () => {
  const one = resolveTheme('night', { glow: 'rgb(1 2 3)', glowAt: '50% 10%' });
  assert.deepEqual(one.glow, ['rgb(1 2 3)', 'rgb(1 2 3)']);
  assert.deepEqual(one.glowAt, ['50% 10%', themes.night.glowAt[1]]);
  const two = resolveTheme('slate', { glow: ['a', 'b'] });
  assert.deepEqual(two.glow, ['a', 'b']);
  assert.deepEqual(resolveTheme('slate').glow, themes.slate.glow);
});

test('resolveTheme fills an object theme from night', () => {
  const t = resolveTheme({ background: '#000', chrome: 'light' });
  assert.equal(t.background, '#000');
  assert.equal(t.chrome, 'light');
  assert.equal(t.dots, themes.night.dots);
  assert.throws(() => resolveTheme('neon'), /Unknown theme "neon"/);
});
