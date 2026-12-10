'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {
  popupDisposition,
  browserUserAgent,
  isChallengeUrl,
  stripChallengeToken,
  isChallengeTitle
} = require('../app/services/inAppBrowser.cjs');

test('page-opened web URLs route to a browser tab below the tab limit', () => {
  assert.deepEqual(popupDisposition('https://example.com/watch?id=7', 2), {
    action: 'open-in-tab', target: 'https://example.com/watch?id=7', reason: null
  });
  assert.deepEqual(popupDisposition('example.com/watch', 2), {
    action: 'open-in-tab', target: 'https://example.com/watch', reason: null
  });
});

test('page-opened non-web URLs are denied', () => {
  for (const url of ['javascript:alert(1)', 'file:///C:/secret', 'mailto:test@example.com', 'data:text/html,hello', '']) {
    assert.deepEqual(popupDisposition(url, 1), { action: 'deny', target: null, reason: 'invalid-url' });
  }
});

test('page-opened tabs respect the configured maximum', () => {
  assert.deepEqual(popupDisposition('https://example.com/', 12), { action: 'deny', target: null, reason: 'tab-limit' });
});

test('Cloudflare challenge URLs are detected and normalised', () => {
  const challenged = 'https://supjav.com/category/maker/switch?sort=views&__cf_chl_rt_tk=abc.123';
  assert.equal(isChallengeUrl(challenged), true);
  assert.equal(isChallengeUrl('https://supjav.com/category/maker/switch?sort=views'), false);
  assert.equal(
    stripChallengeToken(challenged),
    'https://supjav.com/category/maker/switch?sort=views'
  );
  assert.equal(stripChallengeToken('https://example.com/'), 'https://example.com/');
  assert.equal(
    stripChallengeToken('https://example.com/watch?__cf_chl_rt_tk=abc'),
    'https://example.com/watch'
  );
});

test('Cloudflare interstitial titles are recognised', () => {
  assert.equal(isChallengeTitle('Just a moment...'), true);
  assert.equal(isChallengeTitle('Attention Required! | Cloudflare'), true);
  assert.equal(isChallengeTitle('Supjav'), false);
});

test('browser user agent does not advertise Electron', () => {
  const ua = browserUserAgent({});
  assert.match(ua, /Chrome\/\d+/);
  assert.doesNotMatch(ua, /Electron/i);
});

test('page preload exposes Chrome-shaped UAData before site scripts run', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '../app/services/webPagePreload.cjs'), 'utf8'
  );
  const navigator = {
    userAgent: 'Mozilla/5.0 Chrome/123.0.1.2 Safari/537.36'
  };
  const window = { Navigator: { prototype: {} }, navigator };
  vm.runInNewContext(source, { window, navigator, Promise });

  const data = navigator.userAgentData;
  assert.equal(data.brands[0].brand, 'Google Chrome');
  assert.equal(data.brands[0].version, '123');
  assert.equal(data.platform, 'Windows');
  assert.equal(window.chrome.runtime && typeof window.chrome.runtime, 'object');
  return data.getHighEntropyValues(['arch', 'bitness', 'fullVersionList']).then(values => {
    assert.equal(values.architecture, 'x86');
    assert.equal(values.bitness, '64');
    assert.equal(values.fullVersionList[0].version, '123.0.1.2');
  });
});

test('page preload forwards mouse back/forward buttons over a one-way channel', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '../app/services/webPagePreload.cjs'), 'utf8'
  );
  const navigator = { userAgent: 'Mozilla/5.0 Chrome/123.0.1.2 Safari/537.36' };
  const sent = [];
  const listeners = {};
  const ipcRenderer = {
    send: (channel, payload) => sent.push([channel, payload])
  };
  const window = {
    Navigator: { prototype: {} },
    navigator,
    addEventListener: (type, handler) => { listeners[type] = handler; }
  };
  vm.runInNewContext(source, { window, navigator, Promise, require: () => ({ ipcRenderer }) });

  const mousedown = listeners.mousedown;
  assert.equal(typeof mousedown, 'function', 'preload registers a mousedown listener');
  mousedown({ button: 3 });
  mousedown({ button: 4 });
  mousedown({ button: 1 }); // middle click must be ignored
  mousedown({ button: 0 }); // left click must be ignored
  assert.deepEqual(sent, [
    ['browser:mouse-nav', 'back'],
    ['browser:mouse-nav', 'forward']
  ]);
});

test('page preload still installs UAData when electron IPC is unavailable', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '../app/services/webPagePreload.cjs'), 'utf8'
  );
  const navigator = { userAgent: 'Mozilla/5.0 Chrome/123.0.1.2 Safari/537.36' };
  const window = { Navigator: { prototype: {} }, navigator };
  vm.runInNewContext(source, { window, navigator, Promise, require: () => { throw new Error('no ipc'); } });
  assert.equal(navigator.userAgentData.brands[0].brand, 'Google Chrome');
});
