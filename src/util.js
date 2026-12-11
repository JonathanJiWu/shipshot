import { readFile } from 'node:fs/promises';
import { extname, relative } from 'node:path';

/** Escape text for HTML content and attribute values. */
export function esc(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

/** The media type for a file name, by extension. */
export function mediaType(file) {
  return TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
}

/** A file as a data: URL, so a composition needs no file access at all. */
export async function dataUrl(file) {
  const bytes = await readFile(file);
  return `data:${mediaType(file)};base64,${bytes.toString('base64')}`;
}

/** Hosts whose first path segment names the project (user and project pages). */
const PATH_HOSTS = /\.(github|gitlab)\.io$/i;

/**
 * The text of a browser window's address bar for a URL, as HTML with the product's name in
 * bold: `user.github.io/<b>app</b>`, or `<b>app.dev</b>/pricing` on a domain of its own.
 * Local, file and other non-web addresses give null, so they never appear in a shot.
 */
export function addressFor(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (isLocalHost(u.hostname)) return null;
  const host = u.hostname.replace(/^www\./i, '');
  const segs = u.pathname
    .split('/')
    .filter(Boolean)
    .filter((s) => !/^index\.html?$/i.test(s))
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    });
  const shown = segs.length > 3 ? [segs[0], segs[1], '…', segs[segs.length - 1]] : segs;
  if (PATH_HOSTS.test(host) && shown.length) {
    return `${esc(host)}/<b>${esc(shown[0])}</b>${shown.slice(1).map((s) => `/${esc(s)}`).join('')}`;
  }
  return `<b>${esc(host)}</b>${shown.map((s) => `/${esc(s)}`).join('')}`;
}

/** True for addresses that only exist on this machine or a private network. */
export function isLocalHost(hostname) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h === '0.0.0.0' ||
    h === '::1' ||
    /^127\./.test(h) ||
    /^10\./.test(h) ||
    /^192\.168\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h)
  );
}

/** A path relative to the working directory, for messages. */
export function rel(path) {
  const r = relative(process.cwd(), path);
  return r && !r.startsWith('..') ? r : path;
}

/** Bytes, for messages. */
export function kb(bytes) {
  return bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const tty = (process.stdout.isTTY || !!process.env.FORCE_COLOR) && !process.env.NO_COLOR;
const paint = (code) => (s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : String(s));
export const color = {
  dim: paint('2'),
  bold: paint('1'),
  green: paint('32'),
  yellow: paint('33'),
  red: paint('31'),
  cyan: paint('36'),
};

/** An error whose message is meant for the person running the command, without a stack. */
export class UserError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UserError';
  }
}
