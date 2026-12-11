// The whole pipeline in a real browser: capture live pages, frame them, write the shots.
// Skipped where Playwright or its Chromium isn't installed.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { test } from 'node:test';
import { launch, loadPlaywright } from '../src/browser.js';
import { run, tempDir } from './helpers.js';

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>
  body { margin: 0; font: 16px sans-serif; background: #fff; }
  header { height: 60px; background: rgb(20 90 200); color: #fff; }
  .ad { position: absolute; left: 100px; top: 200px; width: 200px; height: 100px; background: red; }
</style></head><body><header>Header</header><p id="name"></p><div class="ad"></div>
<script>document.getElementById('name').textContent = localStorage.getItem('name') ?? 'nobody';</script>
</body></html>`;

/** Width and height of a WebP, from its header. */
function webpSize(b) {
  assert.equal(b.toString('ascii', 0, 4), 'RIFF');
  assert.equal(b.toString('ascii', 8, 12), 'WEBP');
  const chunk = b.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  if (chunk === 'VP8L') {
    const bits = b.readUInt32LE(21);
    return [1 + (bits & 0x3fff), 1 + ((bits >> 14) & 0x3fff)];
  }
  return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
}

let browser = null;
let skip = false;
try {
  browser = await launch(await loadPlaywright());
} catch (e) {
  skip = `needs Playwright and Chromium (${e.message.split('\n')[0]})`;
}

test('shots: capture, frame and write', { skip, timeout: 120_000 }, async (t) => {
  t.after(() => browser.close());
  const server = createServer((req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE));
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;

  const dir = await tempDir(t);
  // A screenshot to stand in for one taken by hand.
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  await page.setContent('<body style="margin:0;background:rgb(200 60 50)"></body>');
  await writeFile(join(dir, 'play.png'), await page.screenshot());

  await writeFile(
    join(dir, 'shipshot.config.js'),
    `export default {
      size: [1600, 1000],
      projects: {
        web: {
          url: '${base}/',
          layout: 'browser-phone',
          shots: {
            desk: {
              path: '/',
              viewport: [800, 500],
              storage: { local: { name: 'Ada' } },
              hide: '.ad',
              prepare: async (page) => { globalThis.seen = await page.evaluate(() => document.getElementById('name').textContent); },
            },
            phone: { path: '/', mobile: true },
          },
        },
        game: { layout: 'window', shots: { play: { file: 'play.png', title: 'Game' } } },
        later: { shots: { play: { file: 'not-yet.png' } } },
      },
    };`,
  );
  const config = join(dir, 'shipshot.config.js');

  const shots = await run(['shots', 'web', 'game', '--html', '-c', config]);
  assert.equal(shots.code, 0, shots.out);
  assert.match(shots.out, /desk\s+✓ captured/);
  assert.match(shots.out, /play\s+provided/);

  // The page saw its seeded storage, and the hidden element is gone from the capture.
  assert.equal(globalThis.seen, 'Ada');
  const desk = await readFile(join(dir, 'shots/sources/web/desk.webp'));
  assert.deepEqual(webpSize(desk), [1600, 1000]);
  assert.deepEqual(webpSize(await readFile(join(dir, 'shots/sources/web/phone.webp'))), [1170, 2532]);
  const pixel = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = new OffscreenCanvas(img.width, img.height).getContext('2d');
    c.drawImage(img, 0, 0);
    return [...c.getImageData(400, 500, 1, 1).data.slice(0, 3)];
  }, `data:image/webp;base64,${desk.toString('base64')}`);
  assert.ok(pixel.every((v) => v > 240), `expected white where .ad was, got ${pixel}`);

  // The shots: the right size, a local address left out, the phone's status bar in the header's colour.
  for (const id of ['web', 'game']) assert.deepEqual(webpSize(await readFile(join(dir, `shots/${id}.webp`))), [1600, 1000]);
  const html = await readFile(join(dir, 'shots/web.html'), 'utf8');
  assert.doesNotMatch(html, /class="url"/);
  const [, r, g, b] = html.match(/class="status" style="background:rgb\((\d+) (\d+) (\d+)\)/).map(Number);
  assert.ok(Math.abs(r - 20) < 8 && Math.abs(g - 90) < 8 && Math.abs(b - 200) < 8, `status bar ${r} ${g} ${b}`);
  assert.match(await readFile(join(dir, 'shots/game.html'), 'utf8'), /Game<\/div>/);

  // Re-framing needs no capture; a missing file is reported, and nothing is written for it.
  const compose = await run(['compose', 'game', '-c', config]);
  assert.equal(compose.code, 0, compose.out);
  const later = await run(['shots', 'later', '-c', config]);
  assert.equal(later.code, 1);
  assert.match(later.out, /missing\s+\S*not-yet\.png \(add it by hand\)/);
  assert.match(later.out, /skipped: a source is missing/);
  assert.ok(!existsSync(join(dir, 'shots/later.webp')));
});
