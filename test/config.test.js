import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { defineConfig, loadConfig, normalize } from '../src/config.js';
import { UserError } from '../src/util.js';
import { tempDir } from './helpers.js';

const root = '/site';
const one = (shots, extra = {}) => normalize({ projects: { app: { url: 'https://me.github.io/app', shots, ...extra } } }, root);

test('fills in the defaults', () => {
  const c = normalize({ projects: { app: { shots: { home: { url: 'https://example.com' } } } } }, root);
  assert.equal(c.out, join(root, 'shots'));
  assert.equal(c.sources, join(root, 'shots/sources'));
  assert.deepEqual(c.size, { width: 1600, height: 1000 });
  assert.equal(c.format, 'webp');
  assert.equal(c.quality, 88);
  assert.equal(c.theme, 'night');
  const [p] = c.projects;
  assert.equal(p.title, 'app');
  assert.equal(p.layout, 'browser');
  assert.equal(p.out, join(root, 'shots/app.webp'));
  assert.equal(p.content, null);
  assert.equal(p.shots[0].kind, 'capture');
  assert.equal(p.shots[0].url, 'https://example.com/');
  assert.deepEqual(p.shots[0].hide, []);
});

test('resolves paths against the project url', () => {
  const p = one({ home: { path: '/' }, doc: { path: 'docs/a.html' }, abs: { path: '/b' } }, { layout: 'phones' }).projects[0];
  assert.deepEqual(
    p.shots.map((s) => s.url),
    ['https://me.github.io/app/', 'https://me.github.io/app/docs/a.html', 'https://me.github.io/app/b'],
  );
});

test('reads sizes, viewports, hide and files', () => {
  const c = normalize(
    {
      size: [1200, 750],
      format: 'jpeg',
      out: '/abs/out',
      projects: {
        app: {
          layout: 'browser-phone',
          shots: {
            a: { url: 'https://x.dev', viewport: [1024, 640], hide: '.banner' },
            b: { file: 'shots/b.png', icon: 'icon.png' },
          },
        },
      },
    },
    root,
  );
  assert.deepEqual(c.size, { width: 1200, height: 750 });
  const [a, b] = c.projects[0].shots;
  assert.deepEqual(a.viewport, { width: 1024, height: 640 });
  assert.deepEqual(a.hide, ['.banner']);
  assert.equal(b.kind, 'file');
  assert.equal(b.file, join(root, 'shots/b.png'));
  assert.equal(b.icon, join(root, 'icon.png'));
  assert.equal(c.projects[0].out, '/abs/out/app.jpg');
});

test('normalizes repos and write-up paths', () => {
  const c = normalize(
    {
      content: 'src/content/{id}.md',
      projects: {
        a: { repo: 'https://github.com/me/a.git', shots: { s: { download: 'https://x.dev/a.png' } } },
        b: { repo: 'me/b', content: 'docs/b.mdx', shots: { s: { download: 'https://x.dev/b.png' } } },
        c: { content: false, shots: { s: { download: 'https://x.dev/c.png' } } },
      },
    },
    root,
  );
  assert.deepEqual(
    c.projects.map((p) => [p.repo, p.content]),
    [
      ['me/a', join(root, 'src/content/a.md')],
      ['me/b', join(root, 'docs/b.mdx')],
      [null, null],
    ],
  );
  assert.equal(c.projects[0].shots[0].kind, 'download');
});

test('a project can have a size of its own', () => {
  const c = normalize({ size: [1200, 750], projects: { a: { size: [1200, 630], shots: { s: { url: 'https://x.dev' } } }, b: { shots: { s: { url: 'https://x.dev' } } } } }, root);
  assert.deepEqual(
    c.projects.map((p) => p.size),
    [
      { width: 1200, height: 630 },
      { width: 1200, height: 750 },
    ],
  );
  assert.throws(() => normalize({ projects: { a: { size: [10, 10], shots: { s: { url: 'https://x.dev' } } } } }, root), /projects\["a"\]\.size must be \[width, height\]/);
});

test('a project can have a theme of its own', () => {
  const c = normalize({ projects: { a: { theme: 'paper', shots: { s: { url: 'https://x.dev' } } }, b: { shots: { s: { url: 'https://x.dev' } } } } }, root);
  assert.deepEqual(
    c.projects.map((p) => p.theme),
    ['paper', null],
  );
  assert.throws(() => normalize({ projects: { a: { theme: 'neon', shots: { s: { url: 'https://x.dev' } } } } }, root), /projects\["a"\]\.theme must be one of/);
});

test('a project with no shots is only checked, never shot', () => {
  const c = normalize({ projects: { lib: { repo: 'me/lib' }, app: { shots: { s: { url: 'https://x.dev' } } } } }, root);
  assert.equal(c.projects[0].layout, null);
  assert.equal(c.projects[0].out, null);
  assert.equal(c.projects[0].repo, 'me/lib');
  assert.throws(() => normalize({ projects: { lib: { layout: 'browser' } } }, root), /layout "browser" takes 1 shot, and 0 are listed/);
});

test('ignore takes owner/name patterns', () => {
  const c = normalize({ ignore: ['me/old', 'me/watchlist-*'], projects: { a: { repo: 'me/a' } } }, root);
  assert.deepEqual(c.ignore, ['me/old', 'me/watchlist-*']);
  assert.deepEqual(normalize({ projects: { a: { repo: 'me/a' } } }, root).ignore, []);
  assert.throws(() => normalize({ ignore: ['old'], projects: { a: { repo: 'me/a' } } }, root), /ignore\[0\]: give repositories as "owner\/name"/);
});

test('accepts a layout function with any number of shots', () => {
  const layout = () => '<p>hi</p>';
  const c = normalize({ projects: { art: { layout } } }, root);
  assert.equal(c.projects[0].layout, layout);
  assert.deepEqual(c.projects[0].shots, []);
});

test('reports every problem at once', () => {
  const raw = {
    size: [100, 100],
    format: 'gif',
    theme: 'neon',
    projects: {
      'bad id!': { shots: { a: { url: 'https://x.dev' } } },
      twoSources: { shots: { a: { url: 'https://x.dev', file: 'a.png' } } },
      noSource: { shots: { a: {} } },
      noUrl: { shots: { a: { path: '/' } } },
      badLayout: { layout: 'carousel', shots: { a: { url: 'https://x.dev' } } },
      tooMany: { layout: 'browser', shots: { a: { url: 'https://x.dev' }, b: { url: 'https://y.dev' } } },
      noLayout: { shots: { a: { url: 'https://x.dev' }, b: { url: 'https://y.dev' } } },
      badFrame: { shots: { a: { url: 'https://x.dev', frame: 'tablet' } } },
      badRepo: { repo: 'not a repo', shots: { a: { url: 'https://x.dev' } } },
    },
  };
  assert.throws(
    () => normalize(raw, root),
    (e) => {
      assert.ok(e instanceof UserError);
      for (const bit of [
        'size must be',
        'format must be one of webp, png, jpeg',
        'theme must be one of night, slate, paper',
        'projects["bad id!"]',
        'needs exactly one of url, path, file or download (it has url and file)',
        '(it has none)',
        `projects["noUrl"].shots.a.path needs the project's url`,
        '"carousel" isn\'t a layout',
        'layout "browser" takes 1 shot, and 2 are listed',
        'projects["noLayout"].layout is needed when a project has several shots',
        'frame must be "browser" or "window"',
        'give it as "owner/name"',
      ]) {
        assert.ok(e.message.includes(bit), `missing: ${bit}\n${e.message}`);
      }
      return true;
    },
  );
});

test('needs at least one project', () => {
  assert.throws(() => normalize({}, root), /projects must name at least one project/);
  assert.throws(() => normalize(null, root), /must export a config object/);
});

test('defineConfig returns its argument', () => {
  const raw = { projects: {} };
  assert.equal(defineConfig(raw), raw);
});

test('loadConfig finds shipshot.config.js and resolves against its folder', async (t) => {
  const dir = await tempDir(t);
  await writeFile(join(dir, 'shipshot.config.js'), `export default { out: 'img', projects: { a: { shots: { s: { url: 'https://x.dev' } } } } };`);
  const c = await loadConfig({ cwd: dir });
  assert.equal(c.root, dir);
  assert.equal(c.out, join(dir, 'img'));
  await assert.rejects(loadConfig({ cwd: join(dir, 'nowhere') }), /No shipshot.config.js here/);
  await assert.rejects(loadConfig({ cwd: dir, file: 'other.js' }), /No config at other.js/);
});

test('loadConfig reports a config that fails to load', async (t) => {
  const dir = await tempDir(t);
  await writeFile(join(dir, 'shipshot.config.js'), 'export default {');
  await assert.rejects(loadConfig({ cwd: dir }), (e) => e instanceof UserError && /Couldn't load/.test(e.message));
});
