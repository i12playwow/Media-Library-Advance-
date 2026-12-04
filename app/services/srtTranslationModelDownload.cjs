'use strict';
// Downloads the M2M100 ONNX translation model from Hugging Face into
// <translate-models>/m2m100-418M — the same streaming, resumable approach the
// Sub-Gen model downloader uses, with progress shaped for the renderer.
const fs = require('node:fs');
const path = require('node:path');
const engine = require('./srtTranslateEngine.cjs');

const MODEL_REPOSITORY = engine.MODEL_ID; // Xenova/m2m100-418M
const PROGRESS_INTERVAL_MS = 100;

function resolveFileUrl(fileName) {
  return `https://huggingface.co/${MODEL_REPOSITORY}/resolve/main/${fileName}`;
}

async function fetchFileSize(url) {
  const response = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(30_000) });
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`HEAD ${url} failed with status ${response.status}.`);
  }
  const length = Number(response.headers.get('content-length'));
  return Number.isFinite(length) && length > 0 ? length : null;
}

async function downloadModel({ modelsRoot, onProgress }) {
  const modelDir = path.join(modelsRoot, engine.MODEL_NAME);
  fs.mkdirSync(modelDir, { recursive: true });

  const files = [...engine.REQUIRED_MODEL_FILES];
  onProgress?.({
    stage: 'starting', fileName: null, filesCompleted: 0, totalFiles: 0,
    downloadedBytes: 0, totalBytes: null, percent: 0,
    message: 'Connecting to the model download server...'
  });

  const present = [];
  for (const file of files) {
    const size = await fetchFileSize(resolveFileUrl(file));
    if (size !== null) {
      present.push({ name: file, size });
    }
  }
  const missingRequired = files.filter(file => !present.some(entry => entry.name === file));
  if (missingRequired.length > 0) {
    throw new Error(`${MODEL_REPOSITORY} is missing required model files: ${missingRequired.join(', ')}.`);
  }
  const totalBytes = present.reduce((sum, entry) => sum + entry.size, 0);
  let filesCompleted = 0;
  let completedBytes = 0;
  let lastEmit = 0;

  const emit = (force, fileName, currentBytes, message, stage = 'downloading') => {
    const now = Date.now();
    if (!force && stage === 'downloading' && now - lastEmit < PROGRESS_INTERVAL_MS) {
      return;
    }
    lastEmit = now;
    onProgress?.({
      stage,
      fileName,
      filesCompleted,
      totalFiles: present.length,
      downloadedBytes: completedBytes + Math.max(0, currentBytes),
      totalBytes: totalBytes > 0 ? totalBytes : null,
      percent: totalBytes > 0
        ? Math.max(0, Math.min(100, Math.round(((completedBytes + Math.max(0, currentBytes)) / totalBytes) * 100)))
        : 0,
      message
    });
  };

  for (const entry of present) {
    const targetPath = path.join(modelDir, entry.name);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    const alreadyThere = (() => {
      try {
        const stat = fs.statSync(targetPath);
        return stat.isFile() && stat.size === entry.size;
      } catch {
        return false;
      }
    })();
    if (!alreadyThere) {
      emit(true, entry.name, 0, `Downloading ${entry.name}`);
      try { fs.unlinkSync(`${targetPath}.part`); } catch { /* not present */ }
      let downloaded = 0;
      const response = await fetch(resolveFileUrl(entry.name), { signal: AbortSignal.timeout(60_000) });
      if (!response.ok || !response.body) {
        throw new Error(`Download ${resolveFileUrl(entry.name)} failed with status ${response.status}.`);
      }
      const write = fs.createWriteStream(`${targetPath}.part`);
      for await (const chunk of response.body) {
        downloaded += chunk.length;
        if (!write.write(chunk)) {
          await new Promise(resolve => write.once('drain', resolve));
        }
        emit(false, entry.name, downloaded, `Downloading ${entry.name}`);
      }
      await new Promise((resolve, reject) => {
        write.end(() => resolve());
        write.on('error', reject);
      });
      if (downloaded !== entry.size) {
        throw new Error(`${entry.name} downloaded ${downloaded} bytes, expected ${entry.size}.`);
      }
      fs.renameSync(`${targetPath}.part`, targetPath);
    }
    completedBytes += entry.size;
    filesCompleted += 1;
    emit(true, entry.name, entry.size, `Downloaded ${entry.name}`);
  }

  fs.writeFileSync(path.join(modelDir, engine.MODEL_READY_MARKER), JSON.stringify({
    model: engine.MODEL_NAME,
    repoId: MODEL_REPOSITORY,
    downloadedAt: Math.floor(Date.now() / 1000),
    fileCount: present.length
  }));
  emit(true, null, 0, `${engine.MODEL_NAME} download completed.`, 'completed');
  return { modelDir, totalBytes };
}

module.exports = { MODEL_REPOSITORY, downloadModel };
