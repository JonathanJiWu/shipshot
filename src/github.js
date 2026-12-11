import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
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

/** A small GitHub REST client: get(path) gives parsed JSON, or null for a 404. */
export function client({ token, fetch: fetchImpl = globalThis.fetch, api = 'https://api.github.com' } = {}) {
  const headers = { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'shipshot' };
  if (token) headers.authorization = `Bearer ${token}`;
  return {
    async get(path) {
      let res = await fetchImpl(`${api}${path}`, { headers });
      // A token GitHub won't take (expired, or scoped to other repos): public data needs none.
      if (res.status === 401 && headers.authorization) {
        delete headers.authorization;
        token = null;
        res = await fetchImpl(`${api}${path}`, { headers });
      }
      if (res.status === 404) return null;
      if (!res.ok) {
        const limited = res.headers?.get?.('x-ratelimit-remaining') === '0';
        let said = '';
        try {
          said = String((await res.json()).message ?? '').split('\n')[0].slice(0, 120);
        } catch {
          // not JSON: a proxy or an outage
        }
        const hint = limited ? (token ? ' (rate limited; try again later)' : ' (rate limited: set GITHUB_TOKEN, or sign in with gh)') : said ? `: ${said}` : '';
        throw new Error(`GitHub answered ${res.status} for ${path}${hint}`);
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
    const now = await snapshot(gh, project.repo);
    const { count, recent } = await commitsSince(gh, project.repo, now, before);
    // Compare only what was recorded: a release or site that was never recorded isn't news.
    const newRelease = 'release' in before && now.release && now.release.tag !== before.release ? now.release : null;
    const homepage = 'homepage' in before && now.homepage !== before.homepage ? { from: before.homepage, to: now.homepage } : null;
    const archived = now.archived && !before.archived;
    const status = !before.checked ? 'unchecked' : count || newRelease || homepage || archived ? 'changed' : 'current';
    return { ...base, status, commits: count, recent, release: now.release, newRelease, homepage, site: now.homepage, archived, now };
  } catch (e) {
    return { ...base, status: 'error', error: e.message };
  }
}

/** Record a project as checked today, with its repository's current state. */
export async function markProject(gh, project, today = new Date().toISOString().slice(0, 10)) {
  if (!project.repo) return { checked: today };
  const now = await snapshot(gh, project.repo);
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
 * aren't ignored ('owner/name', where * matches anything).
 */
export async function newRepos(gh, owner, projects, ignore = []) {
  const known = new Set(projects.map((p) => p.repo?.toLowerCase()).filter(Boolean));
  const skip = ignore.map((pattern) => new RegExp(`^${pattern.split('*').map(escapeRegExp).join('.*')}$`, 'i'));
  const list = (await gh.get(`/users/${owner}/repos?per_page=100&sort=pushed&type=owner`)) ?? [];
  return list
    .filter((r) => !r.fork && !r.archived && !known.has(r.full_name.toLowerCase()) && !skip.some((re) => re.test(r.full_name)))
    .map((r) => ({ repo: r.full_name, description: r.description, homepage: r.homepage || null, pushed: r.pushed_at, language: r.language, stars: r.stargazers_count, topics: r.topics ?? [] }));
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
