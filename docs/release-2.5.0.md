# Release 2.5.x

## 2.5.3 — trim, batch operations, sort modes, browser hardening

In-app browser (see `docs/browser.md`):

- **Cloudflare challenge handling** — challenge URLs (`__cf_chl_rt_tk`) and interstitial titles are detected, challenge tokens stripped from the URL, and a tab stops retrying after 4 attempts / 60 seconds.
- **Chrome-shaped client hints** — page preload injects `navigator.userAgentData` with matching `Sec-CH-UA` headers to reduce challenge false-positives.
- **Open in system browser** — new context-menu command on any tab.
- Media protocol rewrite: CORS + HTTP Range support with `crossOrigin="anonymous"`, so videos and posters load from the local catalog correctly.

Library:

- **Trim in place** — trim a movie from the player (`movies:trim`, `TrimMovieDialog`), with catalog/backup handling.
- **Batch relink / reject / rename** — the selection bar offers batch relink of missing sources (one folder, unambiguous same-name matches only), batch reject, and rename-from-JAVDatabase; affected duplicate rows are auto-resolved afterward.
- **Catalog duplicate groups** — `findCatalogDuplicateGroups` detects duplicate rows and auto-resolves where safe (deletion still uses the guarded identity checks in `duplicateResolution.ts`).
- **Four new sort modes** — new-to-old, actress-unknown-first, import-new-to-old, random; dispatched through the shared `movieOrderBy()` (SQL and client parity).
- **Go-to-top button** and portrait-video skip hardening; poster capture fixes.

Tooling: ABI guard infrastructure (`ensure-electron-abi.cjs` conditional heal, `guard-dev-not-running.cjs` rule 3b advisory, drill legs) — details in `docs/testing.md`.

Validation: 425/425 Vitest tests (46 files); `tsc` clean on both configs; 4/4 Playwright e2e; `scripts/smoke-browser.cjs` full pass with no console errors; Node ABI gate green.

Installer: `dist_electron/MediaLibrary-Plus-Setup-2.5.3.exe` — 202,474,218 bytes, SHA-256 `bafd815670f78d5cdcd894bfdfd6ed9acb00e7074e7ffc2de604b88ece592cc9`.

## 2.5.2 — metadata sources

Online metadata provider chain is now `javdatabase → javdb → javbus → javmenu → av-wiki → javmodel → ThePornDB (token only) → IMDb → TMDB`.

- **javdb** — the old `javdb.com/v/<CODE>` lookup returned 404 for every code, so it never contributed. It now goes through `search?q=<CODE>`, opens the real `/v/<token>` detail page, confirms the requested code appears on it, then reads poster, title and actresses.
- **javmenu**, **av-wiki**, **javmodel** — new keyless providers (direct-slug or search-then-detail), reading poster, title and actresses where the site exposes them.
- **ThePornDB** — optional provider; new *ThePornDB API token* field in Settings → Web posters. Skipped entirely when no token is set.
- **avmoo.shop** — not added: every path returns a ~1.4 KB JavaScript challenge with no parseable metadata.
- Title cleanup now strips the `| JavDB 成人影片數據庫` suffix; poster-source badges show the new providers.

Installer: `dist_electron/MediaLibrary-Plus-Setup-2.5.2.exe` — 328,641,937 bytes, SHA-256 `2b2d28a48fb7dcc3c5eb4f79b52829aa504aa8f51afd5bbe8257db8654210c37`. 403/403 Vitest tests (38 files) and 141/141 Node service tests; `tsc` clean; ABI gate green.

## 2.5.1 — portrait-video filtering

Scans reject portrait videos by default (`skipPortraitVideos`, toggle in Scan options); "Add files" skips them too. Settings → Library Health has a **Remove portrait videos** action that unimports catalog rows only — no file on disk is touched. Each probe has a 30 s timeout. 374/374 tests (33 files); both tsconfigs clean; ABI gate green.

Installer: `dist_electron/MediaLibrary-Plus-Setup-2.5.1.exe` — 225,435,435 bytes, SHA-256 `3ceeccb03f2af4d9570fb79d34ae9a88ef977b1a15f5c1beba7756d61066ffd0`.

## 2.5.0

Maintenance release: four data-loss paths fixed, test-fixture rows removed from the catalog, installer built.

## Fixed

- **Duplicate deletion** — `duplicateResolution.ts` now refuses to delete when identity cannot be proven (video IDs must match, or normalized titles must be equal and non-placeholder). Previously the `&&` guard skipped the check whenever either side had no video ID. Of 231 unresolved rows, 182 are now refused as deletion candidates.
- **Subtitle regeneration** — `subtitleBackup.ts` renames the existing subtitle to `.srt.bak` (up to 99 slots) instead of deleting it; throws rather than deleting when full.
- **Folder cleanup** — `libraryScanner.ts` uses `fs.rmdir()` instead of recursive `rm`, so a file arriving mid-operation can no longer be deleted with the folder.
- **Move overwrite** — `fileService.ts` checks `dev`/`ino` before moving and raises `EEXIST` for a different file at the target; `libraryMoveToFolder.cjs` uses `COPYFILE_EXCL` across drives.

## Catalog cleanup

233 test-fixture rows removed from the database (movies 10,755 → 10,522; subtitles 5,319 → 5,311). No file on disk was touched. Full details in `diagnostics/fixture-cleanup-plan.json`.

Rollback: stop the app, then swap in `backups/mla-plus.before-fixture-cleanup-2026-12-03T20-03-25.db` (133.6 MB).

## Verified

369/369 tests (32 files); `tsc` clean on both configs; ABI gate green after restoring Node ABI.

Installer: `dist_electron/MediaLibrary-Plus-Setup-2.5.0.exe` — 232,836,479 bytes, SHA-256 `0ea403290d293edbbe2cd9bc692f842cc55f869875058e701e31f9990a45377f`.
