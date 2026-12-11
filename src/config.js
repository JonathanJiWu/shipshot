import { existsSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { presets } from './layouts.js';
import { themes } from './themes.js';
import { UserError } from './util.js';

export const CONFIG_FILES = ['shipshot.config.js', 'shipshot.config.mjs'];
const FORMATS = ['webp', 'png', 'jpeg'];
const ID = /^[a-z0-9][a-z0-9._-]*$/i;

/** Identity, for editor hints: `export default defineConfig({ ... })`. */
export function defineConfig(config) {
  return config;
}

/** Find and load the config: the given file, or shipshot.config.js in `cwd`. */
export async function loadConfig({ cwd = process.cwd(), file } = {}) {
  const path = file ? resolve(cwd, file) : CONFIG_FILES.map((f) => join(cwd, f)).find((f) => existsSync(f));
  if (!path || !existsSync(path)) {
    throw new UserError(file ? `No config at ${file}.` : 'No shipshot.config.js here. Run "shipshot init" to make one.');
  }
  let mod;
  try {
    mod = await import(pathToFileURL(path).href);
  } catch (e) {
    throw new UserError(`Couldn't load ${path}:\n  ${e.message}`);
  }
  return normalize(mod.default ?? mod, dirname(path), path);
}

/** Check a raw config and fill in its defaults. Paths are resolved against `root`. */
export function normalize(raw, root, file = 'shipshot.config.js') {
  if (!raw || typeof raw !== 'object') throw new UserError(`${file} must export a config object.`);
  const errors = [];
  const at = (p) => (p == null ? undefined : isAbsolute(p) ? p : join(root, p));

  const size = readSize(raw.size, 'size', errors) ?? { width: 1600, height: 1000 };
  const format = raw.format ?? 'webp';
  if (!FORMATS.includes(format)) errors.push(`format must be one of ${FORMATS.join(', ')}`);
  const sourceFormat = raw.sourceFormat ?? 'webp';
  if (!['webp', 'png'].includes(sourceFormat)) errors.push('sourceFormat must be webp or png');
  const quality = raw.quality ?? 88;
  if (!(quality > 0 && quality <= 100)) errors.push('quality must be between 1 and 100');
  if (typeof raw.theme === 'string' && !themes[raw.theme]) errors.push(`theme must be one of ${Object.keys(themes).join(', ')}, or an object`);

  const config = {
    root,
    file,
    out: at(raw.out ?? 'shots'),
    sources: at(raw.sources ?? 'shots/sources'),
    size,
    pixelRatio: raw.pixelRatio ?? 1,
    format,
    quality,
    sourceFormat,
    theme: raw.theme ?? 'night',
    font: at(raw.font),
    content: raw.content ?? null,
    owner: raw.owner ?? null,
    ignore: [],
    projects: [],
  };
  for (const [i, repo] of [].concat(raw.ignore ?? []).entries()) {
    if (typeof repo === 'string' && /^[\w.*-]+\/[\w.*-]+$/.test(repo)) config.ignore.push(repo);
    else errors.push(`ignore[${i}]: give repositories as "owner/name" (a * matches anything)`);
  }

  if (!raw.projects || typeof raw.projects !== 'object' || !Object.keys(raw.projects).length) {
    errors.push('projects must name at least one project');
  }
  for (const [id, p] of Object.entries(raw.projects ?? {})) {
    const where = `projects["${id}"]`;
    if (!ID.test(id)) errors.push(`${where}: use letters, digits, ".", "_" and "-" in project ids`);
    if (!p || typeof p !== 'object') {
      errors.push(`${where} must be an object`);
      continue;
    }
    if (typeof p.theme === 'string' && !themes[p.theme]) errors.push(`${where}.theme must be one of ${Object.keys(themes).join(', ')}, or an object`);
    const shots = [];
    for (const [name, s] of Object.entries(p.shots ?? {})) {
      const shot = normalizeShot(name, s, p, `${where}.shots.${name}`, errors, at);
      if (shot) shots.push(shot);
    }
    // No shots and no layout: a project whose repository is checked, with no shot to take.
    const layout = p.layout ?? (shots.length === 1 ? 'browser' : shots.length ? undefined : null);
    if (layout === null) {
      // nothing to frame
    } else if (typeof layout === 'string') {
      const preset = presets[layout];
      if (!preset) errors.push(`${where}.layout: "${layout}" isn't a layout. Use one of ${Object.keys(presets).join(', ')}, or a function`);
      else if (shots.length < preset.shots[0] || shots.length > preset.shots[1]) {
        const want = preset.shots[0] === preset.shots[1] ? preset.shots[0] : `${preset.shots[0]} to ${preset.shots[1]}`;
        errors.push(`${where}: layout "${layout}" takes ${want} shot${preset.shots[1] > 1 ? 's' : ''}, and ${shots.length} ${shots.length === 1 ? 'is' : 'are'} listed`);
      }
    } else if (typeof layout !== 'function') {
      errors.push(`${where}.layout is needed when a project has several shots`);
    }
    config.projects.push({
      id,
      title: p.title ?? id,
      repo: p.repo ? normalizeRepo(p.repo, `${where}.repo`, errors) : null,
      url: p.url ?? null,
      layout,
      shots,
      size: p.size == null ? size : readSize(p.size, `${where}.size`, errors) ?? size,
      theme: p.theme ?? null,
      glow: p.glow,
      glowAt: p.glowAt,
      notes: p.notes ?? null,
      out: layout === null ? null : (at(p.out) ?? join(config.out, `${id}.${format === 'jpeg' ? 'jpg' : format}`)),
      content: p.content === false ? null : p.content ? at(p.content) : config.content ? at(config.content.replaceAll('{id}', id)) : null,
    });
  }
  if (errors.length) throw new UserError(`${file} has ${errors.length === 1 ? 'a problem' : 'problems'}:\n  - ${errors.join('\n  - ')}`);
  return config;
}

function normalizeShot(name, s, project, where, errors, at) {
  if (!ID.test(name)) errors.push(`${where}: use letters, digits, ".", "_" and "-" in shot names`);
  if (!s || typeof s !== 'object') {
    errors.push(`${where} must be an object`);
    return null;
  }
  const given = ['url', 'path', 'file', 'download'].filter((k) => s[k] != null);
  if (given.length !== 1) {
    errors.push(`${where} needs exactly one of url, path, file or download (it has ${given.length ? given.join(' and ') : 'none'})`);
    return null;
  }
  let url = null;
  if (s.url != null || s.path != null) {
    try {
      url = s.url != null ? new URL(s.url).href : new URL(String(s.path).replace(/^\//, ''), withSlash(project.url)).href;
    } catch {
      errors.push(s.path != null && !project.url ? `${where}.path needs the project's url` : `${where}: "${s.url ?? s.path}" isn't a valid URL`);
      return null;
    }
  }
  if (s.prepare != null && typeof s.prepare !== 'function') errors.push(`${where}.prepare must be a function`);
  if (s.frame != null && s.frame !== 'browser' && s.frame !== 'window') errors.push(`${where}.frame must be "browser" or "window"`);
  const viewport = Array.isArray(s.viewport) ? { width: s.viewport[0], height: s.viewport[1] } : s.viewport;
  return {
    ...s,
    name,
    kind: url ? 'capture' : s.file != null ? 'file' : 'download',
    url,
    file: at(s.file),
    viewport,
    hide: s.hide == null ? [] : [].concat(s.hide),
    icon: at(s.icon),
  };
}

/** A size given as [width, height] or { width, height }. */
function readSize(value, where, errors) {
  if (value == null) return null;
  const [width, height] = Array.isArray(value) ? value : [value.width, value.height];
  if (!(width >= 200 && height >= 200 && width <= 8000 && height <= 8000)) {
    errors.push(`${where} must be [width, height], each between 200 and 8000`);
    return null;
  }
  return { width, height };
}

function withSlash(url) {
  return url && !url.endsWith('/') ? `${url}/` : url;
}

function normalizeRepo(repo, where, errors) {
  const m = String(repo).match(/^(?:https?:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/);
  if (!m) {
    errors.push(`${where}: give it as "owner/name" or a github.com URL`);
    return null;
  }
  return `${m[1]}/${m[2]}`;
}
