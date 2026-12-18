import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkProject, client, findToken, gitEnv, gitRunner, gitSnapshot, markProject, newRepos, oldestCheck, readState, writeState } from '../src/github.js';
import { fakeGit, fakeGitHub, reply, tempDir } from './helpers.js';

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
  const gh = client({ fetch, git: null });
  assert.equal((await checkProject(gh, { id: 'x', repo: null })).status, 'no-repo');
  const r = await checkProject(gh, project);
  assert.equal(r.status, 'error');
  assert.equal(r.error, 'GitHub answered 500 for /repos/me/app: Server Error');
  const gone = await checkProject(client({ fetch: fakeGitHub({}).fetch, git: null }), project);
  assert.match(gone.error, /me\/app isn't on GitHub, or isn't public/);
  // With git, and git can't read it either: both are said.
  const both = await checkProject(client({ fetch, git: fakeGit({}).git }), project);
  assert.equal(both.status, 'error');
  assert.equal(both.error, "GitHub answered 500 for /repos/me/app: Server Error (and git couldn't read it either: fatal: could not read Username for 'https://github.com': terminal prompts disabled)");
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

const search = (q) => `/search/repositories?q=${encodeURIComponent(q)}&sort=updated&per_page=100&page=1`;
const repoList = [
  { full_name: 'me/App', fork: false, archived: false, pushed_at: '2026-12-09T00:00:00Z' },
  { full_name: 'me/new-thing', fork: false, archived: false, description: 'New', homepage: '', pushed_at: '2026-12-10T00:00:00Z', language: 'Go', stargazers_count: 2 },
  { full_name: 'me/forked', fork: true, archived: false, pushed_at: '2026-12-10T00:00:00Z' },
  { full_name: 'me/old', fork: false, archived: true, pushed_at: '2026-12-10T00:00:00Z' },
  { full_name: 'me/years-ago', fork: false, archived: false, pushed_at: '2019-03-01T00:00:00Z' },
];

test('newRepos lists public repos the config misses', async () => {
  const { fetch, calls } = fakeGitHub({ [search('user:me is:public fork:false archived:false')]: { total_count: 5, items: repoList } });
  const repos = await newRepos(client({ fetch }), 'me', [project]);
  assert.deepEqual(
    repos.map((r) => r.repo),
    ['me/new-thing', 'me/years-ago'],
  );
  assert.deepEqual(repos[0], { repo: 'me/new-thing', description: 'New', homepage: null, pushed: '2026-12-10T00:00:00Z', language: 'Go', stars: 2, topics: [] });
  assert.equal(calls.length, 1);
  assert.deepEqual(
    (await newRepos(client({ fetch }), 'me', [project], ['me/NEW-*', 'me/years-*'])),
    [],
  );
  assert.equal((await newRepos(client({ fetch }), 'me', [project], ['me/new.thing'])).length, 2, 'a dot is a dot');
});

test('newRepos since a date asks search for repos pushed since then', async () => {
  const recent = repoList.filter((r) => r.pushed_at >= '2026-12-01');
  const { fetch, calls } = fakeGitHub({ [search('user:me is:public fork:false archived:false pushed:>=2026-12-01')]: { total_count: recent.length, items: recent } });
  const repos = await newRepos(client({ fetch }), 'me', [project], [], { since: '2026-12-01' });
  assert.deepEqual(
    repos.map((r) => r.repo),
    ['me/new-thing'],
  );
  assert.match(calls[0].path, /pushed%3A%3E%3D2026-12-01/);
});

test('newRepos pages through search results', async () => {
  const many = Array.from({ length: 150 }, (_, i) => ({ full_name: `me/r${i}`, fork: false, archived: false, pushed_at: '2026-12-10T00:00:00Z' }));
  const q = encodeURIComponent('user:me is:public fork:false archived:false');
  const { fetch } = fakeGitHub({
    [`/search/repositories?q=${q}&sort=updated&per_page=100&page=1`]: { total_count: 150, items: many.slice(0, 100) },
    [`/search/repositories?q=${q}&sort=updated&per_page=100&page=2`]: { total_count: 150, items: many.slice(100) },
  });
  assert.equal((await newRepos(client({ fetch }), 'me', [])).length, 150);
});

test('newRepos falls back to the account\'s repo list when search fails, still by date', async () => {
  const { fetch, calls } = fakeGitHub({
    [search('user:me is:public fork:false archived:false pushed:>=2026-12-01')]: reply(403, { message: 'This GitHub API path is not available' }),
    '/users/me/repos?per_page=100&sort=pushed&type=owner': repoList,
  });
  const repos = await newRepos(client({ fetch }), 'me', [project], [], { since: '2026-12-01' });
  assert.deepEqual(
    repos.map((r) => r.repo),
    ['me/new-thing'],
  );
  assert.equal(calls.length, 2);
  // Both refused: the search's answer is the error.
  const none = fakeGitHub({ [search('user:me is:public fork:false archived:false')]: reply(403, { message: 'Nope' }), '/users/me/repos?per_page=100&sort=pushed&type=owner': reply(403, { message: 'Also nope' }) });
  await assert.rejects(newRepos(client({ fetch: none.fetch }), 'me', []), /403 for \/search\/repositories.*: Nope/);
});

test('oldestCheck is the earliest recorded check', () => {
  assert.equal(oldestCheck({ projects: {} }), null);
  assert.equal(oldestCheck({ projects: { a: { checked: '2026-12-01' }, b: { checked: '2026-10-15' }, c: {} } }), '2026-10-15');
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

const C = 'c'.repeat(40);
const D = 'd'.repeat(40);
/** The API refusing me/app, as a cloud session's proxy does for a repo it isn't attached to. */
const refusing = () => fakeGitHub({ '/repos/me/app': reply(403, { message: 'GitHub access to this repository is not enabled for this session' }) });
/** me/app in git: head D, then C, then the recorded A. */
const inGit = (extra = {}) =>
  fakeGit({
    'me/app': {
      branch: 'main',
      commits: [
        { sha: D, date: '2026-12-10T00:00:00Z', message: 'Four' },
        { sha: C, date: '2026-12-05T00:00:00Z', message: 'Three' },
        { sha: A, date: '2026-11-01T00:00:00Z', message: 'Two' },
        { sha: 'e'.repeat(40), date: '2026-10-01T00:00:00Z', message: 'One' },
      ],
      ...extra,
    },
  });

test('when the API refuses a repo, check counts its commits with git', async () => {
  const git = inGit();
  const r = await checkProject(client({ fetch: refusing().fetch, git: git.git }), project, { checked: '2026-11-01', commit: A, release: 'v1.0', homepage: repo.homepage });
  assert.equal(r.status, 'changed');
  assert.equal(r.via, 'git');
  assert.match(r.refused, /403 for \/repos\/me\/app: GitHub access to this repository is not enabled/);
  assert.equal(r.commits, 2);
  assert.deepEqual(
    r.recent.map((c) => [c.sha, c.message, c.date]),
    [
      ['ddddddd', 'Four', '2026-12-10T00:00:00Z'],
      ['ccccccc', 'Three', '2026-12-05T00:00:00Z'],
    ],
  );
  // git can't see releases or sites, so they aren't news either way.
  assert.equal(r.newRelease, null);
  assert.equal(r.homepage, null);
  assert.equal(r.now.commit, D);
  const clone = git.calls.find((c) => c[0] === 'clone');
  assert.ok(clone.includes('--filter=tree:0') && clone.includes('--bare') && clone.includes('main'), clone.join(' '));
  assert.ok(!clone.includes('--depth'));
});

test('with git: an unchanged head is current without cloning, and a new project gets its latest commits', async () => {
  const fetch = refusing().fetch;
  const same = inGit();
  const r = await checkProject(client({ fetch, git: same.git }), project, { checked: '2026-12-10', commit: D, release: 'v1.1' });
  assert.equal(r.status, 'current');
  assert.equal(r.commits, 0);
  assert.ok(!same.calls.some((c) => c[0] === 'clone'));

  const fresh = inGit();
  const u = await checkProject(client({ fetch, git: fresh.git }), project);
  assert.equal(u.status, 'unchecked');
  assert.equal(u.commits, null);
  assert.equal(u.recent.length, 4);
  const clone = fresh.calls.find((c) => c[0] === 'clone');
  assert.equal(clone[clone.indexOf('--depth') + 1], '5');
});

test('with git: a rewritten history counts commits since the check date, and a failed clone still flags the move', async () => {
  const fetch = refusing().fetch;
  const rewritten = await checkProject(client({ fetch, git: inGit().git }), project, { checked: '2026-12-01', commit: B });
  assert.equal(rewritten.status, 'changed');
  assert.equal(rewritten.commits, 2);

  const noClone = await checkProject(client({ fetch, git: inGit({ noClone: true }).git }), project, { checked: '2026-12-01', commit: A });
  assert.equal(noClone.status, 'changed');
  assert.equal(noClone.commits, null);
  assert.deepEqual(noClone.recent, []);
});

test('when the API gives out partway, git counts the commits', async () => {
  const { fetch } = github({
    [`/repos/me/app/compare/${A}...${B}`]: reply(403, { message: 'API rate limit exceeded' }),
    '/repos/me/app/commits?sha=main&per_page=100&since=2026-11-01T00:00:00Z': reply(403, { message: 'API rate limit exceeded' }),
  });
  const git = fakeGit({ 'me/app': { branch: 'main', commits: [{ sha: B, date: '2026-12-01T00:00:00Z', message: 'Two' }, { sha: A, date: '2026-10-01T00:00:00Z', message: 'One' }] } });
  const r = await checkProject(client({ fetch, git: git.git }), project, { checked: '2026-11-01', commit: A, release: 'v1.1', homepage: repo.homepage });
  assert.equal(r.status, 'changed');
  assert.equal(r.commits, 1);
  assert.equal(r.via, undefined, 'the facts still came from the API');
  assert.equal(r.release.tag, 'v1.1');
});

test('markProject with git records the commit and keeps the recorded release and site', async () => {
  const gh = client({ fetch: refusing().fetch, git: inGit().git });
  assert.deepEqual(await markProject(gh, project, '2026-12-11', { checked: '2026-11-01', commit: A, release: 'v1.0', homepage: repo.homepage, archived: true }), {
    checked: '2026-12-11',
    commit: D,
    release: 'v1.0',
    homepage: repo.homepage,
    archived: true,
    via: 'git',
  });
  assert.deepEqual(await markProject(gh, project, '2026-12-11'), { checked: '2026-12-11', commit: D, via: 'git' });
  const nobody = client({ fetch: refusing().fetch, git: fakeGit({}).git });
  await assert.rejects(markProject(nobody, project, '2026-12-11'), /403 for \/repos\/me\/app.*\(and git couldn't read it either: fatal: could not read Username/);
});

test('gitSnapshot reads the default branch and head from ls-remote', async () => {
  const out = `ref: refs/heads/trunk\tHEAD\n${C}\tHEAD\n`;
  assert.deepEqual(await gitSnapshot(async () => out, 'me/app'), { branch: 'trunk', commit: C, via: 'git' });
  await assert.rejects(gitSnapshot(async () => '', 'me/app'), /git found no default branch in me\/app/);
  // The real runner runs git.
  assert.match(await gitRunner()(['--version']), /^git version/);
});

test('the client explains a GitHub it cannot reach, with its hint', async () => {
  const down = async () => {
    throw new TypeError('fetch failed', { cause: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }) });
  };
  await assert.rejects(client({ fetch: down }).get('/x'), /^Error: Couldn't reach GitHub for \/x \(ECONNREFUSED\)$/);
  const limited = async () => new Response('{"message":"limit"}', { status: 403, headers: { 'x-ratelimit-remaining': '0' } });
  await assert.rejects(client({ fetch: limited, hint: 'Try the proxy' }).get('/x'), /\(rate limited: set GITHUB_TOKEN, or sign in with gh\)\. Try the proxy$/);
});

test('with git: commits are counted by instant, whatever their time zone', async () => {
  const git = fakeGit({
    'me/app': {
      branch: 'main',
      commits: [
        { sha: D, date: '2026-11-30T20:30:00-05:00', message: 'Late in New York, Dec 1 in UTC' },
        { sha: C, date: '2026-12-01T09:00:00+14:00', message: 'Early in Kiribati, Nov 30 in UTC' },
      ],
    },
  });
  const r = await checkProject(client({ fetch: refusing().fetch, git: git.git }), project, { checked: '2026-12-01', commit: B });
  assert.equal(r.commits, 1);
  assert.equal(r.recent[0].sha, 'ddddddd');
});

test('with git: commits that could not be counted are a change even with no commit recorded', async () => {
  const r = await checkProject(client({ fetch: refusing().fetch, git: inGit({ noClone: true }).git }), project, { checked: '2026-12-01' });
  assert.equal(r.status, 'changed');
  assert.equal(r.commits, null);
});

test('git runs without the variables a git hook exports', () => {
  assert.deepEqual(gitEnv({ GIT_DIR: '.git', GIT_WORK_TREE: '.', GIT_INDEX_FILE: 'x', PATH: '/bin', GIT_TERMINAL_PROMPT: '0' }), { PATH: '/bin', GIT_TERMINAL_PROMPT: '0' });
});
