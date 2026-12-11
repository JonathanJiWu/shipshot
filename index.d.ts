// Types for shipshot.config.js. Use them with `defineConfig`, or with a JSDoc annotation:
//
//   /** @type {import('shipshot').Config} */
//   export default { ... };

// @ts-ignore: Playwright is an optional peer dependency. Without it these are `any`.
import type { BrowserContext, Page } from 'playwright';

/** The built-in layouts. A project's shots fill a layout's frames in the order they're listed. */
export type LayoutName =
  /** One browser window, shaped to its shot. 1 shot. */
  | 'browser'
  /** One app window, shaped to its shot: a game, a desktop app. 1 shot. */
  | 'window'
  /** A browser window with a phone in front of its right edge. 2 shots: the page, then the phone. */
  | 'browser-phone'
  /** Two browser windows, the second overlapping the first. 2 shots. */
  | 'overlap'
  /** Two app windows, the second overlapping the first. 2 shots. */
  | 'windows'
  /** One phone, centred. 1 shot. */
  | 'phone'
  /** Two or three phones side by side. 2 or 3 shots. */
  | 'phones';

export type ThemeName = 'night' | 'slate' | 'paper';

/** A backdrop for the shots. */
export interface Theme {
  /** CSS background of the canvas, under the glows. */
  background: string;
  /** Colour of the faint dot grid. */
  dots: string;
  /** Two glow colours: [main, secondary]. */
  glow: [string, string];
  /** Where the glows sit, as CSS positions: ['28% 18%', '86% 92%']. */
  glowAt: [string, string];
  /** Window frames to match the backdrop. */
  chrome: 'dark' | 'light';
}

export interface Config {
  /** Where finished shots go, one per project: `<out>/<project>.<format>`. Default `shots`. */
  out?: string;
  /** Where source screenshots go, a folder per project. Default `shots/sources`. */
  sources?: string;
  /** Size of a finished shot in CSS pixels. Default [1600, 1000]. */
  size?: [width: number, height: number] | { width: number; height: number };
  /** Device pixels per CSS pixel of a finished shot. Default 1. */
  pixelRatio?: number;
  /** Format of the finished shots. Default 'webp'. */
  format?: 'webp' | 'png' | 'jpeg';
  /** Quality of WebP and JPEG shots, 1 to 100. Default 88. */
  quality?: number;
  /** Format of the source screenshots. Default 'webp' (at quality 92). */
  sourceFormat?: 'webp' | 'png';
  /** A built-in backdrop, or your own (missing keys come from 'night'). Default 'night'. */
  theme?: ThemeName | Partial<Theme>;
  /** A .woff2 file for the address bars and title bars. Default: Inter. */
  font?: string;
  /** Each project's write-up, for /refresh-projects: '{id}' is replaced by the project's id. */
  content?: string;
  /** Your GitHub account, for `shipshot new`. */
  owner?: string;
  /** Repositories `shipshot new` shouldn't suggest, as 'owner/name'; * matches anything. */
  ignore?: string[];
  /** The projects, by id. The id names the output file. */
  projects: Record<string, Project>;
}

export interface Project {
  /** The project's name. Default: its id. */
  title?: string;
  /** Its GitHub repository, 'owner/name' or a URL, for `shipshot check`. */
  repo?: string;
  /** Its live site. Shots can give a `path` on it, and the address bar shows it. */
  url?: string;
  /** A built-in layout, or a function that returns the HTML. Default 'browser' for one shot. A project with no shots and no layout has no shot: only its repository is checked. */
  layout?: LayoutName | Layout;
  /** The screenshots in the shot, in frame order. */
  shots?: Record<string, Shot>;
  /** This project's shot size, instead of the config's: [1200, 630] for a social card, say. */
  size?: [width: number, height: number] | { width: number; height: number };
  /** A backdrop for this project alone. */
  theme?: ThemeName | Partial<Theme>;
  /** This project's glow: one colour, or [main, secondary]. */
  glow?: string | [string, string?];
  /** Where its glows sit. */
  glowAt?: string | [string, string?];
  /** Anything a person or Claude should know before retaking the shot. */
  notes?: string;
  /** This project's output file, instead of `<out>/<id>.<format>`. */
  out?: string;
  /** This project's write-up, instead of the config's `content` pattern. false for none. */
  content?: string | false;
}

/** How a screenshot is framed. */
export interface Framing {
  /** In a two-window layout, the kind of window: a browser or an app window. */
  frame?: 'browser' | 'window';
  /** Browser windows: the address bar's text (HTML), or false for none. Default (or null): from the URL. */
  address?: string | false | null;
  /** App windows: the title bar's text. */
  title?: string;
  /** App windows: an icon file for the title bar. */
  icon?: string;
  /** App windows: Windows-style controls, or macOS-style. Default 'windows'. */
  style?: 'windows' | 'mac';
  /** Phones: the status bar's colour. Default: the colour along the top of the screenshot. */
  bar?: string;
  /** Phones: the status bar's text and icon colour. Default: one that reads on `bar`. */
  ink?: string;
  /** Phones: the clock. Default '9:41'. */
  time?: string;
  /** Phones: the screen's height, when the screenshot should show less than the frame holds. */
  crop?: number;
  /** CSS object-position of the screenshot in its frame. Default: top. */
  position?: string;
  /** CSS filter on the screenshot, e.g. 'brightness(1.1)'. */
  filter?: string;
}

/** How a live page is captured. */
export interface Capture {
  /** The browser's viewport in CSS pixels. Default 1280×800, or 390×844 when `mobile`. */
  viewport?: [width: number, height: number] | { width: number; height: number };
  /** A Playwright device name, such as 'iPhone 15' or 'Pixel 7'. Its whole screen is captured. */
  device?: string;
  /** Device pixel ratio. Default 2, or 3 when `mobile`. */
  scale?: number;
  /** A phone browser: touch, mobile viewport rules. */
  mobile?: boolean;
  colorScheme?: 'light' | 'dark' | 'no-preference';
  reducedMotion?: 'reduce' | 'no-preference';
  /** Default 'en-US'. */
  locale?: string;
  /** Put into localStorage and sessionStorage before the page loads. Objects are stored as JSON. */
  storage?: { local?: Record<string, unknown>; session?: Record<string, unknown> };
  /** CSS added to the page before the screenshot. */
  css?: string;
  /** Selectors to hide (visibility: hidden) before the screenshot. */
  hide?: string | string[];
  /** Get the page ready: click, type, scroll, play. Runs after load and `css`. */
  prepare?: (page: Page, info: { context: BrowserContext; url: string }) => unknown;
  /** Wait for this selector to be visible. */
  waitFor?: string;
  /** Then wait this many milliseconds. */
  wait?: number;
  /** When navigation counts as done. Default 'networkidle'. */
  waitUntil?: 'load' | 'domcontentloaded' | 'networkidle' | 'commit';
  /** Navigation and `waitFor` timeout in milliseconds. Default 60000. */
  timeout?: number;
  /** The whole scrolling page, not just the viewport. */
  fullPage?: boolean;
  /** Only this part of the page. */
  clip?: { x: number; y: number; width: number; height: number };
  /** Software WebGL (SwiftShader), for 3D pages: they render the same with or without a GPU. */
  webgl?: boolean;
}

/**
 * One screenshot: a live page (`url`, or `path` on the project's url), an image to download
 * (`download`), or a file you provide (`file`).
 */
export type Shot =
  | (Framing & Capture & { url: string; path?: never; file?: never; download?: never })
  | (Framing & Capture & { path: string; url?: never; file?: never; download?: never })
  | (Framing & { download: string; url?: never; path?: never; file?: never })
  | (Framing & { file: string; url?: never; path?: never; download?: never });

/** A shot as a layout gets it: the source image inline, with its size. */
export interface ResolvedShot extends Omit<Framing, 'address' | 'icon'> {
  name: string;
  /** The image, as a data: URL. */
  src: string;
  width: number;
  height: number;
  /** The address bar's HTML, or null. */
  address: string | null;
  /** The icon, as a data: URL, or null. */
  icon: string | null;
  bar: string;
  ink: string;
  [key: string]: unknown;
}

/** A frame's outer box on the canvas: `h` is the content's height, below the frame's own bar. */
export interface FrameBox {
  x: number;
  y: number;
  w: number;
  h: number;
  src: string;
  z?: number;
  position?: string;
  filter?: string;
}

export interface LayoutContext {
  /** The canvas size, in CSS pixels. */
  width: number;
  height: number;
  /** The project's shots, by name. */
  shots: Record<string, ResolvedShot>;
  /** A browser window's HTML. */
  browser(box: FrameBox & { address?: string | null }): string;
  /** A phone's HTML. `w` is the screen's width, `h` its height with the status bar. */
  phone(box: FrameBox & { bar?: string; ink?: string; time?: string }): string;
  /** An app window's HTML. */
  desktop(box: FrameBox & { title?: string; icon?: string | null; style?: 'windows' | 'mac' }): string;
}

/** A layout of your own: the HTML of the canvas's contents, over the theme's backdrop. */
export type Layout = (context: LayoutContext) => string | Promise<string>;

/** A config with its defaults filled in and its paths made absolute. */
export interface LoadedConfig {
  root: string;
  file: string;
  out: string;
  sources: string;
  size: { width: number; height: number };
  pixelRatio: number;
  format: 'webp' | 'png' | 'jpeg';
  quality: number;
  sourceFormat: 'webp' | 'png';
  theme: ThemeName | Partial<Theme>;
  font: string | undefined;
  content: string | null;
  owner: string | null;
  ignore: string[];
  projects: LoadedProject[];
}

export interface LoadedProject {
  id: string;
  title: string;
  repo: string | null;
  url: string | null;
  /** null: no shot, only the repository is checked. */
  layout: LayoutName | Layout | null;
  size: { width: number; height: number };
  theme: ThemeName | Partial<Theme> | null;
  shots: Array<Shot & { name: string; kind: 'capture' | 'file' | 'download'; url: string | null; hide: string[] }>;
  glow?: Project['glow'];
  glowAt?: Project['glowAt'];
  notes: string | null;
  out: string | null;
  content: string | null;
}

/** Returns the config as it is: it's here for your editor's hints. */
export function defineConfig(config: Config): Config;
/** Load and check a config: `file`, or shipshot.config.js in `cwd`. */
export function loadConfig(options?: { cwd?: string; file?: string }): Promise<LoadedConfig>;
/** Check a config object and fill in its defaults. Relative paths are resolved against `root`. */
export function normalize(config: Config, root: string, file?: string): LoadedConfig;
/** The built-in layouts: how many shots each takes, and where it puts them on its 1600×1000 stage. */
export const presets: Record<LayoutName, { shots: [min: number, max: number]; place: (shots: ResolvedShot[]) => unknown[] }>;
/** The built-in backdrops. */
export const themes: Record<ThemeName, Theme>;
/** The address bar's HTML for a URL, with the product's name in bold; null for local addresses. */
export function addressFor(url: string): string | null;
