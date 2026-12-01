'use strict';

// Passive media sniffer for the in-app browser.
//
// Many video pages build their player from a manifest (HLS m3u8, DASH mpd) or
// swap blob: sources at runtime, so scanning the finished DOM misses the real
// file. This engine watches the session's own network traffic and records every
// response that looks like media — by content type, resource type, or a media
// file extension — keyed by the webContents that requested it. Detection only:
// it records URLs the page itself chose to load. It never rewrites requests,
// never probes a server, and never looks inside encrypted streams.

const MAX_PER_TAB = 150;

const STREAM_EXTENSIONS = /\.(?:m3u8|mpd)(?:[?#]|$)/i;
const MEDIA_EXTENSIONS = /\.(?:mp4|m4v|mkv|webm|mov|avi|wmv|flv|ts|m3u8|mpd|mp3|m4a|aac|flac|ogg|opus|wav)(?:[?#]|$)/i;
const MEDIA_CONTENT_TYPES = /^(?:video|audio)\//i;
const MANIFEST_CONTENT_TYPES = /mpegurl|dash\+xml/i;

function contentTypeOf(details) {
  const list = details?.responseHeaders;
  if (Array.isArray(list)) {
    for (const header of list) {
      if (String(header?.name || '').toLowerCase() === 'content-type') return String(header?.value || '');
    }
    return '';
  }
  if (typeof list === 'object' && list) {
    return String(list['content-type'] ?? list['Content-Type'] ?? '');
  }
  return '';
}

function urlKind(rawUrl, contentType = '') {
  const mime = contentType.split(';')[0].trim().toLowerCase();
  if (/mpegurl|dash\+xml/.test(mime)) return 'stream';
  if (/^audio\//.test(mime)) return 'audio';
  if (STREAM_EXTENSIONS.test(rawUrl)) return 'stream';
  try {
    const type = new URL(rawUrl).pathname;
    if (/\.(?:mp3|m4a|aac|flac|ogg|opus|wav)$/i.test(type)) return 'audio';
  } catch { /* treated as video below */ }
  return 'video';
}

function labelFor(rawUrl, kind) {
  let name = '';
  try { name = decodeURIComponent(new URL(rawUrl).pathname.split('/').pop() || ''); } catch { name = rawUrl; }
  const prefix = kind === 'stream' ? '[stream] ' : kind === 'audio' ? '[audio] ' : '';
  return (prefix + (name || rawUrl)).slice(0, 160);
}

function isRecordable({ url, responseHeaders, resourceType }) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return false;
  if (url.length > 8192) return false;
  if (MEDIA_EXTENSIONS.test(url)) return true;
  if (resourceType === 'media') return true;
  if (Array.isArray(responseHeaders)) {
    for (const header of responseHeaders) {
      const name = String(header?.name || '').toLowerCase();
      if (name !== 'content-type') continue;
      const value = String(header?.value || '');
      if (MEDIA_CONTENT_TYPES.test(value) || MANIFEST_CONTENT_TYPES.test(value)) return true;
    }
  } else if (typeof responseHeaders === 'object' && responseHeaders) {
    const type = String(responseHeaders['content-type'] ?? responseHeaders['Content-Type'] ?? '');
    if (MEDIA_CONTENT_TYPES.test(type) || MANIFEST_CONTENT_TYPES.test(type)) return true;
  }
  return false;
}

/**
 * Watches one session for media responses. `sources(webContentsId)` returns
 * what that tab loaded; `forget(webContentsId)` clears it (on navigation or tab
 * close). `attach(session)` extends coverage to another session (private tabs)
 * and is idempotent, mirroring the shields engine's attach contract.
 */
function createMediaSniffer({ session, publish }) {
  const sourcesByTab = new Map(); // webContentsId -> Map(url -> { url, label, kind })
  const attached = new WeakSet();

  function record(details) {
    try {
      const id = details.webContentsId;
      if (!Number.isFinite(id) || !isRecordable(details)) return;
      let bucket = sourcesByTab.get(id);
      if (!bucket) { bucket = new Map(); sourcesByTab.set(id, bucket); }
      if (bucket.has(details.url)) return;
      if (bucket.size >= MAX_PER_TAB) bucket.delete(bucket.keys().next().value);
      const kind = urlKind(details.url, contentTypeOf(details));
      bucket.set(details.url, { url: details.url, label: labelFor(details.url, kind), kind });
      publish?.();
    } catch { /* torn-down session or malformed details */ }
  }
  function listen(target) {
    if (!target || attached.has(target)) return;
    attached.add(target);
    try {
      target.webRequest.onHeadersReceived({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
        record(details);
        callback({});
      });
    } catch { /* session torn down */ }
  }

  listen(session);

  return {
    sources(webContentsId) {
      const bucket = sourcesByTab.get(webContentsId);
      return bucket ? [...bucket.values()] : [];
    },
    forget(webContentsId) {
      if (sourcesByTab.delete(webContentsId)) publish?.();
    },
    attach(target) { listen(target); },
    dispose() {
      for (const [id] of sourcesByTab) sourcesByTab.delete(id);
    }
  };
}

// Exported for tests and for the injected collectors to share one vocabulary.
module.exports = {
  createMediaSniffer,
  isRecordable,
  urlKind,
  labelFor,
  MEDIA_EXTENSIONS,
  STREAM_EXTENSIONS
};
