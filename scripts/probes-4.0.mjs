#!/usr/bin/env node
const key = process.env.GOOGLE_GENAI_API_KEY;
if (!key) throw new Error("GOOGLE_GENAI_API_KEY not set");
/**
 * 4.0 free probes (spec 4.0 §1.2), run 2026-12-13. Every request here is built
 * so Google refuses it before generating (an invalid combination, a bad enum,
 * a missing file), so none is billed: the record shows 53 refusals and zero
 * images. They answer "does model X take field Y" and "does v1 know field Y".
 * A request that unexpectedly succeeds WOULD be billed, so read the output.
 *
 *   GOOGLE_GENAI_API_KEY=… node scripts/probes-4.0.mjs > docs/specs/probes-4.0-<date>.jsonl
 *
 * Plus a models.list on v1beta and v1, with a bogus-key control.
 */
// ---- probe-models ----
{
const base = 'https://generativelanguage.googleapis.com';
for (const v of ['v1beta', 'v1']) {
  let all = [], page = '';
  do {
    const r = await fetch(`${base}/${v}/models?pageSize=200${page ? `&pageToken=${page}` : ''}`, { headers: { 'x-goog-api-key': key } });
    const j = await r.json();
    if (!r.ok) { console.log(v, r.status, JSON.stringify(j).slice(0, 200)); break; }
    all.push(...(j.models ?? [])); page = j.nextPageToken;
  } while (page);
  const ids = all.map((m) => m.name.replace('models/', ''));
  console.log(v, ids.length, 'models');
  for (const id of ['gemini-nano-banana-3','gemini-nano-banana-2.1','gemini-3.1-flash-image','gemini-3.1-flash-lite-image','gemini-3-pro-image','gemini-3.8-flash','gemini-omni-1.2-flash']) {
    const m = all.find((x) => x.name === `models/${id}`);
    console.log(' ', id, m ? `methods=${(m.supportedGenerationMethods||[]).join(',')} thinking=${m.thinking}` : 'ABSENT');
  }
}
// control: bogus key must fail
const c = await fetch(`${base}/v1beta/models`, { headers: { 'x-goog-api-key': 'AIzaSyBOGUSBOGUSBOGUSBOGUSBOGUSBOGUSBOG' } });
console.log('control bogus key ->', c.status);
}
// ---- probe-reject ----
{
// Free probes: each request is built to be refused before generation.
const png1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
async function call(label, v, model, body) {
  const t = Date.now();
  const r = await fetch(`https://generativelanguage.googleapis.com/${v}/models/${model}:generateContent`, {
    method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  const parts = j.candidates?.[0]?.content?.parts ?? [];
  console.log(JSON.stringify({ script: 'probe-reject', label, status: r.status, ms: Date.now() - t, msg: j.error?.message?.slice(0, 300), images: parts.filter(p => p.inlineData).length, usage: j.usageMetadata?.candidatesTokenCount }));
}
const img = { inlineData: { mimeType: 'image/png', data: png1 } };
await call('P1 upscale+text v1beta', 'v1beta', 'gemini-nano-banana-3', { contents: [{ parts: [img, { text: 'make it bigger' }] }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { task: 'UPSCALE', imageSize: '2K' } } });
await call('P2 upscale+aspect v1beta', 'v1beta', 'gemini-nano-banana-3', { contents: [{ parts: [img] }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { task: 'UPSCALE', imageSize: '2K', aspectRatio: '1:1' } } });
await call('P3 upscale+text v1', 'v1', 'gemini-nano-banana-3', { contents: [{ parts: [img, { text: 'x' }] }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { task: 'UPSCALE', imageSize: '2K' } } });
await call('P4 pixel size + aspect', 'v1beta', 'gemini-nano-banana-3', { contents: [{ parts: [{ text: 'a cat' }] }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { imageSize: '1024x1024', aspectRatio: '1:1' } } });
await call('P5 bogus background', 'v1beta', 'gemini-nano-banana-3', { contents: [{ parts: [{ text: 'a cat' }] }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { background: 'CLEAR' } } });
await call('P6 bogus task', 'v1beta', 'gemini-nano-banana-3', { contents: [{ parts: [{ text: 'a cat' }] }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { task: 'INPAINT' } } });
await call('P7 mask jpeg', 'v1beta', 'gemini-nano-banana-3', { contents: [{ parts: [{ ...img, imageMetadata: { referenceType: 'BASE_IMAGE' } }, { inlineData: { mimeType: 'image/jpeg', data: '/9j/4AAQ' }, imageMetadata: { referenceType: 'MASK' } }, { text: 'edit' }] }], generationConfig: { responseModalities: ['IMAGE'] } });
await call('P8 bogus pixel size', 'v1beta', 'gemini-nano-banana-3', { contents: [{ parts: [{ text: 'a cat' }] }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { imageSize: '99999x99999' } } });
await call('P9 bogus thinkingLevel', 'v1beta', 'gemini-nano-banana-3', { contents: [{ parts: [{ text: 'a cat' }] }], generationConfig: { responseModalities: ['IMAGE'], thinkingConfig: { thinkingLevel: 'SUPER' } } });
await call('P10 mediaProcessing bogus', 'v1beta', 'gemini-3.8-flash', { contents: [{ parts: [{ fileData: { fileUri: 'https://generativelanguage.googleapis.com/v1beta/files/doesnotexist', mimeType: 'video/mp4' }, mediaProcessing: 'AGENTIC', videoMetadata: { fps: 30 } }, { text: 'x' }] }] });
}
// ---- probe-reject2 ----
{
const png1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const img = { inlineData: { mimeType: 'image/png', data: png1 } };
async function call(label, model, body) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  const parts = j.candidates?.[0]?.content?.parts ?? [];
  console.log(JSON.stringify({ script: 'probe-reject2', label, model, status: r.status, msg: j.error?.message?.slice(0, 220), images: parts.filter(p => p.inlineData).length }));
}
for (const m of ['gemini-nano-banana-2.1', 'gemini-3.1-flash-image', 'gemini-3.1-flash-lite-image', 'gemini-3-pro-image']) {
  await call('pixel+aspect', m, { contents: [{ parts: [{ text: 'a cat' }] }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { imageSize: '1024x1024', aspectRatio: '1:1' } } });
  await call('upscale+text', m, { contents: [{ parts: [img, { text: 'x' }] }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { task: 'UPSCALE', imageSize: '2K' } } });
  await call('svg+8K', m, { contents: [{ parts: [{ text: 'x' }] }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { task: 'SVG_LAYERING', imageSize: '8K', aspectRatio: '99:1' } } });
  await call('bg+badratio', m, { contents: [{ parts: [{ text: 'x' }] }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { background: 'TRANSPARENT', aspectRatio: '99:1' } } });
}
await call('nb3 8K+badratio', 'gemini-nano-banana-3', { contents: [{ parts: [{ text: 'x' }] }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { imageSize: '8K', aspectRatio: '99:1' } } });
await call('nb3 512+badratio', 'gemini-nano-banana-3', { contents: [{ parts: [{ text: 'x' }] }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { imageSize: '512', aspectRatio: '99:1' } } });
await call('nb3 15 images', 'gemini-nano-banana-3', { contents: [{ parts: [...Array(15).fill(img), { text: 'x' }] }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '99:1' } } });
await call('nb3 upscale 15 images', 'gemini-nano-banana-3', { contents: [{ parts: Array(15).fill(img) }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { task: 'UPSCALE' } } });
await call('nb3 upscale 1K', 'gemini-nano-banana-3', { contents: [{ parts: [img] }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { task: 'UPSCALE', imageSize: '1K' } } });
}
// ---- probe-reject3 ----
{
const png1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const img = { inlineData: { mimeType: 'image/png', data: png1 } };
async function call(label, model, body) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  const parts = j.candidates?.[0]?.content?.parts ?? [];
  console.log(JSON.stringify({ script: 'probe-reject3', label, model, status: r.status, msg: j.error?.message?.slice(0, 200), images: parts.filter(p => p.inlineData).length }));
}
const gc = (imageConfig, extra = {}) => ({ responseModalities: ['IMAGE'], imageConfig, ...extra });
for (const m of ['gemini-nano-banana-2.1', 'gemini-3.1-flash-image', 'gemini-3-pro-image']) {
  await call('svg+3K', m, { contents: [{ parts: [{ text: 'x' }] }], generationConfig: gc({ task: 'SVG_LAYERING', imageSize: '3K' }) });
  await call('bg+3K', m, { contents: [{ parts: [{ text: 'x' }] }], generationConfig: gc({ background: 'TRANSPARENT', imageSize: '3K' }) });
  await call('mask+3K', m, { contents: [{ parts: [{ ...img, imageMetadata: { referenceType: 'BASE_IMAGE' } }, { ...img, imageMetadata: { referenceType: 'MASK' } }, { text: 'x' }] }], generationConfig: gc({ imageSize: '3K' }) });
  await call('think MEDIUM+3K', m, { contents: [{ parts: [{ text: 'x' }] }], generationConfig: gc({ imageSize: '3K' }, { thinkingConfig: { thinkingLevel: 'MEDIUM' } }) });
  await call('8K', m, { contents: [{ parts: [{ text: 'x' }] }], generationConfig: gc({ imageSize: '8K', background: 'CLEARX' }) });
}
await call('nb3 15 images+3K', 'gemini-nano-banana-3', { contents: [{ parts: [...Array(15).fill(img), { text: 'x' }] }], generationConfig: gc({ imageSize: '3K' }) });
await call('nb3 think LOW+3K', 'gemini-nano-banana-3', { contents: [{ parts: [{ text: 'x' }] }], generationConfig: gc({ imageSize: '3K' }, { thinkingConfig: { thinkingLevel: 'LOW' } }) });
await call('nb3 512 + upscale text', 'gemini-nano-banana-3', { contents: [{ parts: [{ text: 'x' }] }], generationConfig: gc({ imageSize: '512', aspectRatio: '1:1', task: 'SVG_LAYERING' }, {}) , tools: [{ googleSearch: {} }] });
await call('nb3 svg + search tool + 3K', 'gemini-nano-banana-3', { contents: [{ parts: [{ text: 'x' }] }], generationConfig: gc({ task: 'SVG_LAYERING', imageSize: '3K' }), tools: [{ googleSearch: {} }] });
}
// ---- probe-omni ----
{
async function call(label, body) {
  const t = Date.now();
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  const e = Array.isArray(j) ? j[0]?.error : j.error;
  console.log(JSON.stringify({ script: 'probe-omni', label, status: r.status, ms: Date.now() - t, msg: e?.message?.slice(0, 250), id: j.id }));
}
const vid = (n) => ({ type: 'video', uri: `https://generativelanguage.googleapis.com/v1beta/files/nosuchfile${n}`, mime_type: 'video/mp4' });
const fmt = (d) => ({ type: 'video', duration: d, aspect_ratio: '16:9' }); // bad ratio: rejected if reached
await call('4 ref videos, 8s', { model: 'gemini-omni-1.2-flash', input: [vid(1), vid(2), vid(3), vid(4), { type: 'text', text: 'use the reference videos' }], response_format: fmt('8s') });
await call('2 ref videos, 12s', { model: 'gemini-omni-1.2-flash', input: [vid(1), vid(2), { type: 'text', text: 'use the reference videos' }], response_format: fmt('12s') });
await call('2 videos task ref', { model: 'gemini-omni-1.2-flash', input: [vid(1), vid(2), { type: 'text', text: 'x' }], response_format: fmt('8s'), generation_config: { video_config: { task: 'reference_to_video' } } });
}
