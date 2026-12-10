'use strict';
// Preload for page views in the in-app browser.
//
// Cloudflare Turnstile cross-checks navigator.userAgentData against the
// Sec-CH-UA request headers. Electron advertises an "Electron" brand by
// default, even when webContents.setUserAgent() has replaced the UA string,
// so the challenge never settles and the page keeps reloading with a fresh
// __cf_chl_rt_tk token. This preload runs in the page's main world before any
// site script and exposes a Chrome-shaped UAData object. It deliberately does
// not expose any IPC bridge to the page: the only channel use is the one-way
// mouse-back/forward notification below, and the main-process handler for it
// validates that the sender is one of the browser's own tab pages.
(() => {
  try {
    // The page views are sandboxed, so this preload gets ipcRenderer even
    // though the page itself does not. Chromium delivers the mouse's back /
    // forward buttons (XButton1 / XButton2) as mousedown button 3 / 4 but
    // Electron does not wire them to history navigation, so forward them and
    // let the main process move the sending tab's history.
    let ipcRenderer = null;
    try { ({ ipcRenderer } = require('electron')); } catch { /* unavailable */ }
    if (ipcRenderer) {
      window.addEventListener('mousedown', event => {
        if (event.button === 3) ipcRenderer.send('browser:mouse-nav', 'back');
        else if (event.button === 4) ipcRenderer.send('browser:mouse-nav', 'forward');
      }, true);
    }
    const ua = navigator.userAgent || '';
    const version = (ua.match(/Chrome\/([\d.]+)/) || [])[1];
    if (!version) return;
    const major = version.split('.')[0];
    const fullVersionList = [
      { brand: 'Google Chrome', version },
      { brand: 'Chromium', version },
      { brand: 'Not)A;Brand', version: '24.0.0.0' }
    ];
    const brands = fullVersionList.map(({ brand, version: v }) => ({ brand, version: v.split('.')[0] }));
    const highEntropy = {
      architecture: 'x86',
      bitness: '64',
      brands,
      fullVersionList,
      mobile: false,
      model: '',
      platform: 'Windows',
      platformVersion: '10.0.0',
      wow64: false
    };
    const uaData = {
      brands,
      mobile: false,
      platform: 'Windows',
      getHighEntropyValues(hints = []) {
        const result = {};
        for (const hint of hints) {
          const key = hint === 'arch' ? 'architecture' : hint;
          if (key in highEntropy) result[key] = highEntropy[key];
        }
        return Promise.resolve(result);
      },
      toJSON: () => ({ brands, mobile: false, platform: 'Windows' })
    };

    const proto = window.Navigator && window.Navigator.prototype;
    if (proto) Object.defineProperty(proto, 'userAgentData', { configurable: true, get: () => uaData });
    Object.defineProperty(navigator, 'userAgentData', { configurable: true, value: uaData });

    // Chromium exposes window.chrome on normal pages; Electron may not. A
    // minimal shell keeps feature detection from treating this as a webview.
    if (!window.chrome) {
      Object.defineProperty(window, 'chrome', {
        configurable: true,
        value: { runtime: {}, loadTimes: () => ({}), csi: () => ({}) }
      });
    }
  } catch {
    // A hostile page can freeze built-ins; the browser must still load it.
  }
})();
