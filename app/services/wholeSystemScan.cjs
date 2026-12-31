'use strict';
const fs = require('node:fs/promises');
const { isJavMoviePath } = require('./javScanFilter.cjs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const run = promisify(execFile);
const SKIP = new Set(['$recycle.bin', 'system volume information', 'windows', 'program files', 'program files (x86)', 'programdata', 'recovery', 'config.msi', 'appdata', 'node_modules', '.git', '.codex', '.agents', '.cache', '.npm', '.nuget', '.venv', '__pycache__', 'site-packages', 'diagnostics', 'test-results', '.pytest_cache', '$windows.~bt', '$windows.~ws']);
const VIDEO = new Set(['.mp4', '.mkv', '.avi', '.mov', '.wmv', '.m4v', '.webm']);
const SUBTITLE = new Set(['.srt', '.vtt', '.ass', '.ssa']);
const MIN_VIDEO_DURATION_SECONDS = 10 * 60;
const PLACEHOLDER_DUPLICATE_NAMES = /^(?:dvd-?id(?: unknown actress)?|unknown actress|warmup page(?: \d+)?|sample(?: movie)?|preview|test-?video|video)$/;
function stemVideoCode(stem) {
  try { const id = require('../shared/videoId').extractVideoId(stem); if (id) return id.toUpperCase(); } catch { /* fall through */ }
  const match = stem.match(/(?:^|[^a-z0-9])(\d{0,4}[a-z]{2,10})[-_ ](\d{2,7})(?=$|[^a-z0-9])/i);
  return match ? `${match[1]}-${match[2]}`.toUpperCase() : null;
}
async function connectedDrives({ cancelToken } = {}) {
  if (process.platform !== 'win32') return ['/'];
  const abort = new AbortController();
  const poll = setInterval(() => { if (cancelToken?.cancelled) abort.abort(); }, 50);
  try {
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "@(Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Root -match '^[A-Za-z]:\\\\$' } | Select-Object -ExpandProperty Root) | ConvertTo-Json -Compress"], { windowsHide: true, timeout: 5000, maxBuffer: 16384, signal: abort.signal });
    const result = JSON.parse(stdout.trim().replace(/^\uFEFF/, ''));
    const roots = (Array.isArray(result) ? result : [result]).filter(root => typeof root === 'string' && /^[a-z]:\\$/i.test(root));
    if (roots.length) return [...new Set(roots)];
  } catch { /* Fall back to checking drive letters, without changing drive mappings. */ }
  finally { clearInterval(poll); }
  if (cancelToken?.cancelled) return [];
  const checks = await Promise.all('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(async letter => {
    const root = letter + ':\\';
    const accessible = await Promise.race([fs.access(root).then(() => true, () => false), new Promise(resolve => { const timer = setTimeout(() => resolve(false), 1000); timer.unref(); })]);
    return accessible ? root : null;
  }));
  return checks.filter(Boolean);
}
function within(file, directory) {
  const relative = path.relative(directory, file);
  return relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative));
}
async function scanWholeSystem(database, { roots, resolveLongPath = true, autoDownloadSubtitleFromSubtitleCat = false, preferredSubtitleLanguage = "en", validateComplete = true, skipPortraitVideos = true, minDurationSeconds = MIN_VIDEO_DURATION_SECONDS, autoConvertToMp4 = false, javOnly = true, autoResolveDuplicates = false, mode = 'normal', cancelToken = { cancelled: false }, onProgress, excludedPaths = [], directoryTimeoutMs = 12000, heartbeatMs = 500, readDirectory = (directory) => fs.readdir(directory, { withFileTypes: true }), validateCompleteFile = (file, options) => require("./videoImport.cjs").validateCompleteVideo(file, options), probeFile = (file) => require("./ffmpegService").probeVideoFile(file) } = {}) {
  if (!['normal', 'gentle'].includes(mode)) throw new Error('Choose Normal or Gentle mode.');
  const scanRoots = [...new Set((roots || await connectedDrives()).map(root => path.resolve(root)))];
  if (!scanRoots.length && !cancelToken.cancelled) throw new Error('No accessible drives were found. Connect a drive and try again.');
  const importHistory = require("./scanImportHistory.cjs").createScanImportHistory(database, cancelToken);
  let skippedAlreadyScanned = 0;
  let imported = 0, skipped = 0, discovered = 0, directories = 0, lastProgress = 0;
  const invalidFiles = [], subtitleSearchLogs = [];
  const downloadMissingSubtitle = autoDownloadSubtitleFromSubtitleCat ? require("./scanSubtitleDownload.cjs").createScanSubtitleDownloader(database, { language: preferredSubtitleLanguage, resolveLongPath, cancelToken }) : null;
  async function downloadCaptions(id, file) { if (downloadMissingSubtitle && !cancelToken.cancelled) { report("processing", null, file, true); const result = await downloadMissingSubtitle(id, mode); if (subtitleSearchLogs.length < 500) subtitleSearchLogs.push(file + ": " + result); } }
  const errors = [], seen = new Set(), duplicateCandidates = new Map();
  let skippedUnrecognized = 0;
  function duplicateKey(file) { return path.basename(file, path.extname(file)).toLowerCase().replace(/\(\s*\d+\s*\)/g, " ").replace(/\b(2160|1080|720|480)p\b|\b4k\b/g, " ").replace(/[._]+/g, " ").replace(/\s+/g, " ").trim(); }
  function quality(file) { return Number(file.match(/\b(2160|1080|720|480)p\b/i)?.[1] || (/\b4k\b/i.test(file) ? 2160 : 0)); }
  function resolutionLabel(file) { return path.basename(file).match(/\b(2160|1080|720|480)p\b/i)?.[0].toUpperCase() || (/\b4k\b/i.test(file) ? '2160P' : 'Unknown'); }
  function duplicateIdentity(file) {
    const stem = path.basename(file, path.extname(file));
    const code = stemVideoCode(stem);
    if (code) return 'code:' + code;
    const name = duplicateKey(file);
    if (!name || PLACEHOLDER_DUPLICATE_NAMES.test(name)) return null;
    if (/^\d+$/.test(name)) return 'num:' + path.dirname(file).toLowerCase() + ':' + name;
    return 'name:' + name;
  }
  function addDuplicateCandidate(file) {
    const key = duplicateIdentity(file);
    if (!key) return;
    const list = duplicateCandidates.get(key) ?? [];
    if (list.some(entry => entry.path.toLowerCase() === file.toLowerCase())) return;
    list.push({ path: file, quality: quality(file), resolution: resolutionLabel(file), size: 0 });
    duplicateCandidates.set(key, list);
  }
  const scannedRoots = { normal: mode === 'normal' ? scanRoots : [], gentle: mode === 'gentle' ? scanRoots : [] };
  function report(stage, root, file, force = false) {
    if (!force && Date.now() - lastProgress < 250) return;
    lastProgress = Date.now();
    onProgress?.({ stage, mode, currentRoot: root, currentFile: file, processedFiles: imported + skipped, totalFiles: discovered, imported, skipped, message: `Whole-system scan: ${discovered} videos found, ${imported} added; ${directories} folders checked. ${skippedUnrecognized} unrecognized files skipped; ${skippedAlreadyScanned} previously scanned skipped. Files stay in place.` });
  }
  function warning(directory, error) { if (errors.length < 100) errors.push(`${directory}: ${error.code || 'Could not read folder'}`); }
  const waiting = new Map();
  async function readWithCancellation(directory, root) {
    let timer;
    const started = Date.now(); waiting.set(directory, root);
    const stopOrTimeout = new Promise((resolve, reject) => {
      const check = () => {
        if (cancelToken.cancelled) return resolve(null);
        if (Date.now() - started >= directoryTimeoutMs) return reject(Object.assign(new Error('Drive read timed out; drive skipped for this scan'), { code: 'ETIMEDOUT' }));
        timer = setTimeout(check, 50);
      };
      timer = setTimeout(check, 50);
    });
    try { return await Promise.race([Promise.resolve().then(() => readDirectory(directory)), stopOrTimeout]); }
    finally { clearTimeout(timer); waiting.delete(directory); }
  }
  report('preparing', null, null, true);
  const heartbeat = setInterval(() => { const item = waiting.entries().next().value; if (item) report('discovering', item[1], item[0], true); }, heartbeatMs);
  async function scanRoot(root) {
    const pending = [root];
    while (pending.length && !cancelToken.cancelled) {
      const directory = pending.pop();
      const key = process.platform === 'win32' ? directory.toLowerCase() : directory;
      if (seen.has(key) || excludedPaths.some(excluded => within(directory, excluded))) continue;
      seen.add(key);
      let entries;
      try { entries = await readWithCancellation(directory, root); if (entries === null) break; directories++; } catch (error) { warning(directory, error); if (error.code === 'ETIMEDOUT') break; continue; }
      const localSubtitles = entries.filter(entry => entry.isFile() && SUBTITLE.has(path.extname(entry.name).toLowerCase()));
      report('discovering', root, directory, directories === 1);
      for (const entry of entries) {
        if (cancelToken.cancelled) break;
        if (entry.isSymbolicLink()) continue;
        const file = path.join(directory, entry.name);
        if (entry.isDirectory()) { if (!SKIP.has(entry.name.toLowerCase())) pending.push(file); continue; }
        if (!entry.isFile() || !VIDEO.has(path.extname(entry.name).toLowerCase())) continue;
        discovered++;
        if (javOnly && !isJavMoviePath(file)) { skipped++; skippedUnrecognized++; report("processing", root, file); if (discovered % 32 === 0) await new Promise(resolve => setImmediate(resolve)); continue; }
        try {
          const existingId = database.findMovieIdBySourcePath(file);
          const priorMovie = existingId ? database.getMovie?.(existingId) : null;
          if ((priorMovie && priorMovie.libraryMode !== mode) || await importHistory.shouldSkip(file)) {
            skippedAlreadyScanned++;
            const existing = database.getMovie?.(existingId);
            if (existing?.libraryMode === mode) addDuplicateCandidate(existing.sourcePath || file);
            await downloadCaptions(existingId || importHistory.movieIdFor(file), file);
            skipped++; report('processing', root, file);
            if (discovered % 32 === 0) await new Promise(resolve => setImmediate(resolve));
            continue;
          }
          report("processing", root, file, true);
          if (validateComplete) {
            // validateCompleteVideo probes dimensions anyway, so the portrait
            // filter rides along here for free. Unknown dimensions are never
            // portrait, so a failed probe cannot drop a landscape video.
            const result = await validateCompleteFile(file, { cancelToken, skipPortrait: skipPortraitVideos, minDurationSeconds });
            if (!result.ok) { skipped++; invalidFiles.push({ path: file, reason: result.reason, status: result.status }); continue; }
          } else if (skipPortraitVideos || minDurationSeconds > 0) {
            // Validation is off, so nothing has probed this file yet. Probe for
            // orientation and minimum length before it reaches the database.
            try {
              const probe = await probeFile(file);
              if (probe.valid) {
                if (skipPortraitVideos && require("./portraitVideo.cjs").isPortrait(probe.width, probe.height)) {
                  skipped++;
                  invalidFiles.push({ path: file, reason: `Portrait video (${probe.width}x${probe.height}) — skipped`, status: "portrait" });
                  continue;
                }
                if (minDurationSeconds > 0 && typeof probe.durationSeconds === 'number' && probe.durationSeconds < minDurationSeconds) {
                  skipped++;
                  invalidFiles.push({ path: file, reason: `Video is shorter than ${Math.round(minDurationSeconds / 60)} minutes (${Math.round(probe.durationSeconds || 0)}s) — skipped`, status: "short" });
                  continue;
                }
              }
            } catch { /* an unreadable probe must never reject a video */ }
          }
          let importFile = file;
          if (autoConvertToMp4 && path.extname(file).toLowerCase() !== ".mp4") {
            const target = require("./generatedFilePath.cjs").generatedFilePath(directory, path.basename(file, path.extname(file)), ".mp4", resolveLongPath);
            await require("./videoImport.cjs").convertVideoToMp4(file, target, { cancelToken });
            importFile = target;
          }
          const stem = path.basename(entry.name, path.extname(entry.name));
          // A generic filename (`movie.mkv`) inside a release-named folder
          // (`Amelie (2001)`, `Amelie.2001.1080p.BluRay`) takes its title and
          // year from the folder. Keep `stem` for subtitle matching.
          const folderName = path.basename(directory);
          const releaseFolderTag = /\b(?:2160p|1080p|720p|480p|4k|bluray|bdrip|brrip|webrip|web[- ]?dl|hdtv|dvdrip|hdrip|x264|x265|h264|h265|hevc|avc|remux|xvid|divx|multi|vostfr|subfrench|truefrench|french|german|spanish|italian|portuguese|dutch|swedish|danish|norwegian|finnish|polish|russian|european)\b/i;
          const folderIsRelease = (/\b(19\d{2}|20\d{2})\b/.test(folderName) && releaseFolderTag.test(folderName)) || /^.*?[\s._-]*[\(\[]\s*(19\d{2}|20\d{2})\s*[\)\]]/.test(folderName);
          const titleStem = /^(?:movie|video|film|main|feature)(?:[\s._-]*\d+)?$/i.test(stem.trim()) && folderIsRelease ? folderName : stem;
          // Mainstream / European release names: strip quality, language and
          // release-group tokens so the stored title is the film name only.
          const cleanedStem = titleStem.replace(/[._]+/g, ' ').trim();
          const isReleaseName = (/\b(19\d{2}|20\d{2})\b/.test(cleanedStem) && releaseFolderTag.test(cleanedStem)) || /^.*?[\s._-]*[\(\[]\s*(19\d{2}|20\d{2})\s*[\)\]]/.test(cleanedStem);
          const releaseTokenPattern = /^(?:2160p|1080p|720p|480p|4k|bluray|bdrip|brrip|webrip|web[- ]?dl|web|hdtv|dvdrip|hdrip|x264|x265|h264|h265|hevc|avc|remux|xvid|divx|multi|dual|dl|subbed|dubbed|vostfr|truefrench|subfrench|french|german|spanish|italian|portuguese|dutch|swedish|danish|norwegian|finnish|polish|russian|european|aac|ac3|eac3|dts|dts-hd|ddp|truehd|atmos|hdr10?|10bit|proper|repack|extended|unrated)$/i;
          const releaseTitle = isReleaseName
            ? cleanedStem
                // Do not treat a quality tag at the end (`WEB-DL`, `1080p`) as a group name.
                .replace(/[- ]([A-Za-z0-9]{2,20})$/, (match, token) => (releaseTokenPattern.test(token) ? match : ''))
                // The last year is the release year, so a year in the title stays.
                .replace(/\b(19\d{2}|20\d{2})\b(?=(?:(?!\b(?:19\d{2}|20\d{2})\b)[\s\S])*$)/, ' ')
                // Clean up the brackets left by `Title (2001)`.
                .replace(/[\(\[]\s*[\)\]]/g, ' ')
                .replace(/\b(2160p|1080p|720p|480p|4k|bluray|bdrip|brrip|webrip|web[- ]?dl|web|hdtv|dvdrip|hdrip|x264|x265|h264|h265|hevc|avc|remux|xvid|divx|multi|dual|dl|subbed|dubbed|vostfr|truefrench|subfrench|french|german|spanish|italian|portuguese|dutch|swedish|danish|norwegian|finnish|polish|russian|european|aac|ac3|eac3|dts|dts-hd|ddp|truehd|atmos|hdr10?|10bit|proper|repack|extended|unrated)\b/gi, ' ')
                .replace(/\s+/g, ' ')
                .trim()
            : '';
          const title = releaseTitle || cleanedStem || stem;
          const releaseYears = isReleaseName ? [...cleanedStem.matchAll(/\b(19\d{2}|20\d{2})\b/g)] : [];
          const year = isReleaseName
            ? releaseYears[releaseYears.length - 1]
            : titleStem.match(/\b(19\d{2}|20\d{2})\b/);
          const resolution = titleStem.match(/\b(2160|1080|720|480)p\b/i)?.[0].toUpperCase() || (/\b4k\b/i.test(titleStem) ? '2160P' : 'Unknown');
          let videoId = null;
          try { videoId = require('../shared/videoId').extractVideoId(stem); } catch { videoId = stem.match(/[a-z]{2,8}-\d{2,7}/i)?.[0].toUpperCase() || null; }
          const id = existingId && importFile === file ? existingId : database.createMovieId(importFile);
          database.upsertMovie({ id, title: priorMovie?.title || title, year: priorMovie?.year ?? (year ? Number(year[1]) : null), videoId: priorMovie?.videoId || videoId, sourcePath: importFile, folderPath: directory, libraryMode: priorMovie?.libraryMode || mode, resolution: priorMovie?.resolution || resolution, posterUrl: priorMovie?.posterUrl || null, posterSource: priorMovie?.posterSource || "none", actresses: priorMovie?.actresses || [], keywords: priorMovie?.keywords || [] });
          for (const subtitle of localSubtitles) {
            const subStem = path.basename(subtitle.name, path.extname(subtitle.name)).toLowerCase();
            const videoStem = stem.toLowerCase();
            if (subStem !== videoStem && !subStem.startsWith(videoStem + '.') && !subStem.startsWith(videoStem + ' ')) continue;
            const language = subtitle.name.match(/\.([a-z]{2}(?:-[a-z]{2,4})?)\.(srt|vtt|ass|ssa)$/i)?.[1].toLowerCase() || 'und';
            database.upsertSubtitle(id, path.join(directory, subtitle.name), language);
          }
          addDuplicateCandidate(importFile);
          imported++;
          await importHistory.record(importFile, id);
          if (importFile !== file) await importHistory.record(file, id, importFile);
          await downloadCaptions(id, importFile);
        } catch (error) { skipped++; warning(file, error); }
        report('processing', root, file);
        if (discovered % 32 === 0) await new Promise(resolve => setImmediate(resolve));
      }
    }
  }
  let nextRoot = 0;
  async function worker() { while (!cancelToken.cancelled && nextRoot < scanRoots.length) { const root = scanRoots[nextRoot++]; await scanRoot(root); } }
  try { await Promise.all(Array.from({ length: Math.min(3, scanRoots.length) }, () => worker())); }
  finally { clearInterval(heartbeat); }
  importHistory.flush();
  const duplicateGroups = [];
  for (const [key, entries] of duplicateCandidates) {
    if (entries.length < 2) continue;
    for (const entry of entries) {
      try { entry.size = (await fs.stat(entry.path)).size; } catch { entry.size = 0; }
    }
    entries.sort((a, b) => b.quality - a.quality || b.size - a.size || a.path.localeCompare(b.path));
    duplicateGroups.push({
      key,
      videoId: key.startsWith('code:') ? key.slice(5) : null,
      title: path.basename(entries[0].path, path.extname(entries[0].path)),
      files: entries.map((entry, index) => ({ path: entry.path, resolution: entry.resolution, fileSize: entry.size, autoSelected: index === 0 }))
    });
  }
  report(cancelToken.cancelled ? 'cancelled' : 'completed', null, null, true);
  return { discovered, imported, skipped, skippedAlreadyScanned, skippedUnrecognized, duplicatesResolved: 0, errors, subtitleSearchLogs, invalidFiles, duplicateGroups, scannedRoots, cancelled: Boolean(cancelToken.cancelled) };
}
module.exports = { connectedDrives, scanWholeSystem, within, shouldSkipDirectory: name => SKIP.has(name.toLowerCase()) };
