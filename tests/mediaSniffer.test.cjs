'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createMediaSniffer, isRecordable, urlKind, labelFor } = require('../app/services/mediaSniffer.cjs');

function headers(entries) {
  return entries.map(([name, value]) => ({ name, value }));
}

/** Minimal fake session: captures the onHeadersReceived handler. */
function fakeSession() {
  let handler = null;
  return {
    webRequest: {
      onHeadersReceived(_filter, registered) { handler = registered; }
    },
    fire(details) {
      const response = { requestHeaders: {}, responseHeaders: details.responseHeaders };
      handler(details, callback => { response.callbackArgs = callback; });
      return response;
    }
  };
}

test('records media responses by content type, extension, and resource type', () => {
  const session = fakeSession();
  const sniffer = createMediaSniffer({ session });
  session.fire({ webContentsId: 7, url: 'https://cdn.example/video.mp4', responseHeaders: headers([['content-type', 'text/html']]) });
  session.fire({ webContentsId: 7, url: 'https://cdn.example/playlist.m3u8?tok=1', responseHeaders: headers([['content-type', 'application/vnd.apple.mpegurl']]) });
  session.fire({ webContentsId: 7, url: 'https://cdn.example/xhr-audio', responseHeaders: headers([['content-type', 'audio/mp4; charset=bogus']]) });
  session.fire({ webContentsId: 7, url: 'https://cdn.example/typed-media', resourceType: 'media', responseHeaders: headers([['content-type', 'application/octet-stream']]) });

  const sources = sniffer.sources(7);
  assert.deepEqual(sources.map(item => item.kind), ['video', 'stream', 'audio', 'video']);
  assert.equal(sources[0].label, 'video.mp4');
  assert.equal(sources[1].label, '[stream] playlist.m3u8');
  assert.equal(sources[2].label, '[audio] xhr-audio');
});

test('ignores pages, scripts, styles, and non-web schemes', () => {
  const session = fakeSession();
  const sniffer = createMediaSniffer({ session });
  session.fire({ webContentsId: 1, url: 'https://site.example/', resourceType: 'mainFrame', responseHeaders: headers([['content-type', 'text/html']]) });
  session.fire({ webContentsId: 1, url: 'https://site.example/app.js', responseHeaders: headers([['content-type', 'text/javascript']]) });
  session.fire({ webContentsId: 1, url: 'file:///C:/clip.mp4' });
  session.fire({ webContentsId: 1, url: 'blob:https://site.example/abcd' });
  session.fire({ webContentsId: undefined, url: 'https://cdn.example/video.mp4', responseHeaders: headers([['content-type', 'video/mp4']]) });
  assert.deepEqual(sniffer.sources(1), []);
});

test('keeps tabs isolated and clears on forget', () => {
  const session = fakeSession();
  const sniffer = createMediaSniffer({ session });
  session.fire({ webContentsId: 1, url: 'https://cdn.example/a.mp4', responseHeaders: [] });
  session.fire({ webContentsId: 2, url: 'https://cdn.example/b.mp4', responseHeaders: [] });
  assert.deepEqual(sniffer.sources(1).map(item => item.url), ['https://cdn.example/a.mp4']);
  assert.deepEqual(sniffer.sources(2).map(item => item.url), ['https://cdn.example/b.mp4']);
  sniffer.forget(1);
  assert.deepEqual(sniffer.sources(1), []);
  assert.equal(sniffer.sources(2).length, 1);
});

test('caps per-tab history at 150, oldest first, and deduplicates', () => {
  const session = fakeSession();
  const sniffer = createMediaSniffer({ session });
  for (let i = 0; i < 160; i++) {
    session.fire({ webContentsId: 5, url: `https://cdn.example/seg-${i}.ts`, responseHeaders: [] });
    session.fire({ webContentsId: 5, url: `https://cdn.example/seg-${i}.ts`, responseHeaders: [] }); // duplicate ignored
  }
  const sources = sniffer.sources(5);
  assert.equal(sources.length, 150);
  assert.equal(sources[0].url, 'https://cdn.example/seg-10.ts');
  assert.equal(sources[149].url, 'https://cdn.example/seg-159.ts');
});

test('attach is idempotent per session and covers private partitions', () => {
  const main = fakeSession();
  const priv = fakeSession();
  const sniffer = createMediaSniffer({ session: main });
  sniffer.attach(main); // must not double-register
  sniffer.attach(priv);
  main.fire({ webContentsId: 3, url: 'https://cdn.example/main.mp4', responseHeaders: [] });
  priv.fire({ webContentsId: 4, url: 'https://cdn.example/private.mp4', responseHeaders: [] });
  assert.equal(sniffer.sources(3).length, 1);
  assert.equal(sniffer.sources(4).length, 1);
});

test('helpers classify URLs and headers correctly', () => {
  assert.equal(isRecordable({ url: 'https://a.example/x.mp4' }), true);
  assert.equal(isRecordable({ url: 'https://a.example/x.html', responseHeaders: headers([['Content-Type', 'video/mp4']]) }), true);
  assert.equal(isRecordable({ url: 'https://a.example/x.html', responseHeaders: headers([['content-type', 'text/html']]) }), false);
  assert.equal(isRecordable({ url: 'about:blank' }), false);
  assert.equal(isRecordable({}), false);
  assert.equal(urlKind('https://a.example/x.m3u8'), 'stream');
  assert.equal(urlKind('https://a.example/x.mpd'), 'stream');
  assert.equal(urlKind('https://a.example/x.mp3'), 'audio');
  assert.equal(urlKind('https://a.example/x.mp4'), 'video');
  assert.equal(labelFor('https://a.example/dir/movie.mkv', 'video'), 'movie.mkv');
  assert.equal(labelFor('https://a.example/x.m3u8', 'stream'), '[stream] x.m3u8');
});

test('survives a session whose webRequest disappears mid-flight', () => {
  const sniffer = createMediaSniffer({ session: {} });
  assert.deepEqual(sniffer.sources(1), []);
  sniffer.dispose();
});
