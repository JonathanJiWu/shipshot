import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addressFor, esc, isLocalHost, kb, mediaType } from '../src/util.js';

test('addressFor bolds the project on github.io and gitlab.io', () => {
  assert.equal(addressFor('https://someone.github.io/my-app/'), 'someone.github.io/<b>my-app</b>');
  assert.equal(addressFor('https://someone.gitlab.io/tool/docs/'), 'someone.gitlab.io/<b>tool</b>/docs');
  assert.equal(addressFor('https://someone.github.io/'), '<b>someone.github.io</b>');
});

test('addressFor bolds the host on a domain of its own, without www', () => {
  assert.equal(addressFor('https://www.example.com/pricing'), '<b>example.com</b>/pricing');
  assert.equal(addressFor('https://app.example.dev/'), '<b>app.example.dev</b>');
});

test('addressFor drops index.html and shortens long paths', () => {
  assert.equal(
    addressFor('https://someone.github.io/app/digests/dg_123/listen/index.html'),
    'someone.github.io/<b>app</b>/digests/…/listen',
  );
  assert.equal(addressFor('https://example.com/a/b/c'), '<b>example.com</b>/a/b/c');
});

test('addressFor leaves out query and hash, and escapes what it shows', () => {
  assert.equal(addressFor('https://example.com/search?q=1#top'), '<b>example.com</b>/search');
  assert.equal(addressFor('https://example.com/<b>hi</b>'), '<b>example.com</b>/&lt;b&gt;hi&lt;/b&gt;');
  assert.equal(addressFor('https://example.com/caf%C3%A9'), '<b>example.com</b>/café');
});

test('addressFor gives null for local and non-web addresses', () => {
  for (const url of ['http://localhost:4321/', 'http://127.0.0.1:8080/x', 'http://192.168.1.20/', 'http://[::1]:3000/', 'file:///tmp/page.html', 'data:text/html,hi', 'not a url', '']) {
    assert.equal(addressFor(url), null, url);
  }
});

test('isLocalHost knows private ranges', () => {
  assert.ok(isLocalHost('172.16.0.1'));
  assert.ok(isLocalHost('172.31.255.1'));
  assert.ok(!isLocalHost('172.32.0.1'));
  assert.ok(isLocalHost('printer.local'));
  assert.ok(isLocalHost('app.localhost'));
  assert.ok(!isLocalHost('example.com'));
});

test('esc escapes HTML', () => {
  assert.equal(esc(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
});

test('mediaType and kb', () => {
  assert.equal(mediaType('a/b.WEBP'), 'image/webp');
  assert.equal(mediaType('font.woff2'), 'font/woff2');
  assert.equal(mediaType('x.bin'), 'application/octet-stream');
  assert.equal(kb(2048), '2 KB');
  assert.equal(kb(3 * 1024 * 1024), '3.0 MB');
});
