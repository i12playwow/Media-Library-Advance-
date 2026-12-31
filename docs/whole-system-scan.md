# Whole-system scan

Open **Scan library**, choose **Whole system — connected drives, no moving**, select options, and click **Scan whole system (no moving)**. Gentle mode must be unlocked before importing into it.

The scanner discovers accessible connected drives and catalogs recognized JAV filenames or immediate movie folders at their original paths. It also recognizes European movie release names (a title, a year, and a quality/source tag such as `Movie.Name.2011.1080p.BluRay`, or a `Title (2011)` folder). Unidentified files are skipped. Mainstream release names use title and year for IMDb/TMDB metadata instead of a JAV code. Matching local subtitles are registered for CC indicators. Existing movie paths retain their library mode and metadata.

The scan options include:

- **Skip unfinished or damaged videos**: checks download markers, file stability, media metadata, and start/end decoding. Sampling does not guarantee discovery of damage elsewhere in the video.
- **Convert to MP4 — keep original file**: optionally creates and verifies a new MP4 beside the source, preserving the source and refusing to overwrite an existing output.
- **Download from SubtitleCat when no local subtitle matches**: now selectable in whole-system mode. Choose a preferred language. Missing subtitles can be downloaded for new or already cataloged movies in the selected mode. Local subtitles are reused, including matching files not yet registered in the database. Network failures do not discard an imported movie; Stop remains responsive during subtitle searches.
- **Resolve long file paths for new MP4 and subtitle files**: now selectable without enabling file moves. Generated names are shortened, with a stable hash to distinguish names, to fit a 240-character output path budget. Original paths are unchanged. A folder that is itself too deep is reported rather than renamed.
- **Auto-resolve duplicate videos**: keeps the highest-quality copy and deletes the other duplicate files on disk. When the option is off, duplicate groups are returned to the ordinary duplicate cleanup dialog for review.
- **Minimum video length**: videos shorter than 10 minutes are skipped during scanning and are not added to the library.

Windows/application folders, AppData, recycle bins, development caches, and symlinks/junctions are skipped. Permission errors are reported while other folders continue. Traversal uses up to three workers; a directory read that stalls for 12 seconds causes that drive to be skipped for this scan. Progress shows live folder counts while waiting. Stop works during discovery, registration, and subtitle searches; entries already added remain.

Drive roots are not saved as ordinary library folders, preventing a later folder rescan from accidentally organizing entire drives. A whole-system scan does not move or rename existing videos or write poster sidecars. Video files are deleted only for duplicate copies when duplicate resolution is enabled or confirmed in the duplicate cleanup dialog.

Implementation: `app/services/wholeSystemScan.cjs`, `app/services/scanSubtitleDownload.cjs`, and `app/services/generatedFilePath.cjs`. Service regressions run with `node --test tests/*.test.cjs`. The live scripts `tests/runtime/subtitle-scan.cjs` and `tests/runtime/long-path-option.cjs` verify selectable controls, caption saving, original-file preservation, and shortened output names with isolated profiles and synthetic media. They do not scan real drive roots.
## Automatic rescan skipping

Both saved-folder and whole-system scans skip unchanged movies that are already imported. The scanner stores file size and modification-time fingerprints in the library database, flushing them once per scan rather than writing settings for every file. Existing library entries without fingerprints establish a baseline on their first rescan and are skipped without replacing their metadata.

A changed file is eligible for validation and processing again. A moved path is checked as a new location. Rejected or incomplete files are not remembered as successful imports, so they can be retried after a download finishes. When conversion keeps the source, its fingerprint points to the imported MP4 entry; removing that movie from the library makes the original eligible for import again.

The summary includes `skippedAlreadyScanned`, and scan progress identifies previously scanned skips. Explicit subtitle-download options can still find missing captions for an unchanged whole-system entry. Duplicate cleanup and mode protection continue to use the existing scanner rules; skipping an import never moves, renames, or deletes its video.

`tests/scanImportHistory.test.cjs` verifies persistence, changed-file retries, pre-existing entries, and converted-original handling. `tests/runtime/rescan-skip.cjs` runs first import and repeat/changed scans in an isolated library and checks that unchanged custom metadata and timestamps are preserved.
