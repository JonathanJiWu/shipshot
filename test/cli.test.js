import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { commandOf, proxyHint, wantsProxy } from '../src/cli.js';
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

/** An environment variable for one test. */
function setEnv(t, name, value) {
  const before = process.env[name];
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
  t.after(() => {
    if (before === undefined) delete process.env[name];
    else process.env[name] = before;
  });
}

/** A GitHub token in the environment for one test, so the CLI doesn't ask the gh CLI for one. */
function token(t) {
  setEnv(t, 'GITHUB_TOKEN', 'test-token');
  // And a git that isn't there, so no test reaches the real GitHub through git.
  setEnv(t, 'SHIPSHOT_GIT', '/nonexistent/git');
  // And no proxy, whatever the machine running the tests has.
  for (const name of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy']) setEnv(t, name, undefined);
}

const searchPath = (q) => `/search/repositories?q=${encodeURIComponent(q)}&sort=updated&per_page=100&page=1`;
const REPOS = [
  { full_name: 'me/app', fork: false, archived: false, pushed_at: '2026-12-09T00:00:00Z' },
  { full_name: 'me/next', fork: false, archived: false, description: 'The next one', pushed_at: '2026-12-10T00:00:00Z', language: 'Rust' },
  { full_name: 'me/older', fork: false, archived: false, description: 'From before', pushed_at: '2026-10-02T00:00:00Z' },
];

/** GitHub for the test config: me/app at commit B. */
function github(t) {
  const gh = fakeGitHub({
    '/repos/me/app': { default_branch: 'main', homepage: '', archived: false },
    '/repos/me/app/commits/main': { sha: B },
    '/repos/me/app/commits?sha=main&per_page=100': [{ sha: B, commit: { message: 'Ship it', author: { date: '2026-12-01T00:00:00Z' } } }],
    '/repos/me/lib': { default_branch: 'main', homepage: null, archived: false },
    '/repos/me/lib/commits/main': { sha: B },
    [searchPath('user:me is:public fork:false archived:false')]: { total_count: 3, items: REPOS },
    [searchPath('user:me is:public fork:false archived:false pushed:>=2026-11-15')]: { total_count: 2, items: REPOS.slice(0, 2) },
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
  assert.match(out, /me\/older/, 'never checked: every repo');
  assert.doesNotMatch(out, /me\/app/);
});

test('new suggests repos pushed since the oldest check, or --since, or --all', async (t) => {
  const { dir, file } = await site(t);
  const gh = github(t);
  await mkdir(join(dir, '.shipshot'));
  await writeFile(join(dir, '.shipshot', 'state.json'), JSON.stringify({ projects: { app: { checked: '2026-12-01' }, lib: { checked: '2026-11-15' } } }));

  const since = await run(['new', '-c', file]);
  assert.equal(since.code, 0);
  assert.match(since.out, /Repos pushed since 2026-11-15, the oldest check/);
  assert.match(since.out, /me\/next/);
  assert.doesNotMatch(since.out, /me\/older/);
  assert.match(gh.calls.at(-1).path, /pushed%3A%3E%3D2026-11-15/);

  const all = await run(['new', '--all', '--json', '-c', file]);
  assert.deepEqual(
    JSON.parse(all.out).map((r) => r.repo),
    ['me/next', 'me/older'],
  );

  const given = await run(['new', '--since', '2026-11-15', '-c', file]);
  assert.match(given.out, /Repos pushed since 2026-11-15:/);

  const bad = await run(['new', '--since', 'last week', '-c', file]);
  assert.equal(bad.code, 1);
  assert.match(bad.out, /--since takes a date, YYYY-MM-DD, not "last week"/);
  assert.equal((await run(['new', '--since', '2026-11-15', '--all', '-c', file])).code, 1);
});

/** A git that knows me/app (head D, then C, then B) and nothing else: a script for SHIPSHOT_GIT. */
async function fakeGitBin(t) {
  const dir = await tempDir(t);
  const bin = join(dir, 'git');
  await writeFile(
    bin,
    `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
const commits = [['${'d'.repeat(40)}', '2026-12-10T00:00:00Z', 'Four'], ['${'c'.repeat(40)}', '2026-12-05T00:00:00Z', 'Three'], ['${B}', '2026-12-01T00:00:00Z', 'Two']];
if (!args.some((a) => a === 'https://github.com/me/app') && args[0] !== '-C') { console.error('fatal: repository not found'); process.exit(128); }
if (args[0] === 'ls-remote') console.log('ref: refs/heads/main\\tHEAD\\n' + commits[0][0] + '\\tHEAD');
else if (args[0] === 'clone') fs.mkdirSync(args.at(-1), { recursive: true });
else if (args[2] === 'log') {
  const stop = args.at(-1).includes('..') ? commits.findIndex((c) => c[0] === args.at(-1).split('..')[0]) : commits.length;
  for (const c of commits.slice(0, stop)) console.log(c.join('\\x1f'));
}
`,
  );
  await chmod(bin, 0o755);
  setEnv(t, 'SHIPSHOT_GIT', bin);
}

test('check and mark read a repo with git when the API refuses it', async (t) => {
  const { dir, file } = await site(t);
  github(t);
  await fakeGitBin(t);
  const { fetch } = globalThis;
  globalThis.fetch = async (url, init) =>
    url.includes('/repos/me/app') ? new Response(JSON.stringify({ message: 'GitHub access to this repository is not enabled for this session' }), { status: 403 }) : fetch(url, init);
  await mkdir(join(dir, '.shipshot'));
  await writeFile(join(dir, '.shipshot', 'state.json'), JSON.stringify({ projects: { app: { checked: '2026-11-20', commit: B, release: 'v1.0', homepage: null } } }));

  const check = await run(['check', 'app', '-c', file]);
  assert.equal(check.code, 0, check.out);
  assert.match(check.out, /app\s+2026-11-20\s+2 new commits · read with git/);
  assert.match(check.out, /ddddddd Four/);
  assert.match(check.out, /GitHub's API refused app \(GitHub answered 403 for \/repos\/me\/app: GitHub access to this repository is not enabled for this session\), so it was read with git/);

  const json = JSON.parse((await run(['check', 'app', '--json', '-c', file])).out);
  assert.equal(json[0].via, 'git');
  assert.equal(json[0].commits, 2);

  const mark = await run(['mark', 'app', '-c', file]);
  assert.equal(mark.code, 0, mark.out);
  assert.match(mark.out, /✓ app checked \d{4}-\d\d-\d\d at ddddddd \(read with git: release and site kept as recorded\)/);
  const state = JSON.parse(await readFile(join(dir, '.shipshot', 'state.json'), 'utf8'));
  assert.deepEqual(Object.keys(state.projects.app), ['checked', 'commit', 'release', 'homepage']);
  assert.equal(state.projects.app.commit, 'd'.repeat(40));
  assert.equal(state.projects.app.release, 'v1.0');
});

test('with HTTPS_PROXY set, fetch is pointed at it: by relaunching, or with a hint', () => {
  const proxy = { HTTPS_PROXY: 'http://proxy:8080' };
  assert.equal(wantsProxy(proxy, '24.1.0'), true);
  assert.equal(wantsProxy(proxy, '22.21.0'), true);
  assert.equal(wantsProxy(proxy, '22.20.0'), false);
  assert.equal(wantsProxy(proxy, '20.19.0'), false);
  assert.equal(wantsProxy({ https_proxy: 'http://proxy:8080' }, '24.0.0'), true);
  assert.equal(wantsProxy({ ...proxy, NODE_USE_ENV_PROXY: '1' }, '24.0.0'), false, 'already on');
  assert.equal(wantsProxy({ ...proxy, NODE_USE_ENV_PROXY: '0' }, '24.0.0'), false, 'turned off');
  assert.equal(wantsProxy({}, '24.0.0'), false);
  assert.match(proxyHint(proxy), /NODE_USE_ENV_PROXY=1/);
  assert.equal(proxyHint({ ...proxy, NODE_USE_ENV_PROXY: '1' }), '');
  assert.equal(proxyHint({}), '');
  assert.equal(commandOf(['-c', 'site.config.js', 'check', 'app']), 'check');
  assert.equal(commandOf(['--json', 'new']), 'new');
  assert.equal(commandOf(['--nope']), null);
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
