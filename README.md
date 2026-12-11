# shipshot

Product shots and up-to-date write-ups for the projects you ship.

![A browser window and a phone in front of it, on a dark green backdrop: a flight simulator's cockpit on the desktop, the same site's home page on the phone.](docs/hero.webp)

Portfolios go stale. Someone took each project's screenshot once, by hand, in whatever window was open, and its write-up describes the project as it was that week. shipshot keeps both current:

- **Shots.** You describe each project's shot: which pages, at what size, in what state. shipshot captures them from the live site with Playwright, then frames them in browser windows, app windows and phones on a matching backdrop. One command retakes every shot the same way.
- **Change tracking.** `shipshot check` lists the projects whose repositories changed since their write-ups were last checked: new commits, a release, a new live site.
- **A Claude Code skill.** `/refresh-projects` does the whole refresh. It checks what changed, reads the repositories, updates the write-ups, retakes the shots and looks at every image. Then it opens a pull request for you to review.

## Quick start

You need Node 20 or later.

```sh
npm i -D github:JonathanJiWu/shipshot playwright
npx playwright install chromium
npx shipshot init     # a starter shipshot.config.js, and the /refresh-projects skill for Claude Code
npx shipshot shots    # capture and frame every project
```

A config looks like this:

```js
/** @type {import('shipshot').Config} */
export default {
  out: 'src/assets/projects', // the finished shots: <out>/<project>.webp
  content: 'src/content/projects/{id}.md', // each project's write-up, for /refresh-projects
  owner: 'your-github-name', // for `shipshot new`
  theme: 'night',

  projects: {
    'my-app': {
      repo: 'your-github-name/my-app',
      url: 'https://my-app.example.com/',
      layout: 'browser-phone',
      shots: {
        home: { path: '/', viewport: [1280, 800], hide: '.cookie-banner' },
        phone: { path: '/pricing', device: 'iPhone 15' },
      },
    },
  },
};
```

## Layouts

A project's shots fill the layout's frames in the order they're listed. Each built-in layout is drawn on a 1600 × 1000 stage and scaled to the shot's size.

| | |
|---|---|
| ![One browser window showing a pixel-art action game.](docs/browser.webp)<br>**`browser`**: one browser window, shaped to its screenshot | ![One app window, titled Isles of Resistance, showing a strategy map.](docs/window.webp)<br>**`window`**: one app window, for games and desktop apps |
| ![A browser window with a phone in front of its right edge.](docs/browser-phone.webp)<br>**`browser-phone`**: a page, and the same product on a phone | ![Two browser windows, the second overlapping the first.](docs/overlap.webp)<br>**`overlap`**: a page, and the page it leads to |
| ![Two app windows, the second overlapping the first.](docs/windows.webp)<br>**`windows`**: two app windows | ![Two phones side by side.](docs/phones.webp)<br>**`phones`**: two or three phones |
| ![One phone, centred.](docs/phone.webp)<br>**`phone`**: one phone | **Your own:** a function that returns the HTML ([below](#your-own-layout)) |

A phone's status bar takes the colour of the top of its screenshot, so it reads as part of the app. Address bars show the page's URL with the product's name in bold. Local and private addresses never appear in a shot.

### Backdrops

`night`, `slate` and `paper`, or your own: `{ background, dots, glow, glowAt, chrome }`. Each project can set its own `glow` colours, so every card has its own light.

| `night` | `slate` | `paper` |
|---|---|---|
| ![Two browser windows on a near-black backdrop with a green glow.](docs/theme-night.webp) | ![The same windows on a blue-grey backdrop.](docs/theme-slate.webp) | ![The same windows, with light frames, on a warm off-white backdrop.](docs/theme-paper.webp) |

## Commands

| Command | What it does |
|---|---|
| `shipshot shots [projects…]` | Capture the sources, then frame them into the finished shots |
| `shipshot capture [projects…] [--only <shot>]` | Only capture the sources |
| `shipshot compose [projects…] [--html]` | Only frame them, from the sources already there |
| `shipshot check [projects…] [--json]` | What changed in each project's repository since it was last checked |
| `shipshot mark <projects…> \| --all` | Record projects as checked today |
| `shipshot new [--since <date> \| --all] [--json]` | Your public repositories pushed since the oldest check that aren't in the config yet |
| `shipshot list [--json]` | The projects, their layouts and shots |
| `shipshot init [--force]` | Start a config, and install the Claude Code skill |

With no projects named, a command works on all of them. `--config <file>` points at a config other than `./shipshot.config.js`.

## Configuration

### The config

| Key | Default | |
|---|---|---|
| `projects` | | The projects, by id. The id names the output file. |
| `out` | `shots` | Where the finished shots go: `<out>/<id>.webp` |
| `sources` | `shots/sources` | Where source screenshots go, a folder per project. Commit them, so you can re-frame a shot without retaking it. |
| `size` | `[1600, 1000]` | A finished shot's size in CSS pixels |
| `pixelRatio` | `1` | Device pixels per CSS pixel of a finished shot |
| `format` | `webp` | `webp`, `png` or `jpeg` |
| `quality` | `88` | WebP and JPEG quality |
| `sourceFormat` | `webp` | `webp` (at quality 92) or `png` |
| `theme` | `night` | A built-in backdrop's name, or your own |
| `font` | Inter | A `.woff2` file for address and title bars |
| `content` | | Where each project's write-up lives; `{id}` is the project's id |
| `owner` | | Your GitHub account, for `shipshot new` |
| `ignore` | | Repositories `shipshot new` shouldn't suggest: `'you/dotfiles'`, `'you/old-*'` |

### A project

| Key | |
|---|---|
| `shots` | The screenshots in the shot, in frame order |
| `layout` | A built-in layout's name, or a function. One shot defaults to `browser`. |
| `url` | The live site. Shots can give a `path` on it. |
| `repo` | The GitHub repository, `owner/name` or a URL, for `check` |
| `title` | The project's name |
| `glow`, `glowAt` | This project's glow colours and where they sit |
| `size`, `theme`, `out`, `content` | This project's own, instead of the config's. `content: false` means no write-up. |
| `notes` | What anyone retaking the shot should know: "the frame is staged by hand", say. `/refresh-projects` follows them. |

A project with no `shots` has no shot, but its repository is still checked: right for a compact card or a list entry.

### A shot

Each shot has one source:

| Source | |
|---|---|
| `url` | A page to capture |
| `path` | A page on the project's `url` |
| `download` | An image to download: a screenshot in the project's repository, say |
| `file` | A screenshot you took yourself. shipshot frames it but can't retake it. |

Captures take these options:

| Option | |
|---|---|
| `viewport` | `[width, height]` in CSS pixels. Default `[1280, 800]`, or `[390, 844]` with `mobile`. |
| `device` | A Playwright device, such as `'iPhone 15'` or `'Pixel 7'`. Its whole screen is captured. |
| `mobile`, `scale` | A phone browser; the device pixel ratio (default 2, or 3 on mobile) |
| `colorScheme`, `reducedMotion`, `locale` | As in Playwright |
| `storage` | `{ local, session }`: set before the page loads, to skip a welcome screen or load sample data. Objects are stored as JSON. |
| `css`, `hide` | CSS to add; selectors to hide |
| `prepare` | `async (page) => { … }`: click, type, scroll or play before the screenshot |
| `waitFor`, `wait` | A selector to wait for; milliseconds to wait after that |
| `waitUntil`, `timeout` | When navigation counts as done (default `networkidle`); the timeout |
| `fullPage`, `clip` | The whole scrolling page; or just part of it |
| `webgl` | Software WebGL, so 3D pages render the same with or without a GPU |

Every capture hides the text caret, focus rings and scrollbars.

These options change how a shot is framed:

| Option | |
|---|---|
| `frame` | `'window'` or `'browser'`: swap the kind of window in a two-window layout |
| `address` | The address bar's text, or `false` for none |
| `title`, `icon`, `style` | App windows: the title, an icon, and `'windows'` or `'mac'` controls |
| `bar`, `ink`, `time`, `crop` | Phones: the status bar's colours and clock; a shorter screen |
| `position`, `filter` | The screenshot's CSS `object-position` and `filter` |

### Your own layout

A layout can be a function that returns the HTML for the canvas. It gets the canvas size, the shots by name (each with `src`, `width`, `height`, `address` and the rest) and the frame builders, in canvas pixels:

```js
layout: ({ shots, browser, phone }) =>
  browser({ x: 340, y: 110, w: 1180, h: 740, src: shots.home.src, address: shots.home.address }) +
  phone({ x: 90, y: 200, w: 300, h: 660, src: shots.phone.src, bar: shots.phone.bar, ink: shots.phone.ink, z: 2 }),
```

The function can return any HTML, such as an illustration for work you can't show.

## Keeping write-ups current

`shipshot check` compares each project's repository with the record of its last check. It reports the new commits, the latest of them, a new release and a changed live site:

```
my-app        2026-11-02   4 new commits · release v1.3.0
                           3f9c2a1 Add dark mode
my-game       2026-11-02   up to date
client-work   never        no repository to check

1 to look at. Checks are recorded in .shipshot/state.json.
```

`shipshot new` lists your public repositories that no project covers, skipping forks, archived repositories and those in `ignore`. It suggests only those pushed since the oldest check in `.shipshot/state.json`, so years-old experiments stay out of the way. `--since 2026-06-01` picks another date, and `--all` lists them all, as it does before the first check.

Once a project's write-up is current, `shipshot mark <project>` records its repository's commit, release and site in `.shipshot/state.json`. Commit that file, and the history of every refresh stays with the site.

GitHub's public API needs no token, but without one it allows 60 requests an hour. A check takes about four per project. shipshot uses `GITHUB_TOKEN`, `GH_TOKEN` or the `gh` CLI's sign-in if there is one.

When the API refuses a repository (rate limited, or a proxy that only lets some repositories through), `check` and `mark` read it with git, which needs no token for a public repository. `check` compares its head commit with the recorded one and lists the new commits, from a clone of the commits alone. `mark` records that commit. Git can't see releases, the live site or archiving, so those stay as last recorded, and the report says `read with git` (`"via": "git"` in `--json`). Set `SHIPSHOT_GIT` to use another git.

Behind a proxy (`HTTPS_PROXY`, as in Claude Code cloud sessions), Node's `fetch` only uses it with `NODE_USE_ENV_PROXY=1`. On Node 22.21 or later, `check`, `mark` and `new` set that themselves; set `NODE_USE_ENV_PROXY=0` to stop them. On older Node the API calls go direct, and the git fallback does the rest.

## With Claude Code

`shipshot init` installs the `refresh-projects` skill in `.claude/skills/`:

```
/refresh-projects                     refresh every project the check flags
/refresh-projects reddit-listener     just this one
/refresh-projects new                 also look for projects to add
```

Claude checks what changed, clones each changed repository and reads its README, releases and recent commits. It updates the write-up and retakes and looks at the shots. Then it runs the site's own checks, marks the projects and opens a pull request.

The skill sets limits. Claude states only what a repository or live site shows, keeps your voice, follows each project's `notes` and never copies a secret into the site. It adds a new project only once you confirm it, and never merges its own pull request. To refresh on a schedule, a monthly scheduled task in Claude Code on the web can run `/refresh-projects` and leave a pull request for you.

## How it works

- Each capture runs in a fresh browser context with its own viewport, device and storage, so shots don't leak state into each other.
- Each finished shot is an HTML page: the backdrop, the frames, and the sources inlined as data URLs. Chromium renders it, and Chromium's own encoders write the WebP, PNG or JPEG. shipshot needs no image library and nothing native. Its only dependency is the Inter font. `--html` keeps each page, so you can inspect it.
- Framing uses only the sources and the config, with the fonts embedded, so a shot looks the same on any machine.

## In use

[jon.dev](https://jonathanjiwu.github.io/jon.dev/), the author's portfolio, makes every project card's shot with shipshot. [Its config](https://github.com/JonathanJiWu/jon.dev/blob/main/shipshot.config.js) is a fuller example, with:

- pages captured with seeded storage and scripted clicks
- a 3D page rendered with software WebGL
- screenshots downloaded from a game's repository
- a custom layout that draws an illustration

The pictures in this README come from [`examples/`](examples/shipshot.config.js): `npm run gallery`.

## License

MIT
