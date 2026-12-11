// The images in shipshot's README, made by shipshot: npm run gallery
//
// The sources are screenshots of the author's own projects (https://jonathanjiwu.github.io/jon.dev/),
// taken with shipshot and kept here so the gallery can be re-rendered offline.
import { addressFor } from 'shipshot';

const GH = 'https://jonathanjiwu.github.io';
/** @param {string} name */
const src = (name) => `sources/${name}.webp`;

/** @type {import('shipshot').Config} */
export default {
  out: '../docs',
  size: [1200, 750],
  quality: 84,

  projects: {
    hero: {
      url: `${GH}/jon.dev/`,
      size: [1600, 1000],
      layout: 'browser-phone',
      glow: ['rgb(70 230 130 / 0.22)', 'rgb(70 230 130 / 0.14)'],
      glowAt: ['30% 12%', '86% 92%'],
      shots: {
        cockpit: { file: src('flight-cockpit'), filter: 'brightness(1.14) contrast(1.04)' },
        phone: { file: src('flight-phone') },
      },
    },

    browser: {
      url: `${GH}/Cyberpunk-2D77/`,
      glow: ['rgb(0 200 255 / 0.22)', 'rgb(255 140 60 / 0.16)'],
      glowAt: ['24% 12%', '84% 88%'],
      shots: { action: { file: src('cyberpunk-action') } },
    },

    window: {
      layout: 'window',
      glow: ['rgb(40 150 190 / 0.26)', 'rgb(220 70 60 / 0.14)'],
      glowAt: ['22% 14%', '82% 86%'],
      shots: { assault: { file: src('isles-assault'), title: 'Isles of Resistance' } },
    },

    'browser-phone': {
      url: `${GH}/novel_planner/`,
      layout: 'browser-phone',
      glow: ['rgb(120 160 120 / 0.20)', 'rgb(210 150 80 / 0.26)'],
      glowAt: ['24% 14%', '84% 70%'],
      shots: {
        overview: { file: src('novel-overview') },
        phone: { file: src('novel-phone') },
      },
    },

    overlap: {
      url: `${GH}/reddit-listener/`,
      layout: 'overlap',
      glow: ['rgb(40 150 130 / 0.30)', 'rgb(40 150 130 / 0.14)'],
      glowAt: ['18% 12%', '86% 92%'],
      shots: {
        home: { file: src('listener-home') },
        episode: { file: src('listener-episode'), address: addressFor(`${GH}/reddit-listener/digests/dg_5dir67kbii/listen/index.html`) },
      },
    },

    windows: {
      layout: 'windows',
      glow: ['rgb(40 150 190 / 0.26)', 'rgb(220 70 60 / 0.14)'],
      glowAt: ['22% 14%', '82% 86%'],
      shots: {
        menu: { file: src('isles-menu'), title: 'Isles of Resistance' },
        assault: { file: src('isles-assault'), title: 'Isles of Resistance' },
      },
    },

    phone: {
      layout: 'phone',
      glow: ['rgb(70 230 130 / 0.22)', 'rgb(70 230 130 / 0.14)'],
      shots: { read: { file: src('flight-phone') } },
    },

    phones: {
      layout: 'phones',
      glow: ['rgb(70 230 130 / 0.20)', 'rgb(210 150 80 / 0.24)'],
      glowAt: ['24% 14%', '80% 80%'],
      shots: {
        flight: { file: src('flight-phone') },
        novel: { file: src('novel-phone') },
      },
    },

    // The same shot on each built-in backdrop.
    ...Object.fromEntries(
      /** @type {const} */ (['night', 'slate', 'paper']).map((theme) => [
        `theme-${theme}`,
        /** @type {import('shipshot').Project} */ ({
          url: `${GH}/reddit-listener/`,
          layout: 'overlap',
          theme,
          shots: {
            home: { file: src('listener-home') },
            episode: { file: src('listener-episode'), address: addressFor(`${GH}/reddit-listener/digests/dg_5dir67kbii/listen/index.html`) },
          },
        }),
      ]),
    ),
  },
};
