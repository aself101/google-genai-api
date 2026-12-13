#!/usr/bin/env node
// Live battery for the 4.0 spec (docs/specs/google-genai-api-4.0-spec-v0_2_2.md §7.2).
// Runs THROUGH dist/ — the built package — so it tests what ships. `npm run build` first.
//
// PAID. Settles the [VERIFY] items: Nano Banana 3's background, upscale, SVG, mask,
// layers, pixel sizes, 8K, thinking and grounding; 3 Pro's thinking level; the image
// chat (including a mask on the previous turn); video understanding's AGENTIC mode
// and fps; Omni reference videos; the CLI's SVG output. Budget set by Alex: $5-8.
// A running estimate (Google's 2026-12-13 price list) stops the run at --budget.
//
//   node scripts/live-battery-4.0.mjs [--budget 8] [--only B1,B2]
//
// Key: GOOGLE_GENAI_API_KEY. One JSON line per check to stdout and to
// docs/specs/live-4.0-<date>.jsonl; media to test-outputs/live-4.0/ (gitignored).

import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { GoogleGenAIAPI, GoogleGenAIVideoAPI, extractGeminiParts } = await import(path.join(root, 'dist/api.js'));
const { GoogleGenAIOmniAPI } = await import(path.join(root, 'dist/omni-api.js'));
const { GoogleGenAI } = await import('@google/genai');

const argv = process.argv.slice(2);
const flag = (n) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
const only = flag('--only')?.split(',');
const budget = Number(flag('--budget') ?? 8);
const apiKey = process.env.GOOGLE_GENAI_API_KEY;
if (!apiKey) throw new Error('GOOGLE_GENAI_API_KEY not set');

const date = new Date().toISOString().slice(0, 10);
const out = path.join(root, 'test-outputs/live-4.0');
const record = path.join(root, `docs/specs/live-4.0-${date}.jsonl`);
mkdirSync(out, { recursive: true });

const NB3 = 'gemini-nano-banana-3';
const images = new GoogleGenAIAPI(apiKey, 'error');
const imagesWarn = new GoogleGenAIAPI(apiKey, 'error', { capabilityValidation: 'warn' });
const omni = new GoogleGenAIOmniAPI(apiKey, 'error');
const omniWarn = new GoogleGenAIOmniAPI(apiKey, 'error', { capabilityValidation: 'warn' });
const video = new GoogleGenAIVideoAPI(apiKey, 'error');

// ---- estimates (2026-12-13 price list) ----
const NB3_PRICE = { '1K': 0.0336, '2K': 0.0504, '4K': 0.113, '8K': 0.3402 };
const PRO_1K = 0.134;
const OMNI_360P_PER_S = 0.023;
let spent = 0;

// ---- media inspection ----
function imageInfo(buf) {
  if (buf[0] === 0x89 && buf[1] === 0x50) return { fmt: 'png', w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), colorType: buf[25] };
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    for (let i = 2; i < buf.length - 9;) {
      if (buf[i] !== 0xff) { i++; continue; }
      const m = buf[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { fmt: 'jpeg', h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      i += 2 + buf.readUInt16BE(i + 2);
    }
    return { fmt: 'jpeg' };
  }
  const head = buf.subarray(0, 200).toString('utf8');
  if (head.includes('<svg') || head.includes('<?xml')) return { fmt: 'svg', bytes: buf.length };
  return { fmt: 'unknown' };
}
function mp4Seconds(buf) {
  const i = buf.indexOf('mvhd');
  if (i < 0) return undefined;
  const v = buf[i + 4];
  const [scale, dur] = v === 1 ? [buf.readUInt32BE(i + 24), Number(buf.readBigUInt64BE(i + 28))] : [buf.readUInt32BE(i + 16), buf.readUInt32BE(i + 20)];
  return scale ? Math.round((dur / scale) * 100) / 100 : undefined;
}

/** A grayscale PNG: white inside the centre square (half the side), black elsewhere. */
function maskPng(w, h) {
  const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type, data) => { const t = Buffer.from(type); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const inside = x >= w / 4 && x < (3 * w) / 4 && y >= h / 4 && y < (3 * h) / 4;
    raw[y * (w + 1) + 1 + x] = inside ? 255 : 0;
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// ---- harness ----
const results = {};
function log(row) {
  const line = JSON.stringify({ ...row, spentEstimate: Math.round(spent * 1000) / 1000 });
  console.log(line);
  appendFileSync(record, line + '\n');
}
async function check(id, cost, fn) {
  if (only && !only.includes(id)) return;
  if (spent + cost > budget) { log({ id, status: 'SKIPPED_BUDGET' }); return; }
  const t = Date.now();
  try {
    const res = await fn();
    spent += cost;
    results[id] = res;
    log({ id, status: res?.pass === false ? 'FAIL' : 'PASS', ms: Date.now() - t, ...res?.log });
  } catch (e) {
    // A refusal before generation is not billed; anything else is assumed billed.
    const billed = !/ValidationError/.test(e?.name ?? '') && e?.status !== 400;
    if (billed) spent += cost;
    log({ id, status: 'ERROR', ms: Date.now() - t, name: e?.name, httpStatus: e?.status, classification: e?.classification, message: String(e?.message).slice(0, 400) });
    if (e?.status === 402) { console.error('402: prepaid credits depleted; stopping.'); process.exit(1); }
  }
}
function save(name, part) {
  const buf = Buffer.from(part.data, 'base64');
  const ext = part.mimeType === 'image/svg+xml' ? 'svg' : part.mimeType === 'image/png' ? 'png' : 'jpg';
  const file = path.join(out, `${name}.${ext}`);
  writeFileSync(file, buf);
  return { file, buf, info: imageInfo(buf), mimeType: part.mimeType };
}
const imgs = (r) => extractGeminiParts(r).filter((p) => p.type === 'image');
const finish = (r) => r.candidates?.[0]?.finishReason;
const inline = (s) => ({ mimeType: s.mimeType, data: s.buf.toString('base64') });

// ===================== Nano Banana 3 =====================
await check('B1-transparent', NB3_PRICE['1K'], async () => {
  const r = await images.generateWithGemini({ model: NB3, prompt: 'A brass steampunk compass game icon, crisp silhouette edges, no outline, no shadow', background: 'TRANSPARENT', aspectRatio: '1:1' });
  const s = save('B1-transparent', imgs(r)[0]);
  return { pass: s.info.fmt === 'png' && s.info.colorType === 6, s, log: { mime: s.mimeType, ...s.info, finish: finish(r) } };
});
await check('B2-opaque', NB3_PRICE['1K'], async () => {
  const r = await images.generateWithGemini({ model: NB3, prompt: 'A still life of three pears on a wooden table, soft window light', background: 'OPAQUE', aspectRatio: '1:1' });
  const s = save('B2-opaque', imgs(r)[0]);
  return { pass: s.info.fmt === 'jpeg', s, log: { mime: s.mimeType, ...s.info } };
});
await check('B3-auto', NB3_PRICE['1K'], async () => {
  const r = await images.generateWithGemini({ model: NB3, prompt: 'A sticker of a smiling cactus, isolated', background: 'AUTO' });
  const s = save('B3-auto', imgs(r)[0]);
  return { s, log: { mime: s.mimeType, ...s.info } };
});
await check('B4-pixel-size', NB3_PRICE['1K'], async () => {
  const r = await images.generateWithGemini({ model: NB3, prompt: 'A quiet harbour at dawn, fishing boats', imageSize: '1024x1536' });
  const s = save('B4-pixel-size', imgs(r)[0]);
  return { pass: s.info.w === 1024 && s.info.h === 1536, s, log: { mime: s.mimeType, ...s.info } };
});
await check('B5-upscale-2K', NB3_PRICE['2K'], async () => {
  const src = results['B2-opaque']?.s; if (!src) throw new Error('needs B2');
  const r = await images.generateWithGemini({ model: NB3, task: 'UPSCALE', imageSize: '2K', inputImages: [inline(src)] });
  const parts = imgs(r); const s = save('B5-upscale-2K', parts[0]);
  return { pass: parts.length === 1 && s.info.w === 2048, s, log: { outputs: parts.length, mime: s.mimeType, ...s.info, from: `${src.info.w}x${src.info.h}` } };
});
await check('B6-upscale-8K', NB3_PRICE['8K'], async () => {
  const src = results['B5-upscale-2K']?.s; if (!src) throw new Error('needs B5');
  const r = await images.generateWithGemini({ model: NB3, task: 'UPSCALE', imageSize: '8K', inputImages: [inline(src)] });
  const s = save('B6-upscale-8K', imgs(r)[0]);
  return { pass: (s.info.w ?? 0) >= 8000, s, log: { mime: s.mimeType, ...s.info, bytes: s.buf.length } };
});
await check('B7-svg', NB3_PRICE['1K'] + 0.03, async () => {
  const r = await images.generateWithGemini({ model: NB3, task: 'SVG_LAYERING', prompt: 'A minimalist poster: a bold orange sun over navy waves, title "TIDE"', aspectRatio: '3:4' });
  const parts = imgs(r);
  const mimes = parts.map((p) => p.mimeType);
  parts.forEach((p, i) => save(`B7-svg-${i}`, p));
  return { pass: mimes.includes('image/svg+xml'), log: { mimes } };
});
await check('B8-mask', NB3_PRICE['1K'], async () => {
  const base = results['B4-pixel-size']?.s; if (!base) throw new Error('needs B4');
  const mask = maskPng(base.info.w, base.info.h);
  writeFileSync(path.join(out, 'B8-mask-input.png'), mask);
  const r = await images.generateWithGemini({ model: NB3, prompt: 'Replace whatever is in the masked area with a red hot-air balloon', inputImages: [inline(base)], mask: { mimeType: 'image/png', data: mask.toString('base64') } });
  const s = save('B8-mask', imgs(r)[0]);
  return { pass: s.info.w === base.info.w && s.info.h === base.info.h, log: { mime: s.mimeType, ...s.info } };
});
await check('B9-layers', NB3_PRICE['1K'] * 3, async () => {
  const src = results['B2-opaque']?.s; if (!src) throw new Error('needs B2');
  const r = await images.generateWithGemini({ model: NB3, thinkingLevel: 'HIGH', background: 'AUTO', aspectRatio: '1:1', inputImages: [inline(src)],
    prompt: 'Decompose this image into 3 separate full-canvas registered layers, keeping every element at its exact original pixel coordinates and scale: (1) the clean, fully inpainted table and background with the pears removed, (2) the pears isolated on a transparent background, (3) any remaining foreground object isolated on a transparent background.' });
  const parts = imgs(r);
  const infos = parts.map((p, i) => save(`B9-layer-${i}`, p).info);
  return { pass: parts.length >= 2, log: { layers: parts.length, formats: infos.map((x) => `${x.fmt}${x.colorType === 6 ? '+alpha' : ''}`) } };
});
await check('B10-8K', NB3_PRICE['8K'], async () => {
  const r = await images.generateWithGemini({ model: NB3, prompt: 'A detailed botanical illustration of a fern frond', imageSize: '8K', aspectRatio: '1:1' });
  const s = save('B10-8K', imgs(r)[0]);
  return { pass: (s.info.w ?? 0) >= 8000, log: { ...s.info, bytes: s.buf.length } };
});
for (const level of ['MINIMAL', 'HIGH']) {
  await check(`B11-thinking-${level}`, NB3_PRICE['1K'], async () => {
    const r = await images.generateWithGemini({ model: NB3, prompt: 'A red bicycle against a white wall', thinkingLevel: level });
    return { pass: imgs(r).length === 1, log: { thoughtsTokens: r.usageMetadata?.thoughtsTokenCount } };
  });
}
await check('B12-grounding-nb3', NB3_PRICE['1K'], async () => {
  const r = await images.generateWithGemini({ model: NB3, prompt: 'A detailed painting of a Timareta butterfly resting on a flower', googleSearch: ['web', 'image'] });
  const g = r.candidates?.[0]?.groundingMetadata;
  const chunks = g?.groundingChunks ?? [];
  return { pass: imgs(r).length === 1, log: { groundingKeys: Object.keys(g ?? {}), chunkKinds: chunks.map((c) => Object.keys(c)[0]), imageChunkKeys: Object.keys(chunks.find((c) => c.image)?.image ?? {}) } };
});
await check('B13-grounding-pro', PRO_1K, async () => {
  const r = await images.generateWithGemini({ model: 'gemini-3-pro-image', prompt: 'An infographic of today’s weather in Paris', googleSearch: ['web'] });
  return { pass: imgs(r).length >= 1, log: { groundingKeys: Object.keys(r.candidates?.[0]?.groundingMetadata ?? {}) } };
});
await check('B14-pro-thinking', PRO_1K, async () => {
  // Warn mode: the row lists no level; does Google take one?
  const r = await imagesWarn.generateWithGemini({ model: 'gemini-3-pro-image', prompt: 'A blue teapot', thinkingLevel: 'HIGH' });
  return { log: { accepted: true, images: imgs(r).length } };
});

// ===================== chat =====================
await check('B15-chat', NB3_PRICE['1K'] * 3, async () => {
  const chat = images.startChat({ model: NB3 });
  const r1 = await chat.send({ prompt: 'A watercolor fox sitting in a forest clearing', aspectRatio: '1:1' });
  const r2 = await chat.send({ prompt: 'Give the fox a red scarf. Keep everything else the same.' });
  const r3 = await chat.send({ prompt: 'Now make it winter, with snow on the ground.' });
  [r1, r2, r3].forEach((r, i) => imgs(r)[0] && save(`B15-chat-${i + 1}`, imgs(r)[0]));
  return { pass: [r1, r2, r3].every((r) => imgs(r).length >= 1), log: { turns: 3, history: chat.getHistory().length } };
});
await check('B16-chat-mask-previous-turn', NB3_PRICE['1K'] * 2, async () => {
  // The package refuses a mask with no input image (shape rule). Does Google take
  // the previous model turn as the base? Raw SDK chat, bypassing the package.
  const ai = new GoogleGenAI({ apiKey, vertexai: false, apiVersion: 'v1beta' });
  const chat = ai.chats.create({ model: NB3 });
  const cfg = { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: '1:1' } };
  const r1 = await chat.sendMessage({ message: 'A plain white mug on a wooden desk', config: cfg });
  const first = (r1.candidates?.[0]?.content?.parts ?? []).find((p) => p.inlineData && !p.thought);
  const dims = imageInfo(Buffer.from(first.inlineData.data, 'base64'));
  const mask = maskPng(dims.w, dims.h);
  const r2 = await chat.sendMessage({ message: [{ text: 'Paint the masked area bright green' }, { inlineData: { mimeType: 'image/png', data: mask.toString('base64') }, imageMetadata: { referenceType: 'MASK' } }], config: cfg });
  const out2 = (r2.candidates?.[0]?.content?.parts ?? []).filter((p) => p.inlineData && !p.thought);
  return { log: { firstDims: `${dims.w}x${dims.h}`, maskTurnImages: out2.length, finish: r2.candidates?.[0]?.finishReason } };
});

// ===================== Omni + video understanding =====================
const clips = [];
for (const [i, prompt] of ['A ballet dancer spins once in an empty studio, single continuous shot', 'A golden retriever runs across a beach, single continuous shot'].entries()) {
  await check(`B17-clip-${i + 1}`, OMNI_360P_PER_S * 3, async () => {
    const r = await omni.generate({ prompt, resolution: '360p', durationSeconds: 3 });
    const file = path.join(out, `B17-clip-${i + 1}.mp4`);
    await omni.saveVideo(r, file);
    clips.push(file);
    return { log: { seconds: mp4Seconds(readFileSync(file)) } };
  });
}
let uploaded = [];
await check('B18-upload', 0, async () => {
  for (const f of clips) uploaded.push(await video.uploadVideoFile(f));
  return { pass: uploaded.length === clips.length, log: { files: uploaded.length } };
});
const vu = (params) => video.generateFromVideo({ prompt: 'Describe what happens in this video in one sentence.', fileUri: uploaded[0].uri, mimeType: uploaded[0].mimeType, ...params });
const toolParts = (r) => (r.candidates?.[0]?.content?.parts ?? []).filter((p) => p.toolCall || p.toolResponse).length;
await check('B19-video-agentic', 0.01, async () => {
  const r = await vu({ mediaProcessing: 'AGENTIC' });
  return { log: { toolParts: toolParts(r), text: r.candidates?.[0]?.content?.parts?.find((p) => p.text)?.text?.slice(0, 160) } };
});
await check('B20-video-fps', 0.01, async () => {
  const r = await vu({ videoMetadata: { fps: 0.5 } });
  return { log: { promptTokens: r.usageMetadata?.promptTokenCount } };
});
await check('B21-video-agentic-clipped', 0.01, async () => {
  const r = await vu({ mediaProcessing: 'AGENTIC', videoMetadata: { startOffset: '0s', endOffset: '2s', fps: 2 } });
  return { log: { accepted: true, toolParts: toolParts(r) } };
});
const refs = () => uploaded.map((u) => ({ uri: u.uri, mimeType: u.mimeType }));
await check('B22-omni-2-refs-8s', OMNI_360P_PER_S * 8, async () => {
  const r = await omni.generate({ prompt: 'The dancer from the first reference video and the dog from the second play together in a sunny park', referenceVideos: refs(), resolution: '360p', durationSeconds: 8 });
  const file = path.join(out, 'B22-refs.mp4'); await omni.saveVideo(r, file);
  return { log: { seconds: mp4Seconds(readFileSync(file)) } };
});
await check('B23-omni-2-refs-12s', OMNI_360P_PER_S * 12, async () => {
  // Expected refusal (1 reference over 10 s); sent in warn mode to see Google's answer.
  const r = await omniWarn.generate({ prompt: 'The dancer and the dog from the reference videos in a park', referenceVideos: refs(), resolution: '360p', durationSeconds: 12 });
  return { pass: false, log: { note: 'Google ACCEPTED 2 references at 12 s', interactionId: r.interactionId } };
});
await check('B24-omni-4-refs', OMNI_360P_PER_S * 8, async () => {
  const four = [...refs(), ...refs()];
  const r = await omniWarn.generate({ prompt: 'Use all four reference videos', referenceVideos: four, resolution: '360p', durationSeconds: 8 });
  return { pass: false, log: { note: 'Google ACCEPTED 4 references', interactionId: r.interactionId } };
});
await check('B25-video-cleanup', 0, async () => {
  for (const u of uploaded) await video.deleteVideoFile(u.uri);
  return { log: { deleted: uploaded.length } };
});

// ===================== CLI =====================
await check('B26-cli-svg', NB3_PRICE['1K'] + 0.03, async () => {
  const dir = path.join(out, 'cli');
  const r = spawnSync(process.execPath, [path.join(root, 'dist/cli.js'), '--model', NB3, '--task', 'SVG_LAYERING', '--prompt', 'A simple badge reading "OK"', '--output-dir', dir, '--log-level', 'error'], { encoding: 'utf8', env: process.env, timeout: 600000 });
  const files = spawnSync('ls', ['-1', path.join(dir, NB3)], { encoding: 'utf8' }).stdout.trim().split('\n');
  return { pass: r.status === 0 && files.some((f) => f.endsWith('.svg')), log: { exit: r.status, files, stderr: r.stderr.slice(0, 300) } };
});

// ===================== round 2: the Interactions path (spec D41) =====================
await check('R1-interaction', NB3_PRICE['1K'], async () => {
  const r = await images.generateWithInteractions({ model: NB3, prompt: 'A watercolor fox sitting in a forest clearing', aspectRatio: '1:1' });
  const s = save('R1-interaction', r.images[0]);
  return { pass: Boolean(r.interactionId) && r.images.length >= 1, r, log: { interactionId: r.interactionId, images: r.images.length, ...s.info } };
});
await check('R2-continue', NB3_PRICE['1K'], async () => {
  const prev = results['R1-interaction']?.r; if (!prev) throw new Error('needs R1');
  const r = await images.generateWithInteractions({ model: NB3, prompt: 'Give the fox a red scarf. Keep everything else the same.', previousInteractionId: prev.interactionId });
  const s = save('R2-continue', r.images[0]);
  return { pass: r.images.length >= 1 && r.interactionId !== prev.interactionId, r, log: { interactionId: r.interactionId, ...s.info } };
});
await check('R3-upscale-previous', NB3_PRICE['2K'], async () => {
  const prev = results['R2-continue']?.r; if (!prev) throw new Error('needs R2');
  const r = await images.generateWithInteractions({ model: NB3, task: 'UPSCALE', imageSize: '2K', previousInteractionId: prev.interactionId });
  const s = save('R3-upscale-previous', r.images[0]);
  return { pass: s.info.w === 2048, log: { images: r.images.length, ...s.info } };
});
await check('R4-png-opaque', NB3_PRICE['1K'], async () => {
  const r = await images.generateWithInteractions({ model: NB3, prompt: 'Three pears on a wooden table', background: 'OPAQUE', outputMimeType: 'image/png' });
  const s = save('R4-png-opaque', r.images[0]);
  return { pass: s.info.fmt === 'png', log: { ...s.info } };
});
await check('R5-layers-interactions', NB3_PRICE['1K'] * 3, async () => {
  const src = results['B2-opaque']?.s ?? { mimeType: 'image/jpeg', buf: readFileSync(path.join(out, 'B2-opaque.jpg')) };
  const r = await images.generateWithInteractions({ model: NB3, thinkingLevel: 'HIGH', aspectRatio: '1:1', outputMimeType: 'image/png', inputImages: [inline(src)],
    prompt: 'Decompose this image into 3 separate full-canvas registered layers: (1) the inpainted table and background with the pears removed, (2) the pears on a transparent background, (3) any other object on a transparent background.' });
  const infos = r.images.map((im, i) => save(`R5-layer-${i}`, im).info);
  return { pass: r.images.length >= 2, log: { layers: r.images.length, formats: infos.map((x) => `${x.fmt}${x.colorType === 6 ? '+alpha' : ''}`) } };
});
for (const level of ['MINIMAL', 'LOW', 'MEDIUM']) {
  await check(`R6-pro-thinking-${level}`, PRO_1K, async () => {
    const r = await imagesWarn.generateWithGemini({ model: 'gemini-3-pro-image', prompt: 'A blue teapot', thinkingLevel: level });
    return { log: { accepted: true, images: imgs(r).length } };
  });
}
await check('R7-cli-interactions', NB3_PRICE['1K'] * 2, async () => {
  const dir = path.join(out, 'cli-int');
  const a = spawnSync(process.execPath, [path.join(root, 'dist/cli.js'), '--model', NB3, '--interactions', '--prompt', 'A paper boat on a pond', '--output-dir', dir, '--log-level', 'error'], { encoding: 'utf8', env: process.env, timeout: 600000 });
  const id = /--image-previous (\S+)$/m.exec(a.stdout)?.[1];
  const b = id ? spawnSync(process.execPath, [path.join(root, 'dist/cli.js'), '--model', NB3, '--image-previous', id, '--prompt', 'Make the boat red', '--output-dir', dir, '--log-level', 'error'], { encoding: 'utf8', env: process.env, timeout: 600000 }) : undefined;
  return { pass: a.status === 0 && b?.status === 0, log: { exitA: a.status, interactionId: id, exitB: b?.status, stderr: (a.stderr + (b?.stderr ?? '')).slice(0, 300) } };
});

log({ id: 'END', status: 'DONE', results: Object.keys(results).length });
