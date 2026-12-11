import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { launch, loadPlaywright } from './browser.js';
import { captureShot, downloadShot, saveSource } from './capture.js';
import { composeProject, sourceFile } from './compose.js';
import { loadConfig } from './config.js';
import { checkProject, client, findToken, gitRunner, markProject, newRepos, oldestCheck, readState, statePath, writeState } from './github.js';
import { init } from './init.js';
import { UserError, color, kb, rel } from './util.js';

const HELP = `${color.bold('shipshot')}: product shots and up-to-date case studies for the projects you ship

${color.bold('Usage')}
  shipshot <command> [projects…] [options]

${color.bold('Commands')}
  shots [projects…]     capture the sources, then compose the shots (the usual one)
  capture [projects…]   only take the source screenshots: live pages and downloads
  compose [projects…]   only render the shots, from the sources already there
  check [projects…]     what changed in each project's repo since you last checked it
  mark [projects…]      record projects as checked today, once their write-ups are current
  new                   your public repos pushed since the oldest check that aren't in
                        the config yet (needs owner)
  list                  the projects, their layouts and shots
  init                  start a config and install the refresh-projects skill for Claude Code

${color.bold('Options')}
  -c, --config <file>   the config (default: ./shipshot.config.js)
      --only <shot>     capture: just this shot of each project
      --json            check, new, list: machine-readable output
      --all             mark: every project; new: every repo, however old
      --since <date>    new: repos pushed since this date (YYYY-MM-DD)
      --html            compose: keep each composition's HTML beside its image
      --force           init: replace an installed skill with this version's
  -h, --help            this help
  -v, --version         the version

With no projects named, a command works on all of them.

check, mark and new read GitHub's API, with GITHUB_TOKEN, GH_TOKEN or the gh CLI's sign-in if
there is one. When the API refuses a repository, check and mark read its commits with git.
`;

const OPTIONS = /** @type {const} */ ({
  config: { type: 'string', short: 'c' },
  only: { type: 'string' },
  json: { type: 'boolean' },
  all: { type: 'boolean' },
  since: { type: 'string' },
  html: { type: 'boolean' },
  force: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
});

export async function main(argv = process.argv.slice(2)) {
  let args;
  try {
    args = parseArgs({
      args: argv,
      allowPositionals: true,
      options: OPTIONS,
    });
  } catch (e) {
    console.error(`${e.message}\n\n${HELP}`);
    return 2;
  }
  const { values: opts, positionals } = args;
  const [command, ...ids] = positionals;
  if (opts.version) {
    const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
    console.log(pkg.version);
    return 0;
  }
  if (opts.help || !command) {
    console.log(HELP);
    return command || opts.help ? 0 : 1;
  }
  try {
    switch (command) {
      case 'init':
        return await init({ force: !!opts.force });
      case 'shots':
      case 'capture':
      case 'compose':
      case 'check':
      case 'mark':
      case 'new':
      case 'list': {
        const config = await loadConfig({ file: opts.config });
        const projects = pick(config, ids);
        if (command === 'list') return list(config, projects, opts);
        if (command === 'check') return await check(config, projects, opts);
        if (command === 'mark') return await mark(config, ids.length || opts.all ? projects : null);
        if (command === 'new') return await discover(config, opts);
        const framed = projects.filter((p) => p.layout !== null);
        if (ids.length && framed.length < projects.length) {
          const bare = projects.filter((p) => p.layout === null).map((p) => p.id);
          console.log(color.dim(`No shot to take for ${bare.join(', ')}: ${bare.length === 1 ? 'it has' : 'they have'} no shots in the config.`));
        }
        if (!framed.length) return ids.length ? 1 : 0;
        return await shots(config, framed, { capture: command !== 'compose', compose: command !== 'capture', only: opts.only, html: opts.html });
      }
      default:
        throw new UserError(`Unknown command "${command}". Run shipshot --help.`);
    }
  } catch (e) {
    if (e instanceof UserError) {
      console.error(color.red(e.message));
      return 1;
    }
    throw e;
  }
}

/** The projects named on the command line, or all of them. */
function pick(config, ids) {
  if (!ids.length) return config.projects;
  return ids.map((id) => {
    const p = config.projects.find((x) => x.id === id);
    if (!p) throw new UserError(`No project "${id}" in ${rel(config.file)}. It has: ${config.projects.map((x) => x.id).join(', ')}`);
    return p;
  });
}

async function shots(config, projects, { capture, compose, only, html }) {
  const pw = await loadPlaywright(config.root);
  const browsers = {};
  const browserFor = async (webgl) => (browsers[webgl ? 'gl' : 'plain'] ??= await launch(pw, { webgl }));
  const tools = await (await browserFor(false)).newContext({ deviceScaleFactor: config.pixelRatio });
  const page = await tools.newPage();
  let failed = 0;
  try {
    for (const project of projects) {
      console.log(color.bold(project.id));
      let ok = true;
      if (capture) {
        for (const shot of project.shots) {
          if (only && shot.name !== only) continue;
          const label = `  ${shot.name.padEnd(14)}`;
          if (shot.kind === 'file') {
            const there = await sourceFile(config, project, shot);
            console.log(`${label}${there ? color.dim(`provided  ${rel(shot.file)}`) : color.yellow(`missing   ${rel(shot.file)} (add it by hand)`)}`);
            if (!there) ok = false;
            continue;
          }
          try {
            const png = shot.kind === 'download' ? await downloadShot(shot) : await captureShot(await browserFor(!!shot.webgl), pw.devices, shot);
            const saved = await saveSource(config, project, shot, png, page);
            console.log(`${label}${color.green('✓')} ${shot.kind === 'download' ? 'downloaded' : 'captured'}  ${rel(saved.file)} ${color.dim(`(${kb(saved.bytes)})`)}`);
          } catch (e) {
            ok = false;
            console.log(`${label}${color.red('✗')} ${e.message.split('\n')[0]}`);
          }
        }
      }
      if (compose && ok) {
        try {
          const out = await composeProject(config, project, page, { html });
          console.log(`  ${'shot'.padEnd(14)}${color.green('✓')} ${rel(out.file)} ${color.dim(`(${project.size.width * config.pixelRatio}×${project.size.height * config.pixelRatio}, ${kb(out.bytes)})`)}`);
        } catch (e) {
          ok = false;
          console.log(`  ${'shot'.padEnd(14)}${color.red('✗')} ${e.message}`);
        }
      } else if (compose) {
        console.log(`  ${'shot'.padEnd(14)}${color.yellow('skipped')}: a source is missing`);
      }
      if (!ok) failed++;
    }
  } finally {
    for (const b of Object.values(browsers)) await b.close();
  }
  if (compose && !failed) console.log(color.dim('\nLook at each shot before you publish it.'));
  return failed ? 1 : 0;
}

function list(config, projects, { json }) {
  const rows = projects.map((p) => ({
    id: p.id,
    title: p.title,
    repo: p.repo,
    url: p.url,
    layout: typeof p.layout === 'function' ? 'custom' : p.layout,
    out: p.out ? rel(p.out) : null,
    content: p.content ? rel(p.content) : null,
    shots: p.shots.map((s) => ({ name: s.name, kind: s.kind, from: s.url ?? s.download ?? rel(s.file) })),
    notes: p.notes,
  }));
  if (json) {
    console.log(JSON.stringify(rows, null, 2));
    return 0;
  }
  for (const r of rows) {
    console.log(`${color.bold(r.id)} ${color.dim(r.out ? `· ${r.layout} → ${r.out}` : '· no shot')}${r.repo ? color.dim(` · ${r.repo}`) : ''}`);
    for (const s of r.shots) console.log(`  ${s.name.padEnd(14)}${color.dim(s.kind.padEnd(9))}${s.from}`);
  }
  return 0;
}

/** The GitHub client for check, mark and new. SHIPSHOT_GIT names another git to use. */
async function github(env = process.env) {
  return client({ token: await findToken(env), git: gitRunner(env.SHIPSHOT_GIT || 'git'), hint: proxyHint(env) });
}

const proxyOf = (env) => env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy;

/** Node's fetch ignores HTTPS_PROXY unless NODE_USE_ENV_PROXY=1 (Node 22.21 and 24 on). */
export function proxyHint(env = process.env) {
  if (!proxyOf(env) || env.NODE_USE_ENV_PROXY) return '';
  return "HTTPS_PROXY is set, but Node's fetch only goes through it with NODE_USE_ENV_PROXY=1 (Node 22.21 or later)";
}

/**
 * Whether to run again with NODE_USE_ENV_PROXY=1, so that fetch goes through HTTPS_PROXY: a
 * proxy is set, NODE_USE_ENV_PROXY isn't (set it to 0 to opt out) and this Node supports it.
 */
export function wantsProxy(env = process.env, version = process.versions.node) {
  if (!proxyOf(env) || env.NODE_USE_ENV_PROXY !== undefined) return false;
  const [major, minor] = version.split('.').map(Number);
  return major >= 24 || (major === 22 && minor >= 21);
}

/** The command an argument list runs, or null. */
export function commandOf(argv) {
  try {
    return parseArgs({ args: argv, allowPositionals: true, options: OPTIONS }).positionals[0] ?? null;
  } catch {
    return null;
  }
}

async function check(config, projects, { json }) {
  const gh = await github();
  const state = await readState(config);
  const reports = [];
  for (const p of projects) reports.push(await checkProject(gh, p, state.projects[p.id]));
  if (json) {
    console.log(JSON.stringify(reports.map(({ now, ...r }) => r), null, 2));
    return reports.some((r) => r.status === 'error') ? 1 : 0;
  }
  const width = Math.max(...reports.map((r) => r.id.length)) + 3;
  for (const r of reports) {
    const when = (r.checked ?? 'never').padEnd(13);
    const parts = [];
    if (r.status === 'no-repo') parts.push(color.dim('no repository to check'));
    if (r.status === 'error') parts.push(color.red(r.error));
    if (r.status === 'current') parts.push(color.green('up to date'));
    if (r.status === 'unchecked') parts.push(color.cyan('not checked yet'));
    if (r.commits) parts.push(color.yellow(`${r.commits} new commit${r.commits === 1 ? '' : 's'}`));
    else if (r.commits === null && r.status === 'changed') parts.push(color.yellow('new commits'));
    if (r.newRelease) parts.push(color.yellow(`release ${r.newRelease.tag}`));
    if (r.homepage) parts.push(color.yellow(`site ${r.homepage.to ?? 'removed'}`));
    if (r.archived) parts.push(color.yellow('archived'));
    if (r.via === 'git') parts.push(color.dim('read with git'));
    console.log(`${r.id.padEnd(width)}${color.dim(when)}${parts.join(color.dim(' · '))}`);
    if (r.status === 'changed' || r.status === 'unchecked') {
      for (const c of r.recent ?? []) console.log(`${' '.repeat(width + 13)}${color.dim(`${c.sha} ${c.message}`)}`);
    }
  }
  const stale = reports.filter((r) => r.status === 'changed' || r.status === 'unchecked').length;
  const failed = reports.filter((r) => r.status === 'error').length;
  const byGit = reports.filter((r) => r.via === 'git');
  const summary = [stale ? `${stale} to look at.` : failed ? '' : 'Nothing new.', failed ? `${failed} couldn't be checked.` : ''].filter(Boolean).join(' ');
  if (byGit.length) {
    console.log(color.dim(`\nGitHub's API refused ${byGit.map((r) => r.id).join(', ')} (${byGit[0].refused}), so ${byGit.length === 1 ? 'it was' : 'they were'} read with git: commits only, releases and sites as last recorded.`));
  }
  console.log(color.dim(`\n${summary} Checks are recorded in ${rel(statePath(config))}.`));
  return reports.some((r) => r.status === 'error') ? 1 : 0;
}

async function mark(config, projects) {
  if (!projects) throw new UserError('Name the projects you checked (or use --all).');
  const gh = await github();
  const state = await readState(config);
  let failed = 0;
  for (const p of projects) {
    try {
      const record = await markProject(gh, p, undefined, state.projects[p.id]);
      const byGit = record.via === 'git';
      delete record.via;
      state.projects[p.id] = record;
      console.log(`${color.green('✓')} ${p.id} ${color.dim(`checked ${record.checked}${record.commit ? ` at ${record.commit.slice(0, 7)}` : ''}${byGit ? ' (read with git: release and site kept as recorded)' : ''}`)}`);
    } catch (e) {
      failed++;
      console.log(`${color.red('✗')} ${p.id} ${e.message}`);
    }
  }
  if (failed < projects.length) {
    await writeState(config, state);
    console.log(color.dim(`Saved to ${rel(statePath(config))}.`));
  }
  return failed ? 1 : 0;
}

async function discover(config, { json, since, all }) {
  if (!config.owner) throw new UserError('Set owner (your GitHub account) in the config to look for new projects.');
  if (since !== undefined && !/^\d{4}-\d\d-\d\d$/.test(since)) throw new UserError(`--since takes a date, YYYY-MM-DD, not "${since}".`);
  if (since !== undefined && all) throw new UserError('Use --since or --all, not both.');
  const from = all ? null : (since ?? oldestCheck(await readState(config)));
  const gh = await github();
  const repos = await newRepos(gh, config.owner, config.projects, config.ignore, { since: from });
  if (json) {
    console.log(JSON.stringify(repos, null, 2));
    return 0;
  }
  if (from) console.log(color.dim(`Repos pushed since ${from}${since ? '' : ', the oldest check (--since or --all for others)'}:`));
  if (!repos.length) console.log(`Every public repo${from ? ` pushed since ${from}` : ''} is in the config, ignored, a fork or archived.`);
  for (const r of repos) {
    console.log(`${color.bold(r.repo)} ${color.dim(`· pushed ${r.pushed?.slice(0, 10)}${r.language ? ` · ${r.language}` : ''}${r.homepage ? ` · ${r.homepage}` : ''}`)}`);
    if (r.description) console.log(`  ${r.description}`);
  }
  return 0;
}

