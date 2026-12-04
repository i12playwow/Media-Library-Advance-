'use strict';
// Local open-source .srt translation engine. Uses the M2M100 many-to-many
// model (Apache-2.0) through @xenova/transformers + onnxruntime-node, running
// fully offline in the main process — no cloud service, no Python. Models are
// pre-downloaded into <userData>/translate-models by
// srtTranslationModelDownload.cjs; inference never touches the network.
const fs = require('node:fs');
const path = require('node:path');

const MODEL_NAME = 'm2m100-418M';
const MODEL_ID = `Xenova/${MODEL_NAME}`;
const MODEL_READY_MARKER = '.mla-ready.json';

// M2M100 language codes used by the tokenizer (src_lang / tgt_lang).
const SUPPORTED_LANGUAGES = ['zh', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'ru', 'pt', 'it'];
const LANGUAGE_LABELS = {
  zh: 'Chinese',
  en: 'English',
  ja: 'Japanese',
  ko: 'Korean',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  ru: 'Russian',
  pt: 'Portuguese',
  it: 'Italian'
};

const REQUIRED_MODEL_FILES = [
  'config.json',
  'generation_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'special_tokens_map.json',
  'onnx/encoder_model_quantized.onnx',
  'onnx/decoder_model_merged_quantized.onnx'
];

function modelsRoot(app) {
  return process.env.MLA_TRANSLATE_MODELS_DIR?.trim() || path.join(app.getPath('userData'), 'translate-models');
}

function modelDirectory(app) {
  return path.join(modelsRoot(app), MODEL_NAME);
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

function checkModel(app) {
  const directory = modelDirectory(app);
  const available = isModelAvailable(directory);
  return {
    available,
    modelPath: available ? directory : null,
    message: available ? null : `${MODEL_NAME} is not downloaded yet.`
  };
}

function requireSupportedLanguage(language) {
  if (!SUPPORTED_LANGUAGES.includes(language)) {
    throw new Error(`Unsupported translation language: ${language}. Supported: ${SUPPORTED_LANGUAGES.join(', ')}.`);
  }
  return language;
}

// --- SRT parsing -----------------------------------------------------------
const TIME_LINE = /^(\d{2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*$/;

function parseTimestamp(value) {
  const match = TIME_LINE.exec(value.trim());
  if (!match) {
    return null;
  }
  const [, h1, m1, s1, ms1, h2, m2, s2, ms2] = match;
  const toMs = (h, m, s, ms) => Number(h) * 3_600_000 + Number(m) * 60_000 + Number(s) * 1000 + Number(ms.padEnd(3, '0'));
  return { start: toMs(h1, m1, s1, ms1), end: toMs(h2, m2, s2, ms2) };
}

function formatTimestamp(ms) {
  const clamped = Math.max(0, Math.floor(ms));
  const h = Math.floor(clamped / 3_600_000);
  const m = Math.floor((clamped % 3_600_000) / 60_000);
  const s = Math.floor((clamped % 60_000) / 1000);
  const rest = clamped % 1000;
  const pad = (value, width = 2) => String(value).padStart(width, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(rest, 3)}`;
}

// Tolerant SRT parser: accepts CRLF, missing cue numbers, and blank padding.
// Non-SRT input (VTT/ASS) is rejected so callers never mangle foreign formats.
function parseSrt(content) {
  const normalized = content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const cues = [];
  let index = 0;
  while (index < lines.length) {
    if (!lines[index].trim()) {
      index += 1;
      continue;
    }
    let timeLineIndex = TIME_LINE.test(lines[index].trim()) ? index : index + 1;
    if (index + 1 < lines.length && TIME_LINE.test(lines[index + 1].trim())) {
      timeLineIndex = index + 1;
    }
    const times = timeLineIndex < lines.length ? parseTimestamp(lines[timeLineIndex]) : null;
    if (!times) {
      throw new Error(`Not a valid .srt file (bad timing line ${timeLineIndex + 1}).`);
    }
    const textLines = [];
    let cursor = timeLineIndex + 1;
    while (cursor < lines.length && lines[cursor].trim() !== '') {
      textLines.push(lines[cursor]);
      cursor += 1;
    }
    cues.push({
      start: times.start,
      end: times.end,
      text: textLines.join('\n').trim()
    });
    index = cursor;
  }
  if (cues.length === 0) {
    throw new Error('The .srt file contains no subtitle cues.');
  }
  return cues;
}

function serializeSrt(cues) {
  return cues
    .map((cue, position) => {
      const text = cue.text.length > 0 ? cue.text : ' ';
      return `${position + 1}\n${formatTimestamp(cue.start)} --> ${formatTimestamp(cue.end)}\n${text}`;
    })
    .join('\n\n') + '\n';
}

// Cues that carry nothing translatable (empty, digits-only, musical notes,
// pure punctuation) are passed through unchanged.
function isTranslatable(text) {
  const stripped = text.replace(/[\s\d\p{P}\p{S}]+/gu, '');
  return stripped.length > 0;
}

let cachedPipeline = null;
let cachedModelPath = null;

async function loadTranslator(modelPath) {
  if (cachedPipeline && cachedModelPath === modelPath) {
    return cachedPipeline;
  }
  // Loaded lazily so unit tests and IPC registration never pay the
  // onnxruntime startup cost.
  const { pipeline, env } = require('@xenova/transformers');
  env.localModelPath = path.dirname(modelPath);
  env.allowRemoteModels = false;
  cachedPipeline = await pipeline('translation', MODEL_NAME);
  cachedModelPath = modelPath;
  return cachedPipeline;
}

// Translates an .srt payload cue by cue so timestamps are preserved exactly.
// onProgress receives { cueIndex, totalCues, percent }.
async function translateSrt({ srtContent, sourceLanguage, targetLanguage, modelPath, onProgress }) {
  requireSupportedLanguage(targetLanguage);
  const cues = parseSrt(srtContent);
  const source = sourceLanguage && SUPPORTED_LANGUAGES.includes(sourceLanguage)
    ? sourceLanguage
    : null; // null lets M2M100's language auto-detection handle it per cue.
  const translator = await loadTranslator(modelPath);
  const totalCues = cues.length;
  const translated = [];
  for (let i = 0; i < totalCues; i += 1) {
    const cue = cues[i];
    if (!isTranslatable(cue.text)) {
      translated.push({ ...cue });
    } else {
      const options = source ? { src_lang: source, tgt_lang: targetLanguage } : { tgt_lang: targetLanguage };
      const output = await translator(cue.text, options);
      const text = Array.isArray(output) ? output[0]?.translation_text : output?.translation_text;
      translated.push({ ...cue, text: typeof text === 'string' && text.trim() ? text.trim() : cue.text });
    }
    onProgress?.({ cueIndex: i + 1, totalCues, percent: Math.round(((i + 1) / totalCues) * 100) });
  }
  return {
    srtContent: serializeSrt(translated),
    cueCount: totalCues,
    sourceLanguage: source ?? 'auto'
  };
}

module.exports = {
  MODEL_ID,
  MODEL_NAME,
  MODEL_READY_MARKER,
  REQUIRED_MODEL_FILES,
  SUPPORTED_LANGUAGES,
  LANGUAGE_LABELS,
  modelsRoot,
  modelDirectory,
  isModelAvailable,
  checkModel,
  parseTimestamp,
  formatTimestamp,
  parseSrt,
  serializeSrt,
  isTranslatable,
  translateSrt
};
