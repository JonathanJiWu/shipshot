import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contextOptions, downloadShot } from '../src/capture.js';

const devices = {
  'Phone X': { viewport: { width: 393, height: 659 }, screen: { width: 393, height: 852 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: 'PhoneX' },
};

test('a desktop page by default', () => {
  const o = contextOptions({});
  assert.deepEqual(o.viewport, { width: 1280, height: 800 });
  assert.equal(o.deviceScaleFactor, 2);
  assert.equal(o.isMobile, false);
  assert.equal(o.hasTouch, false);
  assert.equal(o.locale, 'en-US');
});

test('a mobile page gets a phone-sized viewport at 3x', () => {
  const o = contextOptions({ mobile: true });
  assert.deepEqual(o.viewport, { width: 390, height: 844 });
  assert.equal(o.deviceScaleFactor, 3);
  assert.equal(o.hasTouch, true);
});

test('a device captures its whole screen, not what its browser toolbars leave', () => {
  const o = contextOptions({ device: 'Phone X' }, devices);
  assert.deepEqual(o.viewport, { width: 393, height: 852 });
  assert.equal(o.userAgent, 'PhoneX');
  assert.equal(o.isMobile, true);
  const own = contextOptions({ device: 'Phone X', viewport: { width: 400, height: 800 }, scale: 2, colorScheme: 'dark' }, devices);
  assert.deepEqual(own.viewport, { width: 400, height: 800 });
  assert.equal(own.deviceScaleFactor, 2);
  assert.equal(own.colorScheme, 'dark');
});

test('an unknown device is a clear error', () => {
  assert.throws(() => contextOptions({ device: 'Phone Y' }, devices), /Unknown device "Phone Y"/);
});

test('downloadShot takes images and nothing else', async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  const ok = async () => new Response(png, { headers: { 'content-type': 'image/png' } });
  assert.deepEqual(await downloadShot({ download: 'https://x.dev/a.png' }, ok), png);
  const html = async () => new Response('<html>', { headers: { 'content-type': 'text/html' } });
  await assert.rejects(downloadShot({ download: 'https://x.dev/a.png' }, html), /isn't an image \(text\/html\)/);
  const missing = async () => new Response('', { status: 404 });
  await assert.rejects(downloadShot({ download: 'https://x.dev/a.png' }, missing), /answered 404/);
});
