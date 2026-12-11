---
name: refresh-projects
description: Bring a portfolio's project write-ups and product shots up to date with the projects' own repositories, using shipshot, and hand the result over as a pull request. Use when asked to refresh, update or add projects on a portfolio or personal site, or to retake project screenshots.
---

# Refresh the projects

The goal: every project on the site says what is true of it today, and shows how it looks
today. The owner reviews the result as a pull request, so make it easy to check: every claim
traceable to the project's repository, every shot looked at before it ships.

Arguments, if any: the project ids to refresh, and/or `new` to look for projects to add.
With none, refresh every project the check flags.

Run shipshot the way the site does: its npm script if it has one (`npm run shots -- …`),
otherwise `npx shipshot …`.

## 1. Learn the setup

- Read `shipshot.config.js`: the projects, their repositories, live URLs, shots and `notes`,
  and `content`, the pattern for where each project's write-up lives.
- Read a few write-ups and the format they follow (the frontmatter schema, length, tone). Your
  edits must read like the rest of the page.
- Find how the site checks itself: its package scripts and CI workflow.

## 2. See what changed

Run `shipshot check --json`. For each project you get `status`:

- `changed`: commits, a new release, a new live site or an archive since the last check
  (`commits`, `recent`, `newRelease`, `homepage`, `archived` say which);
- `unchecked`: never checked; treat it as changed;
- `current`: nothing new; leave it alone unless the owner named it;
- `no-repo`: nothing to compare against (professional work, say); never touch it unless asked;
- `error`: say so in the hand-over, and move on.

A report with `"via": "git"` was read with git because GitHub's API refused the repository
(`refused` says how): its commits are counted, but a new release or site can't be seen. Look
at the repository's releases and homepage yourself before you call it current.

If the owner asked for new projects, also run `shipshot new --json`. It suggests repositories
pushed since the oldest check; `--all` lists every one, `--since <YYYY-MM-DD>` another date.

## 3. Update each write-up

For each project to refresh:

1. Get its repository: a shallow clone (`git clone --depth 100 https://github.com/<repo>`) in a
   scratch folder outside the site. In a cloud session, attach the repository first if needed.
2. Read what changed: README, CHANGELOG, release notes and docs, and the commits since the
   last check (`git log --since=<checked>`). Read the code where the README is vague.
3. Edit the write-up:
   - State only what the repository (README, docs, code, tests, releases) or the live site
     shows. Never invent users, numbers, results, dates or roles. Count or quote any number
     (tests, features, levels) at the current commit.
   - Keep the author's voice and the page's structure: change what is out of date, add what is
     new and significant, remove what is gone.
   - Update the summary, the stack, the links (live site, downloads, source) and the dates.
   - Follow the project's `notes` in the config.
   - Never copy a secret, key, token, private URL, email address or phone number into the
     site, even when the repository has one. If you see one committed, tell the owner where it
     is, without quoting it.

## 4. Retake the shots

Retake a project's shot when the way it looks has changed (a new interface, a new live site)
or when the owner asks:

1. `shipshot shots <id>`: captures the sources from the live pages and downloads, then frames
   them. Sources given as `file:` are screenshots taken by hand; shipshot can't retake them, so
   if one looks out of date, say so in the hand-over.
2. Open and look at every new source and the finished shot. Retake any that shows a loading
   state, a spinner or skeleton, an error or empty page, a cookie, sign-in or update banner,
   personal data, or text too small to read at the size the site shows it. Fix the shot's
   settings in the config (`wait`, `waitFor`, `hide`, `css`, `storage`, `prepare`) rather
   than editing images.
3. A shot that shows mock, sample or staged data needs a caption on the site that says so.
4. Rewrite the image's alt text in the write-up to describe what the new shot shows.

## 5. New projects

Only when the owner asked (or passed `new`). From `shipshot new`, pick the repositories worth
showing: they work, they're recent, the README explains them, and ideally there's a live demo
or a release and some sign of care (tests, CI). Propose them with a one-line reason each, and
add only the ones the owner confirms. With nobody there to confirm (a scheduled run), list
them in the pull request description instead of adding them. When the owner turns one down
for good, add it to `ignore` in the config so it isn't suggested again.

To add one: a config entry (repo, url, layout, shots), a write-up in the site's format, then
step 4. A project shown without a shot (a compact card) gets an entry with just its `repo`, so
its repository is checked too. Never remove a project from the site on your own; suggest it.

## 6. Check and record

- Run the site's own checks (tests, type check, build) and fix anything you broke.
- If you can, look at the projects section in a browser, at desktop and phone widths.
- `shipshot mark <ids…>` for each project whose write-up you brought up to date. It records
  the repository's current commit, release and site in `.shipshot/state.json`, so the next
  check starts from here.

## 7. Hand it over

Commit on a new branch (`refresh-projects-<date>`) and open a pull request, unless the owner
asked you to publish directly. In its description, for each project: what changed in the
repository, what changed on the site, the new shots, and anything left undone (a shot that
must be taken by hand, a claim you couldn't confirm). Don't merge it.

## Reference

| Command | What it does |
|---|---|
| `shipshot check [ids…] [--json]` | What changed in each repository since it was last checked |
| `shipshot new [--since <date> \| --all] [--json]` | Public repositories of `owner`, pushed since the oldest check, that the config doesn't cover |
| `shipshot shots [ids…]` | Capture the sources, then frame them into the finished shots |
| `shipshot capture [ids…] [--only <shot>]` | Only capture sources |
| `shipshot compose [ids…]` | Only frame, from the sources already there |
| `shipshot mark <ids…>` | Record projects as checked today |
| `shipshot list [--json]` | The projects, their layouts and shots |
