import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BAR } from '../src/frames.js';
import { STAGE, frameHtml, layoutBody, presets } from '../src/layouts.js';

const shot = (name, width = 1280, height = 800, extra = {}) => ({ name, src: `data:${name}`, width, height, address: null, ...extra });

test('every preset keeps its frames on the stage', () => {
  const sizes = [
    [1280, 800],
    [2400, 900],
    [800, 1200],
    [390, 844],
  ];
  for (const [name, preset] of Object.entries(presets)) {
    for (let n = preset.shots[0]; n <= preset.shots[1]; n++) {
      for (const [w, h] of sizes) {
        const placed = preset.place(Array.from({ length: n }, (_, i) => shot(`s${i}`, w, h)));
        assert.equal(placed.length, n, name);
        for (const p of placed) {
          const outerW = p.kind === 'phone' ? p.w + 22 : p.w;
          const outerH = p.kind === 'phone' ? p.h + 22 : p.h + (p.kind === 'browser' ? BAR.browser : BAR.desktop);
          assert.ok(p.x >= 0 && p.y >= 0, `${name}: starts on the stage`);
          assert.ok(p.x + outerW <= STAGE.width && p.y + outerH <= STAGE.height, `${name} (${n} of ${w}×${h}): ends on the stage`);
        }
      }
    }
  }
});

test('a single window takes its source shape, within limits', () => {
  const [wide] = presets.browser.place([shot('a', 1600, 800)]);
  assert.equal(Math.round(wide.w / wide.h), 2);
  const [tall] = presets.window.place([shot('a', 800, 1600)]);
  assert.equal(Math.round((tall.w / tall.h) * 10) / 10, 1.2);
  assert.equal(tall.h + BAR.desktop, 800);
});

test('layoutBody scales the stage to the canvas and centres it', () => {
  const shots = [shot('a')];
  const small = layoutBody('browser', shots, { width: 1200, height: 750 });
  assert.match(small, /transform:scale\(0\.75\)/);
  assert.match(small, /left:0px;top:0px/);
  const tall = layoutBody('browser', shots, { width: 1600, height: 1200 });
  assert.match(tall, /transform:scale\(1\)/);
  assert.match(tall, /left:0px;top:100px/);
});

test('shots fill the frames in order', () => {
  const html = layoutBody('browser-phone', [shot('page', 1280, 800, { src: 'data:page' }), shot('phone', 390, 844, { src: 'data:phone' })], STAGE);
  assert.ok(html.indexOf('class="win"') < html.indexOf('class="phone"'));
  assert.ok(html.indexOf('data:page') < html.indexOf('data:phone'));
});

test('a shot can swap its window for an app window, or back', () => {
  const html = layoutBody('overlap', [shot('term', 1280, 800, { frame: 'window', title: 'Terminal' }), shot('site')], STAGE);
  assert.equal((html.match(/class="bar desk"/g) ?? []).length, 1);
  assert.match(html, /Terminal/);
  const back = layoutBody('windows', [shot('a', 1280, 800, { frame: 'browser' }), shot('b')], STAGE);
  assert.equal((back.match(/class="bar desk"/g) ?? []).length, 1);
  // A phone stays a phone.
  const phone = frameHtml({ kind: 'phone', a: shot('p', 390, 844, { frame: 'window' }), x: 0, y: 0, w: 300, h: 660 }, 1);
  assert.match(phone, /class="phone"/);
});

test('a phone shot can show less than its frame holds', () => {
  const html = frameHtml({ kind: 'phone', a: shot('p', 390, 844, { crop: 500 }), x: 0, y: 0, w: 300, h: 660 }, 1);
  assert.match(html, /class="screen" style="height:500px"/);
  assert.match(html, /class="pv" style="height:456px"/);
});

test('a layout function gets the canvas, the shots by name, and the frames', async () => {
  let seen;
  const html = await layoutBody(
    (ctx) => {
      seen = ctx;
      return ctx.browser({ x: 10, y: 10, w: 500, h: 300, src: ctx.shots.home.src, address: 'x.dev' });
    },
    [shot('home')],
    { width: 1200, height: 800 },
  );
  assert.equal(seen.width, 1200);
  assert.equal(seen.height, 800);
  assert.equal(seen.shots.home.src, 'data:home');
  assert.equal(typeof seen.phone, 'function');
  assert.equal(typeof seen.desktop, 'function');
  assert.match(html, /class="win"/);
});
