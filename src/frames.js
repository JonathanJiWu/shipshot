import { esc } from './util.js';

/**
 * Window frames, as absolutely positioned HTML on the canvas. Every builder takes the frame's
 * outer box (x, y, w) and the height of its content area (h), so a source's aspect ratio
 * decides the shape: the frame adds its own bar on top.
 */

export const BAR = { browser: 46, desktop: 38, status: 44 };

const CHROME = {
  dark: {
    win: '#101412',
    ring: 'rgb(255 255 255 / 0.09)',
    bar: 'linear-gradient(#272d2a, #1f2522)',
    barLine: 'rgb(0 0 0 / 0.55)',
    pill: '#131816',
    pillLine: 'rgb(255 255 255 / 0.05)',
    pillText: '#c4d0c9',
    pillBold: '#eef4f0',
    lock: '#8fa398',
    deskBar: 'linear-gradient(#20262a, #1a1f22)',
    deskText: '#d7dee2',
    deskCtl: '#aeb8bd',
    shadow: '0 36px 90px rgb(0 0 0 / 0.62), 0 12px 30px rgb(0 0 0 / 0.4)',
    phoneBody: 'linear-gradient(145deg, #2a302d, #0d100e 35%, #0b0d0c)',
    phoneRim: '#3a423e',
  },
  light: {
    win: '#ffffff',
    ring: 'rgb(0 0 0 / 0.10)',
    bar: 'linear-gradient(#f4f4f2, #e9e9e6)',
    barLine: 'rgb(0 0 0 / 0.12)',
    pill: '#ffffff',
    pillLine: 'rgb(0 0 0 / 0.08)',
    pillText: '#5b5f63',
    pillBold: '#15181a',
    lock: '#8a8f94',
    deskBar: 'linear-gradient(#f6f6f4, #ececea)',
    deskText: '#2b2f33',
    deskCtl: '#5b5f63',
    shadow: '0 30px 80px rgb(40 30 10 / 0.22), 0 10px 24px rgb(40 30 10 / 0.14)',
    phoneBody: 'linear-gradient(145deg, #3a3d3f, #16181a 35%, #101213)',
    phoneRim: '#55595c',
  },
};

/** The page's stylesheet: backdrop, frames and the font. */
export function css({ width, height, theme, font }) {
  const c = CHROME[theme.chrome] ?? CHROME.dark;
  return `
@font-face { font-family: Shot; src: url(${font}); font-weight: 100 900; }
* { box-sizing: border-box; }
html, body { margin: 0; width: ${width}px; height: ${height}px; overflow: hidden; }
body {
  position: relative;
  font-family: Shot, system-ui, sans-serif;
  background:
    radial-gradient(${Math.round(width * 0.5625)}px ${Math.round(height * 0.64)}px at ${theme.glowAt[0]}, ${theme.glow[0]}, transparent 70%),
    radial-gradient(${Math.round(width * 0.5)}px ${Math.round(height * 0.6)}px at ${theme.glowAt[1]}, ${theme.glow[1]}, transparent 70%),
    ${theme.background};
}
body::before {
  content: ''; position: absolute; inset: 0;
  background-image: radial-gradient(${theme.dots} 1.1px, transparent 1.4px);
  background-size: 26px 26px;
  -webkit-mask-image: radial-gradient(ellipse at 50% 45%, #000 30%, transparent 80%);
}
.win {
  position: absolute; overflow: hidden; border-radius: 14px; background: ${c.win};
  box-shadow: 0 0 0 1px ${c.ring}, ${c.shadow};
}
.bar {
  position: relative; height: ${BAR.browser}px; display: flex; align-items: center; padding: 0 18px;
  background: ${c.bar}; border-bottom: 1px solid ${c.barLine};
}
.dots { display: flex; gap: 8px; }
.dots i { width: 13px; height: 13px; border-radius: 50%; background: #ff5f57; }
.dots i:nth-child(2) { background: #febc2e; }
.dots i:nth-child(3) { background: #28c840; }
.url {
  position: absolute; left: 50%; transform: translateX(-50%); max-width: 70%;
  height: 28px; padding: 0 22px 0 16px; border-radius: 8px; background: ${c.pill}; border: 1px solid ${c.pillLine};
  display: flex; align-items: center; gap: 9px; white-space: nowrap; overflow: hidden;
  color: ${c.pillText}; font: 500 14.5px/1 Shot, system-ui, sans-serif; letter-spacing: 0.01em;
}
.url svg { flex: none; width: 12px; height: 12px; fill: ${c.lock}; }
.url span { overflow: hidden; text-overflow: ellipsis; }
.url b { color: ${c.pillBold}; font-weight: 500; }
.bar.desk { height: ${BAR.desktop}px; padding: 0 0 0 14px; background: ${c.deskBar}; }
.desk .title { display: flex; align-items: center; gap: 10px; color: ${c.deskText}; font: 500 14px/1 Shot, system-ui, sans-serif; white-space: nowrap; }
.desk .title img { width: 18px; height: 18px; border-radius: 4px; }
.desk .ctl { margin-left: auto; display: flex; height: 100%; }
.desk .ctl span { width: 50px; display: grid; place-items: center; color: ${c.deskCtl}; font: 400 15px/1 Shot, system-ui, sans-serif; }
.desk.mac { padding: 0 14px; }
.desk.mac .title { position: absolute; left: 50%; transform: translateX(-50%); }
.view { position: relative; overflow: hidden; }
.view img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: top left; }
.phone {
  position: absolute; padding: 11px; border-radius: 54px; background: ${c.phoneBody};
  box-shadow: 0 0 0 1.5px ${c.phoneRim}, 0 0 0 4px #0b0d0c, 0 40px 90px rgb(0 0 0 / 0.55), 0 14px 30px rgb(0 0 0 / 0.35);
}
.phone .screen { position: relative; overflow: hidden; border-radius: 43px; background: #000; }
.phone .status {
  height: ${BAR.status}px; display: flex; align-items: center; justify-content: space-between; padding: 6px 30px 0 36px;
  font: 600 15px/1 Shot, system-ui, sans-serif;
}
.phone .status .icons { display: flex; gap: 6px; align-items: center; }
.phone .status svg { height: 11px; width: auto; }
.phone .pv { overflow: hidden; }
.phone .pv img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: top center; }
.phone .island { position: absolute; top: 11px; left: 50%; width: 31%; height: 27px; transform: translateX(-50%); border-radius: 20px; background: #000; }
`;
}

const lock =
  '<svg viewBox="0 0 12 12"><path d="M3 5V3.6a3 3 0 0 1 6 0V5h.6c.5 0 .9.4.9.9v4.7c0 .5-.4.9-.9.9H2.4a.9.9 0 0 1-.9-.9V5.9c0-.5.4-.9.9-.9H3Zm1.4 0h3.2V3.6a1.6 1.6 0 0 0-3.2 0V5Z"/></svg>';

const box = (x, y, w, z) => `left:${round(x)}px;top:${round(y)}px;width:${round(w)}px;z-index:${z ?? 1}`;
const round = (n) => Math.round(n * 100) / 100;

/** The image inside a frame. `position` and `filter` are CSS values. */
function image(src, { position, filter } = {}) {
  const style = [position && `object-position:${position}`, filter && `filter:${filter}`].filter(Boolean).join(';');
  return `<img src="${src}" alt=""${style ? ` style="${esc(style)}"` : ''}>`;
}

/**
 * A browser window. `address` is HTML (see addressFor) or null for no address bar text.
 */
export function browser({ x, y, w, h, src, address, z, position, filter }) {
  const url = address ? `<div class="url">${lock}<span>${address}</span></div>` : '';
  return `<div class="win" style="${box(x, y, w, z)}"><div class="bar"><div class="dots"><i></i><i></i><i></i></div>${url}</div><div class="view" style="height:${round(h)}px">${image(src, { position, filter })}</div></div>`;
}

/** A desktop app window: `style` 'windows' (title left, controls right) or 'mac'. */
export function desktop({ x, y, w, h, src, title = '', icon, style = 'windows', z, position, filter }) {
  const name = `<div class="title">${icon ? `<img src="${icon}" alt="">` : ''}${esc(title)}</div>`;
  const bar =
    style === 'mac'
      ? `<div class="bar desk mac"><div class="dots"><i></i><i></i><i></i></div>${name}</div>`
      : `<div class="bar desk">${name}<div class="ctl"><span>–</span><span>☐</span><span>✕</span></div></div>`;
  return `<div class="win" style="${box(x, y, w, z)};border-radius:${style === 'mac' ? 12 : 9}px">${bar}<div class="view" style="height:${round(h)}px">${image(src, { position, filter })}</div></div>`;
}

/**
 * A phone. `w` is the screen width; `h` the screen height (status bar included). The status
 * bar takes `bar` (the app's header colour, so it reads as part of the app) and `ink`.
 */
export function phone({ x, y, w, h, src, bar = '#000', ink = '#fff', z, time = '9:41', position, filter }) {
  ink = esc(ink);
  const sig = `<svg viewBox="0 0 18 12" fill="${ink}"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5.5" width="3" height="6.5" rx="1"/><rect x="10" y="3" width="3" height="9" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1"/></svg>`;
  const wifi = `<svg viewBox="0 0 16 12" fill="${ink}"><path d="M8 11.8 10.6 9a3.6 3.6 0 0 0-5.2 0L8 11.8Zm-4.3-4.6a6 6 0 0 1 8.6 0l1.6-1.7a8.4 8.4 0 0 0-11.8 0l1.6 1.7ZM.4 3.7a11 11 0 0 1 15.2 0L16 3.3V3A12.6 12.6 0 0 0 0 3v.3l.4.4Z"/></svg>`;
  const batt = `<svg viewBox="0 0 26 12"><rect x="0.5" y="0.5" width="22" height="11" rx="3" fill="none" stroke="${ink}" opacity="0.45"/><rect x="2.5" y="2.5" width="15" height="7" rx="1.6" fill="${ink}"/><rect x="23.6" y="4" width="1.8" height="4" rx="0.9" fill="${ink}" opacity="0.45"/></svg>`;
  const img = image(src, { position, filter });
  return `<div class="phone" style="${box(x, y, w + 22, z ?? 3)}"><div class="screen" style="height:${round(h)}px"><div class="status" style="background:${esc(bar)};color:${ink}"><span>${esc(time)}</span><span class="icons">${sig}${wifi}${batt}</span></div><div class="pv" style="height:${round(h - BAR.status)}px">${img}</div><div class="island"></div></div></div>`;
}
