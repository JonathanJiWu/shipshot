import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../src/cli.js';

/** A fresh temporary folder, removed after the test. */
export async function tempDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'shipshot-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

const ANSI = /\x1b\[[0-9;]*m/g;

/** Run the CLI in this process, with console output collected (and colour stripped). */
export async function run(argv) {
  const lines = [];
  const { log, error } = console;
  console.log = (...a) => lines.push(a.join(' '));
  console.error = (...a) => lines.push(a.join(' '));
  try {
    const code = await main(argv);
    return { code, out: lines.join('\n').replace(ANSI, '') };
  } finally {
    console.log = log;
    console.error = error;
  }
}

const STATUS = Symbol('status');

/** A route's answer with an HTTP status other than 200. */
export const reply = (status, body) => ({ [STATUS]: status, body });

/**
 * A stand-in for fetch that answers GitHub API paths from a table (or a function of the path).
 * Each answer is a JSON body, or reply(status, body). Requests are recorded in `calls`.
 */
export function fakeGitHub(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const path = url.replace('https://api.github.com', '');
    calls.push({ path, headers: { ...init.headers } });
    const route = typeof routes === 'function' ? routes(path, init) : routes[path];
    if (route === undefined) return response(404, { message: 'Not Found' });
    return route?.[STATUS] ? response(route[STATUS], route.body) : response(200, route);
  };
  return { fetch, calls };
}

function response(status, body) {
  return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}
