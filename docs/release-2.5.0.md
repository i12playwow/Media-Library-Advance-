# Release 2.5.x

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
