import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkProject, client, findToken, markProject, newRepos, readState, writeState } from '../src/github.js';
import { fakeGitHub, reply, tempDir } from './helpers.js';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const project = { id: 'app', title: 'App', repo: 'me/app', content: '/site/app.md' };
const repo = { default_branch: 'main', pushed_at: '2026-12-01T00:00:00Z', homepage: 'https://me.github.io/app/', description: 'An app', archived: false };
const commit = (sha, message, date = '2026-12-01T00:00:00Z') => ({ sha, commit: { message, author: { date } } });

/** GitHub as it stands: head at B, release v1.1, plus whatever a test adds. */
const github = (extra = {}) =>
  fakeGitHub({
    '/repos/me/app': repo,
    '/repos/me/app/commits/main': { sha: B },
    '/repos/me/app/releases/latest': { tag_name: 'v1.1', published_at: '2026-12-01T00:00:00Z', html_url: 'https://github.com/me/app/releases/v1.1' },
    ...extra,
  });

test('a project never checked is "unchecked", with its latest commits', async () => {
  const { fetch } = github({ '/repos/me/app/commits?sha=main&per_page=100': [commit(B, 'Add search\n\nlong body'), commit(A, 'First')] });
  const r = await checkProject(client({ fetch }), project);
  assert.equal(r.status, 'unchecked');
  assert.equal(r.commits, null);
  assert.deepEqual(
    r.recent.map((c) => [c.sha, c.message]),
    [
      ['bbbbbbb', 'Add search'],
      ['aaaaaaa', 'First'],
    ],
  );
  assert.equal(r.release.tag, 'v1.1');
  assert.equal(r.newRelease, null);
});

test('nothing since the recorded commit, release and site is "current"', async () => {
  const { fetch } = github();
  const r = await checkProject(client({ fetch }), project, { checked: '2026-12-01', commit: B, release: 'v1.1', homepage: 'https://me.github.io/app/' });
  assert.equal(r.status, 'current');
  assert.equal(r.commits, 0);
});

test('new commits are counted exactly from the recorded commit', async () => {
  const { fetch, calls } = github({
    [`/repos/me/app/compare/${A}...${B}`]: { status: 'ahead', ahead_by: 3, commits: [commit('c1'.padEnd(40, '1'), 'one'), commit('c2'.padEnd(40, '2'), 'two'), commit(B, 'three')] },
  });
  const r = await checkProject(client({ fetch }), project, { checked: '2026-11-01', commit: A, release: 'v1.1', homepage: repo.homepage });
  assert.equal(r.status, 'changed');
  assert.equal(r.commits, 3);
  assert.deepEqual(
    r.recent.map((c) => c.message),
    ['three', 'two', 'one'],
  );
  assert.ok(calls.some((c) => c.path.startsWith('/repos/me/app/compare/')));
});

test('a rewritten history falls back to commits since the check date', async () => {
  const { fetch } = github({
    [`/repos/me/app/compare/${A}...${B}`]: { status: 'diverged', ahead_by: 1, behind_by: 4, commits: [] },
    '/repos/me/app/commits?sha=main&per_page=100&since=2026-11-01T00:00:00Z': [commit(B, 'Rebuilt')],
  });
  const r = await checkProject(client({ fetch }), project, { checked: '2026-11-01', commit: A });
  assert.equal(r.status, 'changed');
  assert.equal(r.commits, 1);
});

test('a new release, a new site and archiving are changes; unrecorded facts are not', async () => {
  const { fetch } = github();
  const gh = client({ fetch });
  const release = await checkProject(gh, project, { checked: '2026-12-01', commit: B, release: 'v1.0', homepage: repo.homepage });
  assert.equal(release.status, 'changed');
  assert.equal(release.newRelease.tag, 'v1.1');
  const site = await checkProject(gh, project, { checked: '2026-12-01', commit: B, release: 'v1.1', homepage: null });
  assert.equal(site.status, 'changed');
  assert.deepEqual(site.homepage, { from: null, to: repo.homepage });
  const unrecorded = await checkProject(gh, project, { checked: '2026-12-01', commit: B });
  assert.equal(unrecorded.status, 'current');

  const archived = fakeGitHub({ '/repos/me/app': { ...repo, archived: true }, '/repos/me/app/commits/main': { sha: B } });
  const r = await checkProject(client({ fetch: archived.fetch }), project, { checked: '2026-12-01', commit: B, release: null, homepage: repo.homepage });
  assert.equal(r.status, 'changed');
  assert.equal(r.archived, true);
});

test('a project without a repo, and one GitHub fails on, are reported, not thrown', async () => {
  const { fetch } = fakeGitHub({ '/repos/me/app': reply(500, { message: 'Server Error' }) });
  const gh = client({ fetch });
  assert.equal((await checkProject(gh, { id: 'x', repo: null })).status, 'no-repo');
  const r = await checkProject(gh, project);
  assert.equal(r.status, 'error');
  assert.equal(r.error, 'GitHub answered 500 for /repos/me/app: Server Error');
  const gone = await checkProject(client({ fetch: fakeGitHub({}).fetch }), project);
  assert.match(gone.error, /me\/app isn't on GitHub, or isn't public/);
});

test('the client sends the token, and drops one GitHub refuses', async () => {
  const { fetch, calls } = fakeGitHub((path, init) => (init.headers.authorization ? reply(401, { message: 'Bad credentials' }) : { ok: path }));
  const gh = client({ token: 'secret', fetch });
  assert.deepEqual(await gh.get('/x'), { ok: '/x' });
  assert.deepEqual(await gh.get('/y'), { ok: '/y' });
  assert.deepEqual(
    calls.map((c) => [c.path, !!c.headers.authorization]),
    [
      ['/x', true],
      ['/x', false],
      ['/y', false],
    ],
  );
});

test('the client explains a rate limit', async () => {
  const limited = async () => new Response(JSON.stringify({ message: 'API rate limit exceeded for 1.2.3.4. (long text)' }), { status: 403, headers: { 'x-ratelimit-remaining': '0' } });
  await assert.rejects(client({ fetch: limited }).get('/x'), /403 for \/x \(rate limited: set GITHUB_TOKEN, or sign in with gh\)/);
  await assert.rejects(client({ token: 't', fetch: limited }).get('/x'), /\(rate limited; try again later\)/);
  const proxy = async () => new Response('<html>blocked</html>', { status: 403 });
  await assert.rejects(client({ fetch: proxy }).get('/x'), /^Error: GitHub answered 403 for \/x$/);
});

test('markProject records the commit, release and site', async () => {
  const { fetch } = github();
  assert.deepEqual(await markProject(client({ fetch }), project, '2026-12-11'), { checked: '2026-12-11', commit: B, release: 'v1.1', homepage: repo.homepage });
  assert.deepEqual(await markProject(client({ fetch }), { id: 'x', repo: null }, '2026-12-11'), { checked: '2026-12-11' });
});

test('newRepos lists public repos the config misses', async () => {
  const list = [
    { full_name: 'me/App', fork: false, archived: false },
    { full_name: 'me/new-thing', fork: false, archived: false, description: 'New', homepage: '', pushed_at: '2026-12-10T00:00:00Z', language: 'Go', stargazers_count: 2 },
    { full_name: 'me/forked', fork: true, archived: false },
    { full_name: 'me/old', fork: false, archived: true },
  ];
  const { fetch } = fakeGitHub({ '/users/me/repos?per_page=100&sort=pushed&type=owner': list });
  const repos = await newRepos(client({ fetch }), 'me', [project]);
  assert.deepEqual(repos, [{ repo: 'me/new-thing', description: 'New', homepage: null, pushed: '2026-12-10T00:00:00Z', language: 'Go', stars: 2, topics: [] }]);
  assert.deepEqual(await newRepos(client({ fetch }), 'me', [project], ['me/NEW-*']), []);
  assert.equal((await newRepos(client({ fetch }), 'me', [project], ['me/new.thing'])).length, 1, 'a dot is a dot');
});

test('state round-trips, sorted by project', async (t) => {
  const root = await tempDir(t);
  const config = { root };
  assert.deepEqual(await readState(config), { projects: {} });
  await writeState(config, { projects: { zeta: { checked: '2026-12-01' }, alpha: { checked: '2026-12-02', commit: A } } });
  const text = await readFile(join(root, '.shipshot', 'state.json'), 'utf8');
  assert.ok(text.indexOf('alpha') < text.indexOf('zeta'));
  assert.ok(text.endsWith('}\n'));
  assert.deepEqual((await readState(config)).projects.zeta, { checked: '2026-12-01' });
});

test('findToken prefers GITHUB_TOKEN, then GH_TOKEN', async () => {
  assert.equal(await findToken({ GITHUB_TOKEN: 'one', GH_TOKEN: 'two' }), 'one');
  assert.equal(await findToken({ GH_TOKEN: 'two' }), 'two');
});
