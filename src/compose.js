import { existsSync } from 'node:fs';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { encode, measure, topColor } from './browser.js';
import { css } from './frames.js';
import { layoutBody } from './layouts.js';
import { resolveTheme } from './themes.js';
import { UserError, addressFor, dataUrl } from './util.js';

const IMAGE = /\.(png|webp|jpe?g|avif|gif)$/i;

/** The bundled font (Inter), so a shot looks the same on every machine. */
function defaultFont() {
  const require = createRequire(import.meta.url);
  return require.resolve('@fontsource-variable/inter/files/inter-latin-wght-normal.woff2');
}

/** Where a shot's source image is: its own file, or the newest capture in the sources folder. */
export async function sourceFile(config, project, shot) {
  if (shot.kind === 'file') return existsSync(shot.file) ? shot.file : null;
  const dir = join(config.sources, project.id);
  if (!existsSync(dir)) return null;
  const match = (await readdir(dir)).filter((f) => IMAGE.test(f) && f.replace(IMAGE, '') === shot.name);
  return match.length ? join(dir, match.sort()[0]) : null;
}

/** The page's HTML for a project: backdrop, frames and sources, all inline. */
export async function compositionHtml(config, project, page) {
  const shots = [];
  for (const shot of project.shots) {
    const file = await sourceFile(config, project, shot);
    if (!file) {
      const how = shot.kind === 'file' ? `add the file ${shot.file}` : `run "shipshot capture ${project.id}" first`;
      throw new UserError(`${project.id}: no image for the "${shot.name}" shot yet. ${how[0].toUpperCase()}${how.slice(1)}.`);
    }
    const src = await dataUrl(file);
    const size = await measure(page, src);
    const status = shot.bar && shot.ink ? {} : await topColor(page, src);
    shots.push({
      ...shot,
      src,
      ...size,
      file,
      address: shot.address === false ? null : typeof shot.address === 'string' ? shot.address : addressFor(shot.url ?? project.url ?? ''),
      icon: shot.icon ? await dataUrl(shot.icon) : null,
      bar: shot.bar ?? status.bar,
      ink: shot.ink ?? status.ink,
    });
  }
  const theme = resolveTheme(project.theme ?? config.theme, project);
  const font = await dataUrl(config.font ?? defaultFont());
  const body = await layoutBody(project.layout, shots, project.size);
  return `<!doctype html><html><head><meta charset="utf-8"><style>${css({ ...project.size, theme, font })}</style></head><body>${body}</body></html>`;
}

/** Render a project's shot and write it to its output file. Returns the file and its size. */
export async function composeProject(config, project, page, { html: keepHtml = false } = {}) {
  const html = await compositionHtml(config, project, page);
  await page.setViewportSize(project.size);
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
  });
  const png = await page.screenshot({ type: 'png' });
  const bytes = await encode(page, png, config.format, config.quality);
  await mkdir(dirname(project.out), { recursive: true });
  await writeFile(project.out, bytes);
  if (keepHtml) await writeFile(project.out.replace(/\.\w+$/, '.html'), html);
  return { file: project.out, bytes: bytes.length };
}
