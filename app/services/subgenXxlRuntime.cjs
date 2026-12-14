'use strict';
// Runtime helpers for the Faster-Whisper-XXL (Purfview whisper-standalone-win)
// Sub-Gen engine. FWXXL is a self-contained binary — no Python install is
// needed. Models are CTranslate2 directories; FWXXL resolves them under
// `--model_dir <root>` as `faster-whisper-<model>` (its own naming scheme).
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const SUPPORTED_MODELS = ['small', 'medium', 'large-v3'];
const MODEL_DIR_PREFIX = 'faster-whisper-';
const MODEL_READY_MARKER = '.mla-ready.json';
const REQUIRED_MODEL_FILES = ['config.json', 'model.bin', 'tokenizer.json'];
const BINARY_NAME = 'Faster-Whisper-XXL.exe';

function modelsRoot(app) {
  return process.env.MLA_SUBGEN_MODELS_DIR?.trim() || path.join(app.getPath('userData'), 'subgen-models');
}

function requireSupportedModel(model) {
  if (!SUPPORTED_MODELS.includes(model)) {
    throw new Error(`Unsupported Whisper model: ${model}. Supported: ${SUPPORTED_MODELS.join(', ')}.`);
  }
  return model;
}

// Locates the FWXXL executable. Order: explicit env override (may point at
// the exe itself or a folder containing it), the app's resources folder
// (dev checkout: resources/subgen-xxl/), then the user profile folder so a
// packaged install can drop the binary there without touching app files.
function xxlBinaryPath(app) {
  const candidates = [];
  const envPath = process.env.MLA_SUBGEN_XXL_PATH?.trim();
  if (envPath) {
    candidates.push(envPath, path.join(envPath, BINARY_NAME));
  }
  const folders = [
    path.join(app.getAppPath(), 'resources', 'subgen-xxl'),
    path.join(app.getPath('userData'), 'subgen-xxl'),
    process.env.APPDATA ? path.join(process.env.APPDATA, 'medialibrary-plus', 'subgen-xxl') : null
  ].filter(Boolean);
  for (const folder of folders) {
    candidates.push(path.join(folder, BINARY_NAME));
  }
  return candidates.find(candidate => {
    try { return fs.statSync(candidate).isFile(); } catch { return false; }
  }) ?? candidates[0];
}

function xxlMissingMessage(app) {
  return `Faster-Whisper-XXL.exe was not found. Place it (unzipped from the Purfview whisper-standalone-win release) in ${path.join(app.getPath('userData'), 'subgen-xxl')}, resources${path.sep}subgen-xxl, or set MLA_SUBGEN_XXL_PATH to its folder.`;
}

// FWXXL looks for models as `<model_dir>/faster-whisper-<model>`.
function modelDirectory(app, model) {
  return path.join(modelsRoot(app), MODEL_DIR_PREFIX + model);
}

// Models downloaded by the previous Python engine lived directly under
// `<modelsRoot>/<model>` — identical files, different folder name. Renaming
// into the FWXXL layout reuses them without re-downloading.
function migrateLegacyModel(app, model) {
  const target = modelDirectory(app, model);
  if (fs.existsSync(target)) {
    return target;
  }
  const legacy = path.join(modelsRoot(app), model);
  try {
    if (fs.existsSync(legacy)) {
      fs.renameSync(legacy, target);
    }
  } catch {
    // Non-fatal: availability falls through to false and the model can be
    // re-downloaded into the FWXXL layout.
  }
  return target;
}

function isModelAvailable(directory) {
  return [...REQUIRED_MODEL_FILES, MODEL_READY_MARKER].every(file => {
    try {
      const stat = fs.statSync(path.join(directory, file));
      return stat.isFile() && stat.size > 0;
    } catch {
      return false;
    }
  });
}

function checkModel(app, model) {
  requireSupportedModel(model);
  const directory = migrateLegacyModel(app, model);
  const available = isModelAvailable(directory);
  return {
    model,
    available,
    modelPath: available ? directory : null,
    message: available ? null : `${model} is not downloaded yet.`
  };
}

// FWXXL writes `<input-basename>.srt` into `--output_dir`; `--model` accepts
// a known name, which is then resolved against `--model_dir`.
function buildGenerateArgs({ input, outputDir, model, modelsRoot, language, device }) {
  requireSupportedModel(model);
  const args = [
    '--model', model,
    '--model_dir', modelsRoot,
    '--output_dir', outputDir,
    '--output_format', 'srt',
    '--task', 'transcribe'
  ];
  if (device) {
    args.push('--device', device);
  }
  if (language && language !== 'auto') {
    args.push('--language', language);
  }
  args.push(input);
  return args;
}

// CUDA probe: FWXXL's --device only understands cpu/cuda/cuda:N — it does NOT
// support AMD/Intel iGPUs. So "GPU on" is meaningful only when an NVIDIA card
// is actually present. nvidia-smi ships with every NVIDIA driver install, so
// running it once (with a short timeout) is the cheapest reliable check.
// Result is cached for the app session; a GPU added later just needs an app
// restart to be picked up.
let cudaProbeCache = undefined;

function detectCudaDevice(timeoutMs = 3000) {
  if (cudaProbeCache !== undefined) {
    return cudaProbeCache;
  }
  try {
    const { execFileSync } = require('node:child_process');
    execFileSync('nvidia-smi', ['--query-gpu=name', '--format=csv,noheader'], {
      timeout: timeoutMs,
      windowsHide: true
    });
    cudaProbeCache = 'cuda';
  } catch {
    cudaProbeCache = null;
  }
  return cudaProbeCache;
}

function spawnXxl(app, args, options = {}) {
  const executable = xxlBinaryPath(app);
  return spawn(executable, args, {
    ...options,
    cwd: path.dirname(executable),
    windowsHide: true
  });
}

module.exports = {
  SUPPORTED_MODELS,
  MODEL_DIR_PREFIX,
  MODEL_READY_MARKER,
  REQUIRED_MODEL_FILES,
  modelsRoot,
  xxlBinaryPath,
  xxlMissingMessage,
  modelDirectory,
  migrateLegacyModel,
  isModelAvailable,
  checkModel,
  detectCudaDevice,
  buildGenerateArgs,
  spawnXxl
};
