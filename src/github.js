import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

/**
 * What changed in each project's repository since its write-up was last checked. The record
 * of checks lives in .shipshot/state.json next to the config, so it's committed with the
 * site and every refresh shows up in its history.
 */

export function statePath(config) {
  return join(config.root, '.shipshot', 'state.json');
}

export async function readState(config) {
  const file = statePath(config);
  if (!existsSync(file)) return { projects: {} };
  const state = JSON.parse(await readFile(file, 'utf8'));
  return { projects: {}, ...state };
}

export async function writeState(config, state) {
  const file = statePath(config);
  await mkdir(dirname(file), { recursive: true });
  const sorted = Object.fromEntries(Object.entries(state.projects).sort(([a], [b]) => a.localeCompare(b)));
  await writeFile(file, `${JSON.stringify({ ...state, projects: sorted }, null, 2)}\n`);
}

/** A GitHub token if one is around: GITHUB_TOKEN, GH_TOKEN, or the gh CLI's. Optional. */
export async function findToken(env = process.env) {
  if (env.GITHUB_TOKEN || env.GH_TOKEN) return env.GITHUB_TOKEN || env.GH_TOKEN;
  try {
    const { stdout } = await promisify(execFile)('gh', ['auth', 'token'], { timeout: 4000 });
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

/**
 * Runs git and gives its stdout. Without a prompt for credentials: a repository git can't read
 * anonymously is one it can't read.
 */
export function gitRunner(bin = 'git') {
  return async (args) => {
    const { stdout } = await promisify(execFile)(bin, args, {
      timeout: 120_000,
      maxBuffer: 64 * 1024 * 1024,
      env: { ...gitEnv(process.env), GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
    });
    return stdout;
  };
}

// Variables that point git at a repository: a git hook exports some, and they'd override -C.
const REPO_VARS = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_COMMON_DIR', 'GIT_NAMESPACE', 'GIT_PREFIX'];

/** The environment without the variables that would point git at another repository. */
export function gitEnv(env) {
  return Object.fromEntries(Object.entries(env).filter(([k]) => !REPO_VARS.includes(k)));
}

/**
 * A small GitHub REST client: get(path) gives parsed JSON, or null for a 404. `git` runs git
 * (see gitRunner), for repositories the API refuses; null for none. `hint` is added to errors.
 */
export function client({ token, fetch: fetchImpl = globalThis.fetch, api = 'https://api.github.com', git = gitRunner(), hint = '' } = {}) {
  const headers = { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'shipshot' };
  if (token) headers.authorization = `Bearer ${token}`;
  const fail = (message) => new Error(hint ? `${message}. ${hint}` : message);
  const request = async (path) => {
    try {
      return await fetchImpl(`${api}${path}`, { headers });
    } catch (e) {
      throw fail(`Couldn't reach GitHub for ${path} (${e.cause?.code ?? e.cause?.message ?? e.message})`);
    }
  };
  return {
    git,
    async get(path) {
      let res = await request(path);
      // A token GitHub won't take (expired, or scoped to other repos): public data needs none.
      if (res.status === 401 && headers.authorization) {
        delete headers.authorization;
        token = null;
        res = await request(path);
      }
      if (res.status === 404) return null;
      if (!res.ok) {
        const limited = res.headers?.get?.('x-ratelimit-remaining') === '0';
        let said = '';
        try {
          // Its first sentence: some answers go on with advice meant for someone else.
          const line = String((await res.json()).message ?? '').split('\n')[0];
          said = (line.match(/^.*?[^.\d]\.(?=\s|$)/)?.[0].slice(0, -1) ?? line).slice(0, 160);
        } catch {
          // not JSON: a proxy or an outage
        }
        const why = limited ? (token ? ' (rate limited; try again later)' : ' (rate limited: set GITHUB_TOKEN, or sign in with gh)') : said ? `: ${said}` : '';
        throw fail(`GitHub answered ${res.status} for ${path}${why}`);
      }
      return res.json();
    },
  };
}

const firstLine = (s) => String(s ?? '').split('\n')[0].slice(0, 100);

/** The facts about a repository right now. */
export async function snapshot(gh, repo) {
  const r = await gh.get(`/repos/${repo}`);
  if (!r) throw new Error(`${repo} isn't on GitHub, or isn't public`);
  const head = await gh.get(`/repos/${repo}/commits/${encodeURIComponent(r.default_branch)}`);
  const release = await gh.get(`/repos/${repo}/releases/latest`);
  return {
    branch: r.default_branch,
    commit: head?.sha ?? null,
    pushed: r.pushed_at,
    homepage: r.homepage || null,
    description: r.description || null,
    archived: !!r.archived,
    release: release ? { tag: release.tag_name, date: release.published_at, url: release.html_url } : null,
  };
}

/**
 * What git can see of a public repository: its default branch and head commit. For when the API
 * refuses (rate limited, or a proxy that only lets some repositories through); git needs no
 * token. Releases, the site and archiving aren't in git, so they stay unknown.
 */
export async function gitSnapshot(git, repo) {
  const out = await git(['ls-remote', '--symref', `https://github.com/${repo}`, 'HEAD']);
  const branch = out.match(/^ref: refs\/heads\/(\S+)\s+HEAD$/m)?.[1];
  const commit = out.match(/^([0-9a-f]{40})\s+HEAD$/m)?.[1];
  if (!branch || !commit) throw new Error(`git found no default branch in ${repo}`);
  return { branch, commit, via: 'git' };
}

const SEP = '\x1f';
const parseLog = (out) =>
  out
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [sha, date, message] = line.split(SEP);
      return { sha: sha.slice(0, 7), full: sha, message: firstLine(message), date };
    });

/**
 * Commits since a recorded commit (or date), read with git: a clone of the default branch's
 * commits only (no files), in a temporary folder.
 */
async function gitCommitsSince(git, repo, now, before) {
  if (before.commit && before.commit === now.commit) return { count: 0, recent: [] };
  const dir = await mkdtemp(join(tmpdir(), 'shipshot-git-'));
  try {
    const depth = before.checked ? [] : ['--depth', '5'];
    await git(['clone', '--quiet', '--bare', '--filter=tree:0', '--no-tags', '--single-branch', '--branch', now.branch, ...depth, `https://github.com/${repo}`, dir]);
    const log = (...range) => git(['-C', dir, 'log', `--format=%H${SEP}%aI${SEP}%s`, ...range]).then(parseLog);
    const all = await log('HEAD');
    const strip = (list) => list.map(({ full, ...c }) => c);
    if (!before.checked) return { count: null, recent: strip(all.slice(0, 5)) };
    const known = before.commit && all.some((c) => c.full === before.commit);
    const since = known ? await log(`${before.commit}..HEAD`) : all.filter((c) => Date.parse(c.date) >= Date.parse(`${before.checked}T00:00:00Z`));
    return { count: since.length, recent: strip(since.slice(0, 5)) };
  } catch {
    // The head is known even if its history isn't: the project has moved on, by how much is unknown.
    return { count: null, recent: [] };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * The repository now: from the API, or from git when the API refuses. A snapshot from git says
 * so in `via`, and `refused` holds the API's answer.
 */
async function current(gh, repo) {
  try {
    return { now: await snapshot(gh, repo) };
  } catch (refused) {
    if (!gh.git) throw refused;
    try {
      return { now: await gitSnapshot(gh.git, repo), refused: refused.message };
    } catch (e) {
      const said = String(e.stderr ?? '').trim().split('\n').filter(Boolean).pop() ?? e.message.split('\n')[0];
      throw new Error(`${refused.message} (and git couldn't read it either: ${said})`);
    }
  }
}

/** The repository now and its commits since `before`. */
async function look(gh, repo, before) {
  const { now, refused } = await current(gh, repo);
  if (now.via) return { now, refused, ...(await gitCommitsSince(gh.git, repo, now, before)) };
  try {
    return { now, ...(await commitsSince(gh, repo, now, before)) };
  } catch (e) {
    // The API gave out partway (a rate limit): git can still count the commits.
    if (!gh.git) throw e;
    return { now, ...(await gitCommitsSince(gh.git, repo, now, before)) };
  }
}

/** Commits on the default branch since a recorded commit (exact) or date (close enough). */
async function commitsSince(gh, repo, now, before) {
  if (before.commit && before.commit !== now.commit) {
    const cmp = await gh.get(`/repos/${repo}/compare/${before.commit}...${now.commit}`).catch(() => null);
    if (cmp && cmp.status !== 'diverged') {
      return { count: cmp.ahead_by, recent: cmp.commits.slice(-5).reverse().map((c) => ({ sha: c.sha.slice(0, 7), message: firstLine(c.commit.message), date: c.commit.author?.date })) };
    }
  }
  if (before.commit && before.commit === now.commit) return { count: 0, recent: [] };
  const since = before.checked ? `&since=${before.checked}T00:00:00Z` : '';
  const list = (await gh.get(`/repos/${repo}/commits?sha=${encodeURIComponent(now.branch)}&per_page=100${since}`)) ?? [];
  return { count: before.checked ? list.length : null, recent: list.slice(0, 5).map((c) => ({ sha: c.sha.slice(0, 7), message: firstLine(c.commit.message), date: c.commit.author?.date })) };
}

/**
 * The report for one project: { id, repo, checked, status, commits, recent, release, homepage }.
 * status is 'changed', 'current', 'unchecked', 'no-repo' or 'error'.
 */
export async function checkProject(gh, project, before = {}) {
  const base = { id: project.id, title: project.title, repo: project.repo, checked: before.checked ?? null, content: project.content };
  if (!project.repo) return { ...base, status: 'no-repo' };
  try {
    const { now, count, recent, refused } = await look(gh, project.repo, before);
    // Compare only what was recorded, and is known now: a release or site that was never
    // recorded isn't news, and git can't see either.
    const newRelease = 'release' in before && 'release' in now && now.release && now.release.tag !== before.release ? now.release : null;
    const homepage = 'homepage' in before && 'homepage' in now && now.homepage !== before.homepage ? { from: before.homepage, to: now.homepage } : null;
    const archived = !!now.archived && !before.archived;
    // A head that moved when the commits couldn't be counted.
    const moved = count === null && before.commit !== now.commit;
    const status = !before.checked ? 'unchecked' : count || moved || newRelease || homepage || archived ? 'changed' : 'current';
    const via = now.via ? { via: now.via, refused } : {};
    return { ...base, status, commits: count, recent, release: now.release, newRelease, homepage, site: now.homepage, archived, ...via, now };
  } catch (e) {
    return { ...base, status: 'error', error: e.message };
  }
}

/**
 * Record a project as checked today, with its repository's current state. Read with git (the
 * API refused), only the commit is new: the release and site stay as `before` recorded them,
 * and `via: 'git'` says so (it isn't part of the record).
 */
export async function markProject(gh, project, today = new Date().toISOString().slice(0, 10), before = {}) {
  if (!project.repo) return { checked: today };
  const { now } = await current(gh, project.repo);
  if (now.via) {
    const kept = Object.fromEntries(['release', 'homepage', 'archived'].filter((k) => k in before).map((k) => [k, before[k]]));
    return { checked: today, commit: now.commit, ...kept, via: 'git' };
  }
  return {
    checked: today,
    commit: now.commit,
    release: now.release?.tag ?? null,
    homepage: now.homepage,
    ...(now.archived ? { archived: true } : {}),
  };
}

/**
 * Public, non-fork repositories of an account that no project in the config covers and that
 * aren't ignored ('owner/name', where * matches anything). With `since` (YYYY-MM-DD), only those
 * pushed since then. Found with GitHub's search, or the account's repository list if search fails.
 */
export async function newRepos(gh, owner, projects, ignore = [], { since = null } = {}) {
  const known = new Set(projects.map((p) => p.repo?.toLowerCase()).filter(Boolean));
  const skip = ignore.map((pattern) => new RegExp(`^${pattern.split('*').map(escapeRegExp).join('.*')}$`, 'i'));
  let list;
  try {
    list = await search(gh, owner, since);
  } catch (e) {
    try {
      list = (await gh.get(`/users/${owner}/repos?per_page=100&sort=pushed&type=owner`)) ?? [];
    } catch {
      throw e;
    }
  }
  return list
    .filter((r) => !r.fork && !r.archived && !r.private && !known.has(r.full_name.toLowerCase()) && !skip.some((re) => re.test(r.full_name)))
    .filter((r) => !since || (r.pushed_at ?? '') >= since)
    .sort((a, b) => String(b.pushed_at ?? '').localeCompare(String(a.pushed_at ?? '')))
    .map((r) => ({ repo: r.full_name, description: r.description, homepage: r.homepage || null, pushed: r.pushed_at, language: r.language, stars: r.stargazers_count, topics: r.topics ?? [] }));
}

/** An account's public repositories that aren't forks or archived, by search (up to 1000). */
async function search(gh, owner, since) {
  const q = encodeURIComponent([`user:${owner}`, 'is:public', 'fork:false', 'archived:false', ...(since ? [`pushed:>=${since}`] : [])].join(' '));
  const items = [];
  for (let page = 1; page <= 10; page++) {
    const res = await gh.get(`/search/repositories?q=${q}&sort=updated&per_page=100&page=${page}`);
    if (!res) throw new Error(`GitHub's search found no account ${owner}`);
    items.push(...res.items);
    if (res.items.length < 100 || items.length >= res.total_count) break;
  }
  return items;
}

/** The oldest check recorded in the state, as YYYY-MM-DD, or null. */
export function oldestCheck(state) {
  const dates = Object.values(state.projects ?? {})
    .map((p) => p?.checked)
    .filter((d) => typeof d === 'string' && /^\d{4}-\d\d-\d\d/.test(d))
    .sort();
  return dates[0]?.slice(0, 10) ?? null;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
