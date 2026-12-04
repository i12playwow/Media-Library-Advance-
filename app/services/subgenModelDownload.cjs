'use strict';
// Downloads Faster-Whisper CTranslate2 models straight from Hugging Face into
// the FWXXL model layout — pure Node, no Python, with per-byte progress
// events shaped like the previous Python downloader's payload so the
// renderer UI keeps working unchanged.
const fs = require('node:fs');
const path = require('node:path');

const MODEL_REPOSITORIES = {
  small: 'Systran/faster-whisper-small',
  medium: 'Systran/faster-whisper-medium',
  'large-v3': 'Systran/faster-whisper-large-v3'
};
const REQUIRED_FILES = ['config.json', 'model.bin', 'tokenizer.json'];
const OPTIONAL_FILES = ['preprocessor_config.json', 'vocabulary.txt', 'vocabulary.json'];
const PROGRESS_INTERVAL_MS = 100;

function resolveFileUrl(repoId, fileName) {
  return `https://huggingface.co/${repoId}/resolve/main/${fileName}`;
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

// Streams one model into `modelsRoot/faster-whisper-<model>`. Emits progress
// objects matching the renderer's SubtitleModelDownloadProgress contract.
async function downloadModel({ modelsRoot, model, onProgress, marker = '.mla-ready.json' }) {
  const repoId = MODEL_REPOSITORIES[model];
  if (!repoId) {
    throw new Error(`Unsupported Whisper model: ${model}.`);
  }
  const modelDir = path.join(modelsRoot, `faster-whisper-${model}`);
  fs.mkdirSync(modelDir, { recursive: true });

  const files = [...REQUIRED_FILES, ...OPTIONAL_FILES];
  onProgress?.({
    model, stage: 'starting', fileName: null, filesCompleted: 0, totalFiles: 0,
    downloadedBytes: 0, totalBytes: null, percent: 0,
    message: 'Connecting to the model download server...'
  });

  // Discover which files exist and their sizes so progress percentages are
  // stable across the whole download.
  const present = [];
  for (const file of files) {
    const size = await fetchFileSize(resolveFileUrl(repoId, file));
    if (size !== null) {
      present.push({ name: file, size });
    }
  }
  const missingRequired = REQUIRED_FILES.filter(file => !present.some(entry => entry.name === file));
  if (missingRequired.length > 0) {
    throw new Error(`${repoId} is missing required model files: ${missingRequired.join(', ')}.`);
  }
  const totalBytes = present.reduce((sum, entry) => sum + entry.size, 0);
  let filesCompleted = 0;
  let completedBytes = 0;
  let lastEmit = 0;

  const emit = (force, fileName, currentBytes, currentTotal, message, stage = 'downloading') => {
    const now = Date.now();
    if (!force && stage === 'downloading' && now - lastEmit < PROGRESS_INTERVAL_MS) {
      return;
    }
    lastEmit = now;
    onProgress?.({
      model,
      stage,
      fileName,
      filesCompleted,
      totalFiles: present.length,
      downloadedBytes: completedBytes + Math.max(0, currentBytes),
      totalBytes: totalBytes > 0 ? totalBytes : null,
      percent: totalBytes > 0
        ? Math.max(0, Math.min(100, Math.round(((completedBytes + Math.max(0, currentBytes)) / totalBytes) * 100)))
        : present.length > 0
          ? Math.max(0, Math.min(100, Math.round((filesCompleted / present.length) * 100)))
          : 0,
      message
    });
  };

  for (const entry of present) {
    const targetPath = path.join(modelDir, entry.name);
    const alreadyThere = (() => {
      try {
        const stat = fs.statSync(targetPath);
        return stat.isFile() && stat.size === entry.size;
      } catch {
        return false;
      }
    })();
    if (!alreadyThere) {
      emit(true, entry.name, 0, entry.size, `Downloading ${entry.name}`);
      try { fs.unlinkSync(`${targetPath}.part`); } catch { /* not present */ }
      let downloaded = 0;
      const response = await fetch(resolveFileUrl(repoId, entry.name), { signal: AbortSignal.timeout(60_000) });
      if (!response.ok || !response.body) {
        throw new Error(`Download ${resolveFileUrl(repoId, entry.name)} failed with status ${response.status}.`);
      }
      const write = fs.createWriteStream(`${targetPath}.part`);
      for await (const chunk of response.body) {
        downloaded += chunk.length;
        if (!write.write(chunk)) {
          await new Promise(resolve => write.once('drain', resolve));
        }
        emit(false, entry.name, downloaded, entry.size, `Downloading ${entry.name}`);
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
    emit(true, entry.name, entry.size, entry.size, `Downloaded ${entry.name}`);
  }

  fs.writeFileSync(path.join(modelDir, marker), JSON.stringify({
    model,
    repoId,
    downloadedAt: Math.floor(Date.now() / 1000),
    fileCount: present.length
  }));
  emit(true, null, 0, null, `${model} download completed.`, 'completed');
  return { modelDir, totalBytes };
}

module.exports = { MODEL_REPOSITORIES, downloadModel };
