import { mkdir, readdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { encode } from './browser.js';
import { UserError } from './util.js';

/** Applied to every capture: no blinking caret, no focus ring, no scrollbars. */
const CLEAN = `
*, *::before, *::after { caret-color: transparent !important; }
:focus, :focus-visible { outline: none !important; }
html { scrollbar-width: none !important; }
::-webkit-scrollbar { display: none !important; }
`;

/**
 * Seed localStorage and sessionStorage before the page's own scripts run, once per tab, so
 * a page that saves its state isn't reset on every navigation.
 */
function seed({ local = {}, session = {} }) {
  try {
    if (sessionStorage.getItem('__shipshot_seeded')) return;
    for (const [k, v] of Object.entries(local)) localStorage.setItem(k, v);
    for (const [k, v] of Object.entries(session)) sessionStorage.setItem(k, v);
    sessionStorage.setItem('__shipshot_seeded', '1');
  } catch {
    // storage blocked: nothing to seed
  }
}

const asStrings = (o = {}) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));

/** The browser context options for a shot: a named device, or a viewport and scale. */
export function contextOptions(shot, devices = {}) {
  let device = {};
  if (shot.device) {
    device = devices[shot.device];
    if (!device) throw new UserError(`Unknown device "${shot.device}". Playwright's names work, e.g. "iPhone 15" or "Pixel 7".`);
  }
  const mobile = shot.mobile ?? device.isMobile ?? false;
  return {
    ...device,
    // A phone's whole screen, not the part a mobile browser's toolbars leave: the frame has no toolbars.
    viewport: shot.viewport ?? device.screen ?? device.viewport ?? (mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 }),
    deviceScaleFactor: shot.scale ?? device.deviceScaleFactor ?? (mobile ? 3 : 2),
    isMobile: mobile,
    hasTouch: shot.mobile ?? device.hasTouch ?? mobile,
    colorScheme: shot.colorScheme ?? 'no-preference',
    reducedMotion: shot.reducedMotion ?? 'no-preference',
    locale: shot.locale ?? 'en-US',
  };
}

/** Take one shot of a live page. Returns PNG bytes. */
export async function captureShot(browser, devices, shot) {
  const context = await browser.newContext(contextOptions(shot, devices));
  try {
    if (shot.storage) await context.addInitScript(seed, { local: asStrings(shot.storage.local), session: asStrings(shot.storage.session) });
    const page = await context.newPage();
    const res = await page.goto(shot.url, { waitUntil: shot.waitUntil ?? 'networkidle', timeout: shot.timeout ?? 60_000 });
    if (res && res.status() >= 400) throw new UserError(`${shot.url} answered ${res.status()}`);
    const hide = shot.hide.length ? `${shot.hide.join(', ')} { visibility: hidden !important; }` : '';
    await page.addStyleTag({ content: CLEAN + hide + (shot.css ?? '') });
    if (shot.prepare) await shot.prepare(page, { context, url: shot.url });
    if (shot.waitFor) await page.waitForSelector(shot.waitFor, { state: 'visible', timeout: shot.timeout ?? 60_000 });
    if (shot.wait) await page.waitForTimeout(shot.wait);
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    return await page.screenshot({ type: 'png', fullPage: !!shot.fullPage, clip: shot.clip });
  } finally {
    await context.close();
  }
}

/** Fetch a published image (a README screenshot, a release asset). Returns its bytes. */
export async function downloadShot(shot, fetchImpl = globalThis.fetch) {
  const res = await fetchImpl(shot.download, { headers: { 'user-agent': 'shipshot' } });
  if (!res.ok) throw new UserError(`${shot.download} answered ${res.status}`);
  const type = res.headers.get('content-type') ?? '';
  if (!/^image\//.test(type)) throw new UserError(`${shot.download} isn't an image (${type || 'no content type'})`);
  return Buffer.from(await res.arrayBuffer());
}

/** Save a source image as <sources>/<project>/<shot>.<format>, replacing older captures. */
export async function saveSource(config, project, shot, png, page) {
  const dir = join(config.sources, project.id);
  await mkdir(dir, { recursive: true });
  for (const f of await readdir(dir)) if (f.replace(/\.\w+$/, '') === shot.name) await unlink(join(dir, f));
  const bytes = await encode(page, png, config.sourceFormat, config.sourceFormat === 'webp' ? 92 : 100);
  const file = join(dir, `${shot.name}.${config.sourceFormat}`);
  await writeFile(file, bytes);
  return { file, bytes: bytes.length };
}
