// Type tests for index.d.ts: `npm run typecheck`. Nothing here runs.
import { addressFor, defineConfig, loadConfig, normalize, presets, themes, type Config, type Layout } from 'shipshot';

const layout: Layout = ({ width, shots, browser, phone }) =>
  browser({ x: width / 5, y: 110, w: 1180, h: 740, src: shots.home.src, address: shots.home.address }) +
  phone({ x: 90, y: 200, w: 300, h: 660, src: shots.phone.src, bar: shots.phone.bar, ink: shots.phone.ink, z: 2 });

export const config: Config = defineConfig({
  theme: 'paper',
  ignore: ['me/dotfiles', 'me/old-*'],
  size: [1200, 630],
  projects: {
    web: {
      layout,
      shots: {
        home: {
          url: 'https://x.dev',
          viewport: [1280, 800],
          storage: { local: { seen: true } },
          hide: ['.banner'],
          prepare: async (page, { url }) => {
            await page.getByRole('button', { name: 'Start' }).click();
            await page.waitForURL(url);
          },
        },
        phone: { path: '/', device: 'iPhone 15', address: null },
      },
    },
    game: { layout: 'window', theme: { background: '#000', chrome: 'light' }, shots: { play: { file: 'x.png', title: 'Game', style: 'mac' } } },
    card: { size: { width: 800, height: 600 }, content: false, glow: 'red', shots: { d: { download: 'https://x.dev/a.png', frame: 'window' } } },
    library: { repo: 'me/library' },
  },
});

export const address: string | null = addressFor('https://x.dev');
export const count: number = presets.phones.shots[1] + themes.night.glow.length;

export async function loaded() {
  const c = await loadConfig({ cwd: '.' });
  const id: string = c.projects[0].id;
  const out: string | null = c.projects[0].out;
  const ignored: string[] = c.ignore;
  const width: number = c.projects[0].size.width;
  return [id, width, out, ignored, normalize(config, '/site').out];
}

export const wrong: Config[] = [
  // @ts-expect-error: a shot has one source
  { projects: { x: { shots: { s: { url: 'https://x.dev', file: 'x.png' } } } } },
  // @ts-expect-error: not a layout
  { projects: { x: { layout: 'carousel' } } },
  // @ts-expect-error: capture options don't apply to a file
  { projects: { x: { shots: { s: { file: 'x.png', viewport: [1, 2] } } } } },
  // @ts-expect-error: prepare gets a Playwright page
  { projects: { x: { shots: { s: { url: 'https://x.dev', prepare: (page) => page.clickk('x') } } } } },
];
