'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { popupDisposition } = require('../app/services/inAppBrowser.cjs');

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
