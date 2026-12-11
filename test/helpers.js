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

/**
 * A stand-in for git (see gitRunner) that knows some repositories: { 'owner/name': { branch,
 * commits } }, commits newest first, each { sha, date, message }. Others it can't read.
 * Commands are recorded in `calls`.
 */
export function fakeGit(repos) {
  const calls = [];
  const clones = new Map();
  const nope = () => Object.assign(new Error('Command failed: git'), { stderr: "fatal: could not read Username for 'https://github.com': terminal prompts disabled\n" });
  const git = async (args) => {
    calls.push(args);
    const url = args.find((a) => a.startsWith('https://github.com/'));
    const repo = url && repos[url.slice('https://github.com/'.length)];
    if (args[0] === 'ls-remote') {
      if (!repo) throw nope();
      return `ref: refs/heads/${repo.branch}\tHEAD\n${repo.commits[0].sha}\tHEAD\n`;
    }
    if (args[0] === 'clone') {
      if (!repo || repo.noClone) throw nope();
      const depth = args.includes('--depth') ? Number(args[args.indexOf('--depth') + 1]) : Infinity;
      clones.set(args.at(-1), repo.commits.slice(0, depth));
      return '';
    }
    if (args[0] === '-C' && args[2] === 'log') {
      const commits = clones.get(args[1]);
      const range = args.at(-1);
      const upTo = range.includes('..') ? commits.findIndex((c) => c.sha === range.split('..')[0]) : commits.length;
      return commits
        .slice(0, upTo)
        .map((c) => `${c.sha}\x1f${c.date}\x1f${c.message}\n`)
        .join('');
    }
    throw new Error(`fakeGit doesn't know git ${args.join(' ')}`);
  };
  return { git, calls };
}
