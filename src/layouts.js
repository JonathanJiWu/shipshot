import * as frames from './frames.js';

/**
 * Built-in layouts. Each is drawn on a 1600×1000 stage, which is then scaled to fit the
 * output size and centred on the backdrop, so the frames keep their proportions at any size.
 * A project's shots fill the layout's frames in the order the shots are listed.
 */
export const STAGE = { width: 1600, height: 1000 };

const PHONE_RATIO = 2.2; // screen height / width, status bar included

/** A single window fitted to its source's shape, centred. */
function single(kind) {
  return ([a]) => {
    const bar = kind === 'browser' ? frames.BAR.browser : frames.BAR.desktop;
    const aspect = clamp(a.width / a.height, 1.2, 2.4);
    let w = 1300;
    let h = w / aspect;
    if (h + bar > 800) {
      h = 800 - bar;
      w = h * aspect;
    }
    return [{ kind, a, x: (STAGE.width - w) / 2, y: (STAGE.height - h - bar) / 2, w, h }];
  };
}

export const presets = {
  /** One browser window. */
  browser: { shots: [1, 1], place: single('browser') },
  /** One desktop app window. */
  window: { shots: [1, 1], place: single('desktop') },
  /** A browser window with a phone in front of its right edge: the same product on both. */
  'browser-phone': {
    shots: [2, 2],
    place: ([a, b]) => [
      { kind: 'browser', a, x: 64, y: 86, w: 1120, h: 700 },
      { kind: 'phone', a: b, x: 1150, y: 170, w: 318, h: 700 },
    ],
  },
  /** Two browser windows, the second overlapping the first: a page and what it leads to. */
  overlap: {
    shots: [2, 2],
    place: ([a, b]) => [
      { kind: 'browser', a, x: 64, y: 58, w: 960, h: 690 },
      { kind: 'browser', a: b, x: 476, y: 268, w: 1060, h: 662 },
    ],
  },
  /** Two desktop app windows, the second overlapping the first. */
  windows: {
    shots: [2, 2],
    place: ([a, b]) => [
      { kind: 'desktop', a, x: 64, y: 56, w: 1010, h: 568 },
      { kind: 'desktop', a: b, x: 520, y: 354, w: 1016, h: 572 },
    ],
  },
  /** One phone, centred. */
  phone: {
    shots: [1, 1],
    place: ([a]) => {
      const w = 380;
      const h = w * PHONE_RATIO;
      return [{ kind: 'phone', a, x: (STAGE.width - w - 22) / 2, y: (STAGE.height - h - 22) / 2, w, h }];
    },
  },
  /** Two or three phones side by side, the middle (or second) one raised. */
  phones: {
    shots: [2, 3],
    place: (list) => {
      const w = list.length === 3 ? 330 : 350;
      const h = w * PHONE_RATIO;
      const gap = list.length === 3 ? 70 : 90;
      const outer = w + 22;
      const total = list.length * outer + (list.length - 1) * gap;
      const x0 = (STAGE.width - total) / 2;
      const top = (STAGE.height - (h + 22)) / 2;
      return list.map((a, i) => {
        const raised = list.length === 3 ? i === 1 : i === 0;
        return { kind: 'phone', a, x: x0 + i * (outer + gap), y: top + (raised ? -20 : 20), w, h };
      });
    },
  },
};

/** The HTML of a frame for a placed shot. A shot's `frame` swaps a browser for an app window, or back. */
export function frameHtml({ kind, a, x, y, w, h }, z) {
  const common = { x, y, w, h, z, src: a.src, position: a.position, filter: a.filter };
  if (kind !== 'phone' && a.frame) kind = a.frame === 'window' ? 'desktop' : 'browser';
  if (kind === 'browser') return frames.browser({ ...common, address: a.address });
  if (kind === 'desktop') return frames.desktop({ ...common, title: a.title, icon: a.icon, style: a.style });
  return frames.phone({ ...common, h: a.crop ?? h, bar: a.bar, ink: a.ink, time: a.time });
}

/**
 * The body of the page: the preset's frames on a scaled stage, or a custom layout's own HTML.
 * `shots` are the project's shots, resolved: { name, src, width, height, address, ... }.
 */
export function layoutBody(layout, shots, size) {
  if (typeof layout === 'function') {
    return layout({
      width: size.width,
      height: size.height,
      shots: Object.fromEntries(shots.map((s) => [s.name, s])),
      browser: frames.browser,
      phone: frames.phone,
      desktop: frames.desktop,
    });
  }
  const preset = presets[layout];
  const placed = preset.place(shots);
  const scale = Math.min(size.width / STAGE.width, size.height / STAGE.height);
  const left = (size.width - STAGE.width * scale) / 2;
  const top = (size.height - STAGE.height * scale) / 2;
  const html = placed.map((p, i) => frameHtml(p, i + 1)).join('');
  return `<div style="position:absolute;left:${left}px;top:${top}px;width:${STAGE.width}px;height:${STAGE.height}px;transform:scale(${scale});transform-origin:0 0">${html}</div>`;
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}
