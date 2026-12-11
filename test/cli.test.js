import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { init } from '../src/init.js';
import { fakeGitHub, run, tempDir } from './helpers.js';

const bin = new URL('../bin/shipshot.js', import.meta.url).pathname;
const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const exec = promisify(execFile);

const B = 'b'.repeat(40);
const CONFIG = `export default {
  owner: 'me',
  content: 'content/{id}.md',
  projects: {
    app: { title: 'App', repo: 'me/app', url: 'https://me.github.io/app/', layout: 'browser-phone', shots: { home: { path: '/' }, phone: { path: '/', mobile: true } } },
    game: { shots: { play: { file: 'play.png', title: 'Game' } } },
    lib: { title: 'A library', repo: 'me/lib' },
  },
};`;

async function site(t) {
  const dir = await tempDir(t);
  const file = join(dir, 'shipshot.config.js');
  await writeFile(file, CONFIG);
  return { dir, file };
}

/** A GitHub token in the environment for one test, so the CLI doesn't ask the gh CLI for one. */
function token(t) {
  const before = process.env.GITHUB_TOKEN;
  process.env.GITHUB_TOKEN = 'test-token';
  t.after(() => {
    if (before === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = before;
  });
}

/** GitHub for the test config: me/app at commit B. */
function github(t) {
  const gh = fakeGitHub({
    '/repos/me/app': { default_branch: 'main', homepage: '', archived: false },
    '/repos/me/app/commits/main': { sha: B },
    '/repos/me/app/commits?sha=main&per_page=100': [{ sha: B, commit: { message: 'Ship it', author: { date: '2026-12-01T00:00:00Z' } } }],
    '/repos/me/lib': { default_branch: 'main', homepage: null, archived: false },
    '/repos/me/lib/commits/main': { sha: B },
    '/users/me/repos?per_page=100&sort=pushed&type=owner': [
      { full_name: 'me/app', fork: false, archived: false },
      { full_name: 'me/next', fork: false, archived: false, description: 'The next one', pushed_at: '2026-12-10T00:00:00Z', language: 'Rust' },
    ],
  });
  const { fetch } = globalThis;
  globalThis.fetch = gh.fetch;
  t.after(() => (globalThis.fetch = fetch));
  token(t);
  return gh;
}

test('--version and --help', async () => {
  assert.equal((await exec('node', [bin, '--version'])).stdout.trim(), pkg.version);
  const help = await exec('node', [bin, '--help']);
  assert.match(help.stdout, /Usage/);
  assert.match(help.stdout, /check \[projects…\]/);
});

test('an unknown command or option fails with a reason', async () => {
  const unknown = await run(['deploy']);
  assert.equal(unknown.code, 1);
  assert.match(unknown.out, /Unknown command "deploy"/);
  const option = await run(['shots', '--fast']);
  assert.equal(option.code, 2);
  assert.match(option.out, /Unknown option '--fast'/);
});

test('list shows the projects', async (t) => {
  const { file } = await site(t);
  const { code, out } = await run(['list', '--json', '-c', file]);
  assert.equal(code, 0);
  const rows = JSON.parse(out);
  assert.deepEqual(
    rows.map((r) => [r.id, r.layout, r.shots.length]),
    [
      ['app', 'browser-phone', 2],
      ['game', 'browser', 1],
      ['lib', null, 0],
    ],
  );
  assert.equal(rows[0].shots[1].from, 'https://me.github.io/app/');
  const text = await run(['list', '-c', file]);
  assert.match(text.out, /app · browser-phone/);
  assert.match(text.out, /lib · no shot · me\/lib/);
});

test('a project without shots has no shot to take', async (t) => {
  const { file } = await site(t);
  const { code, out } = await run(['compose', 'lib', '-c', file]);
  assert.equal(code, 1);
  assert.match(out, /No shot to take for lib: it has no shots in the config\./);
});

test('naming a project that is not in the config lists the ones that are', async (t) => {
  const { file } = await site(t);
  const { code, out } = await run(['compose', 'ap', '-c', file]);
  assert.equal(code, 1);
  assert.match(out, /No project "ap" in .*It has: app, game, lib/);
});

test('check, mark, check: the record of checks', async (t) => {
  const { dir, file } = await site(t);
  const gh = github(t);

  const first = await run(['check', '-c', file]);
  assert.equal(first.code, 0);
  assert.match(first.out, /app\s+never\s+not checked yet/);
  assert.match(first.out, /bbbbbbb Ship it/);
  assert.match(first.out, /game\s+never\s+no repository to check/);
  assert.match(first.out, /lib\s+never\s+not checked yet/);
  assert.match(first.out, /2 to look at\./);
  assert.ok(gh.calls.every((c) => c.headers.authorization === 'Bearer test-token'));

  const none = await run(['mark', '-c', file]);
  assert.equal(none.code, 1);
  assert.match(none.out, /Name the projects you checked \(or use --all\)/);

  const mark = await run(['mark', 'app', 'lib', '-c', file]);
  assert.equal(mark.code, 0);
  assert.match(mark.out, /✓ app checked \d{4}-\d\d-\d\d at bbbbbbb/);
  assert.match(mark.out, /✓ lib checked/);
  const state = JSON.parse(await readFile(join(dir, '.shipshot', 'state.json'), 'utf8'));
  assert.equal(state.projects.app.commit, B);
  assert.equal(state.projects.app.homepage, null);

  const json = await run(['check', 'app', '--json', '-c', file]);
  const [report] = JSON.parse(json.out);
  assert.equal(report.status, 'current');
  assert.equal(report.content, join(dir, 'content/app.md'));
  assert.equal(report.now, undefined);

  const again = await run(['check', '-c', file]);
  assert.match(again.out, /app\s+\d{4}-\d\d-\d\d\s+up to date/);
  assert.match(again.out, /Nothing new\./);
});

test('check reports projects GitHub could not answer for, and fails', async (t) => {
  const { file } = await site(t);
  const { fetch } = globalThis;
  globalThis.fetch = async () => new Response('{"message":"Server Error"}', { status: 502 });
  t.after(() => (globalThis.fetch = fetch));
  token(t);
  const { code, out } = await run(['check', '-c', file]);
  assert.equal(code, 1);
  assert.match(out, /GitHub answered 502 for \/repos\/me\/app: Server Error/);
  assert.match(out, /2 couldn't be checked\./);
  assert.doesNotMatch(out, /Nothing new/);
});

test('new lists repos the config misses', async (t) => {
  const { file } = await site(t);
  github(t);
  const { code, out } = await run(['new', '-c', file]);
  assert.equal(code, 0);
  assert.match(out, /me\/next · pushed 2026-12-10 · Rust/);
  assert.match(out, /The next one/);
  assert.doesNotMatch(out, /me\/app/);
});

test('init starts a config and installs the skill, and keeps what is there', async (t) => {
  const dir = await tempDir(t);
  const log = console.log;
  const lines = [];
  console.log = (...a) => lines.push(a.join(' '));
  t.after(() => (console.log = log));

  await init({ cwd: dir });
  const skill = join(dir, '.claude', 'skills', 'refresh-projects', 'SKILL.md');
  assert.ok(existsSync(join(dir, 'shipshot.config.js')));
  assert.match(await readFile(skill, 'utf8'), /^---\nname: refresh-projects\n/);

  await writeFile(skill, 'my own version');
  await init({ cwd: dir });
  assert.equal(await readFile(skill, 'utf8'), 'my own version');
  assert.ok(lines.some((l) => l.includes("yours differs from this version's")));

  await init({ cwd: dir, force: true });
  assert.match(await readFile(skill, 'utf8'), /name: refresh-projects/);
});

test('the starter config is valid', async (t) => {
  const dir = await tempDir(t);
  const log = console.log;
  console.log = () => {};
  t.after(() => (console.log = log));
  await init({ cwd: dir });
  const { code, out } = await run(['list', '--json', '-c', join(dir, 'shipshot.config.js')]);
  assert.equal(code, 0, out);
  assert.deepEqual(
    JSON.parse(out).map((p) => p.id),
    ['my-app', 'my-game', 'my-library'],
  );
});
