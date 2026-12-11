import { createRequire } from 'node:module';
import { join } from 'node:path';
import { UserError } from './util.js';

/** Software WebGL, so 3D pages render the same on any machine, GPU or not. */
export const WEBGL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

/**
 * Playwright, from the project being shot first (its own install wins), then from shipshot's
 * install, then from a global install on NODE_PATH.
 */
export async function loadPlaywright(cwd = process.cwd()) {
  const attempts = [
    () => createRequire(join(cwd, 'package.json'))('playwright'),
    () => import('playwright'),
    () => createRequire(import.meta.url)('playwright'),
  ];
  for (const attempt of attempts) {
    try {
      const pw = await attempt();
      const mod = pw.default ?? pw;
      if (mod?.chromium) return mod;
    } catch {
      // try the next place
    }
  }
  throw new UserError('shipshot needs Playwright: npm i -D playwright && npx playwright install chromium');
}

/** Launch Chromium. SHIPSHOT_CHROMIUM points at a browser binary of your own. */
export async function launch(pw, { webgl = false } = {}) {
  const args = ['--autoplay-policy=no-user-gesture-required', '--hide-scrollbars', ...(webgl ? WEBGL_ARGS : [])];
  const executablePath = process.env.SHIPSHOT_CHROMIUM || undefined;
  try {
    return await pw.chromium.launch({ args, executablePath });
  } catch (e) {
    const hint = /Executable doesn't exist|install/i.test(e.message) ? '\n  Install the browser: npx playwright install chromium' : '';
    throw new UserError(`Couldn't start Chromium: ${e.message.split('\n')[0]}${hint}`);
  }
}

/**
 * Re-encode an image in the browser: PNG bytes in, WebP/PNG/JPEG bytes out. Chromium's
 * encoders do the work, so shipshot needs no image library.
 */
export async function encode(page, bytes, format, quality) {
  if (format === 'png' && isPng(bytes)) return bytes;
  const type = format === 'jpeg' ? 'image/jpeg' : format === 'png' ? 'image/png' : 'image/webp';
  const b64 = await page.evaluate(
    async ({ data, type, quality }) => {
      const blob = await (await fetch(`data:application/octet-stream;base64,${data}`)).blob();
      const bitmap = await createImageBitmap(blob);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      canvas.getContext('2d').drawImage(bitmap, 0, 0);
      const out = await canvas.convertToBlob({ type, quality: quality / 100 });
      if (out.type !== type) throw new Error(`This Chromium can't encode ${type}`);
      const buf = new Uint8Array(await out.arrayBuffer());
      let s = '';
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return btoa(s);
    },
    { data: Buffer.from(bytes).toString('base64'), type, quality },
  );
  return Buffer.from(b64, 'base64');
}

/** Pixel size of an image, read in the browser. */
export async function measure(page, src) {
  return page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    return { width: img.naturalWidth, height: img.naturalHeight };
  }, src);
}

/**
 * The colour along an image's top edge (a header bar, usually), and an ink that reads on it:
 * the median of points across the top rows, so a logo or a button doesn't skew it.
 */
export async function topColor(page, src) {
  return page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const w = 64;
    const c = new OffscreenCanvas(w, 2);
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0, img.naturalWidth, Math.max(2, Math.round(img.naturalWidth / 160)), 0, 0, w, 2);
    const d = g.getImageData(0, 0, w, 2).data;
    const ch = [[], [], []];
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) ch[k].push(d[i + k]);
    const [r, gr, b] = ch.map((v) => v.sort((a, z) => a - z)[v.length >> 1]);
    const lum = (0.2126 * r + 0.7152 * gr + 0.0722 * b) / 255;
    const mix = (t, to) => [r, gr, b].map((v) => Math.round(v + (to - v) * t));
    const ink = lum > 0.55 ? mix(0.86, 0) : mix(0.88, 255);
    return { bar: `rgb(${r} ${gr} ${b})`, ink: `rgb(${ink.join(' ')})` };
  }, src);
}

function isPng(bytes) {
  return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
}
