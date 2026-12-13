/**
 * Wire tests (spec D12).
 *
 * Every other test file mocks `@google/genai`, so it can only check what this
 * package hands a fake. That is how 1.x shipped an `aspectRatio` the SDK
 * silently dropped (spec §1.4). Here the REAL SDK serializes the request and a
 * stubbed `fetch` captures what would go on the wire; the assertions are on the
 * parsed request body.
 *
 * The seam: the SDK resolves the global `fetch` per call (1.30, 2.24 and 2.32;
 * spec §1.5) and its `models` client does not retry without `retryOptions`, so
 * each call is exactly one fetch — asserted, so a retry wrapper can never let a
 * check pass on the wrong request. The Interactions client (Omni) also uses the
 * global `fetch`, but passes a `Request` object rather than `(url, init)`, and
 * DOES retry by default (five calls on a 503, observed 2026-11-08) — which is
 * why the Omni client turns retries off, and why a test below counts calls.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GoogleGenAIAPI, extractGeminiParts } from '../src/api.js';
import { GoogleGenAIOmniAPI } from '../src/omni-api.js';
import { GoogleGenAIVideoAPI } from '../src/video-api.js';
import { DEFAULT_IMAGE_MODEL, MODELS, OMNI_MODELS, OMNI_TIMEOUTS } from '../src/config.js';

interface Captured {
  url: URL;
  method: string;
  body: Record<string, any>;
}

const GEMINI_HOST = 'generativelanguage.googleapis.com';
const IMAGE_OK = {
  candidates: [
    { content: { role: 'model', parts: [{ inlineData: { mimeType: 'image/png', data: 'AAAA' } }] }, finishReason: 'STOP' },
  ],
};

let calls: Captured[];
let nextResponse: () => Response;

function respondJson(status: number, body: unknown): () => Response {
  return () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

beforeEach(() => {
  calls = [];
  nextResponse = respondJson(200, IMAGE_OK);
  vi.stubGlobal('fetch', async (input: string | URL | Request, init: RequestInit = {}) => {
    if (input instanceof Request) {
      const text = await input.clone().text();
      calls.push({ url: new URL(input.url), method: input.method, body: text ? JSON.parse(text) : {} });
    } else {
      calls.push({
        url: new URL(String(input)),
        method: String(init.method),
        body: init.body ? JSON.parse(String(init.body)) : {},
      });
    }
    return nextResponse();
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function api(options?: ConstructorParameters<typeof GoogleGenAIAPI>[2]): GoogleGenAIAPI {
  return new GoogleGenAIAPI('test-key', 'error', options);
}

function only(): Captured {
  expect(calls).toHaveLength(1);
  return calls[0];
}

/** The error a promise rejects with; fails the test if it resolves. */
async function rejection(p: Promise<unknown>): Promise<Error & Record<string, unknown>> {
  try {
    await p;
  } catch (e) {
    return e as Error & Record<string, unknown>;
  }
  throw new Error('expected a rejection');
}

describe('image request on the wire', () => {
  it('model id goes in the URL: …/models/{model}:generateContent', async () => {
    await api().generateWithGemini({ prompt: 'x', model: MODELS.GEMINI_3_PRO });
    const { url, method } = only();
    expect(method).toBe('POST');
    expect(url.host).toBe(GEMINI_HOST);
    expect(url.pathname).toBe('/v1beta/models/gemini-3-pro-image:generateContent');
  });

  it('default model is gemini-nano-banana-2.1', async () => {
    await api().generateWithGemini({ prompt: 'x' });
    expect(only().url.pathname).toBe(`/v1beta/models/${DEFAULT_IMAGE_MODEL}:generateContent`);
  });

  it('prompt → contents[0].parts[0].text', async () => {
    await api().generateWithGemini({ prompt: 'a red apple' });
    const { body } = only();
    expect(body.contents).toEqual([{ role: 'user', parts: [{ text: 'a red apple' }] }]);
  });

  it('inputImages → contents[0].parts[1..].inlineData, order preserved', async () => {
    await api().generateWithGemini({
      prompt: 'combine',
      inputImages: [
        { mimeType: 'image/png', data: 'AAA1' },
        { mimeType: 'image/jpeg', data: 'AAA2' },
        { mimeType: 'image/webp', data: 'AAA3' },
      ],
    });
    const parts = only().body.contents[0].parts;
    expect(parts[0]).toEqual({ text: 'combine' });
    expect(parts.slice(1)).toEqual([
      { inlineData: { mimeType: 'image/png', data: 'AAA1' } },
      { inlineData: { mimeType: 'image/jpeg', data: 'AAA2' } },
      { inlineData: { mimeType: 'image/webp', data: 'AAA3' } },
    ]);
  });

  it('aspectRatio → generationConfig.imageConfig.aspectRatio (the §1.4 fix)', async () => {
    await api().generateWithGemini({ prompt: 'x', aspectRatio: '9:16' });
    const { body } = only();
    expect(body.generationConfig.imageConfig).toEqual({ aspectRatio: '9:16' });
    expect(body.generationConfig).not.toHaveProperty('aspectRatio');
  });

  it('imageSize → generationConfig.imageConfig.imageSize', async () => {
    await api().generateWithGemini({ prompt: 'x', imageSize: '2K' });
    expect(only().body.generationConfig.imageConfig).toEqual({ imageSize: '2K' });
  });

  it('neither passed → no imageConfig at all (model-chosen framing and size, as 1.x delivered)', async () => {
    await api().generateWithGemini({ prompt: 'x' });
    expect(only().body.generationConfig).toEqual({ responseModalities: ['TEXT', 'IMAGE'] });
  });

  it('responseModalities is always ["TEXT","IMAGE"]', async () => {
    await api().generateWithGemini({ prompt: 'x', aspectRatio: '1:1', imageSize: '1K' });
    expect(only().body.generationConfig.responseModalities).toEqual(['TEXT', 'IMAGE']);
  });

  it('unknown model id: same body shape, every caller param sent (spec D3)', async () => {
    const images = Array.from({ length: 20 }, (_, i) => ({ mimeType: 'image/png', data: `IMG${i}` }));
    await api().generateWithGemini({
      prompt: 'x',
      model: 'gemini-9-imaginary',
      aspectRatio: '3:1',
      imageSize: '8K',
      inputImages: images,
    });
    const { url, body } = only();
    expect(url.pathname).toBe('/v1beta/models/gemini-9-imaginary:generateContent');
    expect(body.generationConfig.imageConfig).toEqual({ aspectRatio: '3:1', imageSize: '8K' });
    expect(body.contents[0].parts).toHaveLength(21);
  });

  it('a rejected parameter never reaches the network', async () => {
    await expect(api().generateWithGemini({ prompt: 'x', model: MODELS.GEMINI_3_1_FLASH_LITE, imageSize: '2K' })).rejects.toThrow(
      "Invalid imageSize '2K'"
    );
    expect(calls).toHaveLength(0);
  });

  it('Vertex environment variables do not reroute the request (vertexai: false, spec D5)', async () => {
    vi.stubEnv('GOOGLE_GENAI_USE_VERTEXAI', 'true');
    vi.stubEnv('GOOGLE_GENAI_USE_ENTERPRISE', 'true');
    vi.stubEnv('GOOGLE_CLOUD_PROJECT', 'some-project');
    vi.stubEnv('GOOGLE_CLOUD_LOCATION', 'us-central1');
    await api().generateWithGemini({ prompt: 'x' });
    expect(only().url.host).toBe(GEMINI_HOST);
  });
});

describe('4.0 image parameters on the wire (spec 4.0 D34)', () => {
  const NB3 = MODELS.GEMINI_NANO_BANANA_3;
  const img = (data: string) => ({ mimeType: 'image/png', data });

  it('background and thinkingLevel: sent uppercase, in imageConfig and thinkingConfig', async () => {
    await api().generateWithGemini({ prompt: 'x', model: NB3, background: 'transparent', thinkingLevel: 'high' });
    const { generationConfig } = only().body;
    expect(generationConfig.imageConfig).toEqual({ background: 'TRANSPARENT' });
    expect(generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'HIGH' });
    expect(generationConfig.responseModalities).toEqual(['TEXT', 'IMAGE']);
  });

  it('UPSCALE: images only (no text part), IMAGE modality, task and size in imageConfig', async () => {
    await api().generateWithGemini({ model: NB3, task: 'UPSCALE', imageSize: '4K', inputImages: [img('a'), img('b')] });
    const { body } = only();
    expect(body.contents[0].parts).toEqual([{ inlineData: img('a') }, { inlineData: img('b') }]);
    expect(body.generationConfig.responseModalities).toEqual(['IMAGE']);
    expect(body.generationConfig.imageConfig).toEqual({ task: 'UPSCALE', imageSize: '4K' });
  });

  it('SVG_LAYERING and a pixel size reach imageConfig as given', async () => {
    await api().generateWithGemini({ prompt: 'poster', model: NB3, task: 'SVG_LAYERING', imageSize: '1536x2048' });
    expect(only().body.generationConfig.imageConfig).toEqual({ task: 'SVG_LAYERING', imageSize: '1536x2048' });
  });

  it("googleSearch → tools[0].googleSearch.searchTypes: 'web' → webSearch, 'image' → imageSearch", async () => {
    await api().generateWithGemini({ prompt: 'x', model: NB3, googleSearch: ['web', 'image'] });
    expect(only().body.tools).toEqual([{ googleSearch: { searchTypes: { webSearch: {}, imageSearch: {} } } }]);
  });

  it('mask: the first image is tagged BASE_IMAGE, the mask follows the images tagged MASK, other images untagged', async () => {
    await api().generateWithGemini({ prompt: 'swap the mug', model: NB3, inputImages: [img('base'), img('ref')], mask: img('mask') });
    expect(only().body.contents[0].parts).toEqual([
      { text: 'swap the mug' },
      { inlineData: img('base'), imageMetadata: { referenceType: 'BASE_IMAGE' } },
      { inlineData: img('ref') },
      { inlineData: img('mask'), imageMetadata: { referenceType: 'MASK' } },
    ]);
  });

  it('none of the new parameters set → the 3.0 request, unchanged', async () => {
    await api().generateWithGemini({ prompt: 'x', aspectRatio: '1:1' });
    const { body } = only();
    expect(body.contents[0].parts).toEqual([{ text: 'x' }]);
    expect(body.generationConfig).toEqual({ responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: '1:1' } });
    expect(body.tools).toBeUndefined();
  });

  it('a refused combination never reaches the network', async () => {
    await expect(api().generateWithGemini({ prompt: 'x', model: NB3, task: 'UPSCALE', inputImages: [img('a')] })).rejects.toThrow('Omit prompt');
    await expect(api().generateWithGemini({ prompt: 'x', model: NB3, imageSize: '1024x1024', aspectRatio: '1:1' })).rejects.toThrow('aspectRatio cannot be combined');
    expect(calls).toHaveLength(0);
  });

  it('several output images (layers, cutouts, SVG + preview) all come back from extractGeminiParts, thoughts skipped', async () => {
    nextResponse = respondJson(200, {
      candidates: [{ content: { role: 'model', parts: [
        { inlineData: { mimeType: 'image/png', data: 'draft' }, thought: true },
        { inlineData: { mimeType: 'image/svg+xml', data: 'PHN2Zz4=' }, thoughtSignature: 'sig' },
        { inlineData: { mimeType: 'image/png', data: 'cHJldmlldw==' } },
      ] }, finishReason: 'STOP' }],
    });
    const response = await api().generateWithGemini({ prompt: 'x', model: NB3, task: 'SVG_LAYERING' });
    expect(extractGeminiParts(response).map((p) => p.mimeType)).toEqual(['image/svg+xml', 'image/png']);
  });
});

describe('image chat on the wire (spec 4.0 D36)', () => {
  const turn = (data: string, signature: string) => ({
    candidates: [{ content: { role: 'model', parts: [
      { text: 'here', thoughtSignature: signature },
      { inlineData: { mimeType: 'image/png', data }, thoughtSignature: `${signature}-img` },
    ] }, finishReason: 'STOP' }],
  });

  it('turn 2 sends turn 1 back, model parts and thought signatures intact, and its own config', async () => {
    const chat = api().startChat({ model: MODELS.GEMINI_NANO_BANANA_3 });
    nextResponse = respondJson(200, turn('first', 'S1'));
    await chat.send({ prompt: 'a fox', aspectRatio: '1:1' });
    nextResponse = respondJson(200, turn('second', 'S2'));
    await chat.send({ prompt: 'add a scarf', thinkingLevel: 'HIGH' });

    expect(calls).toHaveLength(2);
    const second = calls[1].body;
    expect(calls[1].url.pathname).toBe('/v1beta/models/gemini-nano-banana-3:generateContent');
    expect(second.contents).toEqual([
      { role: 'user', parts: [{ text: 'a fox' }] },
      { role: 'model', parts: [
        { text: 'here', thoughtSignature: 'S1' },
        { inlineData: { mimeType: 'image/png', data: 'first' }, thoughtSignature: 'S1-img' },
      ] },
      { role: 'user', parts: [{ text: 'add a scarf' }] },
    ]);
    // Per-turn config: turn 1's aspect ratio is not carried into turn 2.
    expect(second.generationConfig).toEqual({ responseModalities: ['TEXT', 'IMAGE'], thinkingConfig: { thinkingLevel: 'HIGH' } });
    expect(chat.getHistory()).toHaveLength(4);
  });

  it('a failed turn is not kept: the next turn does not resend it', async () => {
    const chat = api().startChat({ model: MODELS.GEMINI_NANO_BANANA_3 });
    nextResponse = respondJson(200, turn('first', 'S1'));
    await chat.send({ prompt: 'a fox' });
    nextResponse = respondJson(400, { error: { code: 400, message: 'bad', status: 'INVALID_ARGUMENT' } });
    await expect(chat.send({ prompt: 'rejected turn' })).rejects.toThrow();
    nextResponse = respondJson(200, turn('third', 'S3'));
    await chat.send({ prompt: 'try again' });
    const texts = calls[2].body.contents.map((c: { parts: Array<{ text?: string }> }) => c.parts[0].text);
    expect(texts).toEqual(['a fox', 'here', 'try again']);
  });

  it('a mask with no image on the FIRST chat turn is refused before the network; on a later turn it is sent (code-audit run #2, live B16)', async () => {
    const chat = api().startChat({ model: MODELS.GEMINI_NANO_BANANA_3 });
    const mask = { mimeType: 'image/png', data: 'bWFzaw==' };
    await expect(chat.send({ prompt: 'paint it green', mask })).rejects.toThrow('A mask needs an image to edit');
    expect(calls).toHaveLength(0);
    nextResponse = respondJson(200, turn('first', 'S1'));
    await chat.send({ prompt: 'a mug' });
    nextResponse = respondJson(200, turn('second', 'S2'));
    await chat.send({ prompt: 'paint it green', mask });
    expect(calls[1].body.contents.at(-1).parts[1].imageMetadata).toEqual({ referenceType: 'MASK' });
  });

  it('a mask after a text-only model reply is still refused: the earlier turn must hold an image (consumer-validate run #3)', async () => {
    const chat = api().startChat({ model: MODELS.GEMINI_NANO_BANANA_3 });
    nextResponse = respondJson(200, { candidates: [{ content: { role: 'model', parts: [{ text: 'I cannot draw that.' }] }, finishReason: 'STOP' }] });
    await chat.send({ prompt: 'something refused' });
    await expect(chat.send({ prompt: 'paint it green', mask: { mimeType: 'image/png', data: 'bWFzaw==' } })).rejects.toThrow('A mask needs an image to edit');
    expect(calls).toHaveLength(1);
  });

  it('SVG_LAYERING in a chat is refused before the network (Google: single turn only)', async () => {
    const chat = api().startChat({ model: MODELS.GEMINI_NANO_BANANA_3 });
    await expect(chat.send({ prompt: 'poster', task: 'SVG_LAYERING' })).rejects.toThrow('single-turn only');
    expect(calls).toHaveLength(0);
  });

  it('default chat model is the default image model', async () => {
    nextResponse = respondJson(200, turn('a', 'S'));
    await api().startChat().send({ prompt: 'x' });
    expect(only().url.pathname).toBe(`/v1beta/models/${DEFAULT_IMAGE_MODEL}:generateContent`);
  });
});

describe('image interactions on the wire (spec 4.0 D41)', () => {
  const NB3 = MODELS.GEMINI_NANO_BANANA_3;
  const img = (data: string) => ({ mimeType: 'image/png', data });
  const done = (images: Array<{ mime_type: string; data: string }>, extra: object = {}) => ({
    id: 'v1_img1', status: 'completed', model: NB3, object: 'interaction',
    steps: [
      { type: 'thought', content: [{ type: 'image', mime_type: 'image/png', data: 'draft' }] },
      { type: 'model_output', content: [{ type: 'text', text: 'Here it is' }, ...images.map((i) => ({ type: 'image', ...i }))] },
    ],
    ...extra,
  });

  beforeEach(() => {
    nextResponse = respondJson(200, done([{ mime_type: 'image/png', data: 'AAAA' }]));
  });

  it('POST …/v1beta/interactions; a bare prompt is a string; no response_format when nothing is set', async () => {
    await api().generateWithInteractions({ prompt: 'a fox', model: NB3 });
    const { url, body } = only();
    expect(url.pathname).toBe('/v1beta/interactions');
    expect(body).toEqual({ model: NB3, input: 'a fox' });
  });

  it('every image parameter under its Interactions name, enum values lowercase', async () => {
    await api().generateWithInteractions({
      prompt: 'x', model: NB3, aspectRatio: '3:4', imageSize: '2K', background: 'TRANSPARENT', outputMimeType: 'image/png',
      thinkingLevel: 'HIGH', task: 'SVG_LAYERING', googleSearch: ['web', 'image'], store: false,
    }).catch(() => undefined); // SVG + search is refused before the network; checked next
    expect(calls).toHaveLength(0);
    await api().generateWithInteractions({
      prompt: 'x', model: NB3, aspectRatio: '3:4', imageSize: '2K', background: 'TRANSPARENT', outputMimeType: 'image/png',
      thinkingLevel: 'HIGH', googleSearch: ['web', 'image'], store: false,
    });
    expect(only().body).toEqual({
      model: NB3,
      input: 'x',
      response_format: { type: 'image', aspect_ratio: '3:4', image_size: '2K', background: 'transparent', mime_type: 'image/png' },
      generation_config: { thinking_level: 'high' },
      tools: [{ type: 'google_search', search_types: ['web_search', 'image_search'] }],
      store: false,
    });
  });

  it('task → generation_config.image_config.task, lowercase; UPSCALE sends images only', async () => {
    await api().generateWithInteractions({ model: NB3, task: 'UPSCALE', imageSize: '4K', inputImages: [img('a')] });
    const { body } = only();
    expect(body.generation_config).toEqual({ image_config: { task: 'upscale' } });
    expect(body.input).toEqual([{ type: 'image', data: 'a', mime_type: 'image/png' }]);
  });

  it('mask: media before the text; base and mask carry image_metadata annotations', async () => {
    await api().generateWithInteractions({ model: NB3, prompt: 'swap', inputImages: [img('base'), img('ref')], mask: img('mask') });
    expect(only().body.input).toEqual([
      { type: 'image', data: 'base', mime_type: 'image/png', annotations: [{ type: 'image_metadata', reference_type: 'base_image' }] },
      { type: 'image', data: 'ref', mime_type: 'image/png' },
      { type: 'image', data: 'mask', mime_type: 'image/png', annotations: [{ type: 'image_metadata', reference_type: 'mask' }] },
      { type: 'text', text: 'swap' },
    ]);
  });

  it('previousInteractionId → previous_interaction_id; result carries the new id, every final image in order, the text', async () => {
    nextResponse = respondJson(200, done([{ mime_type: 'image/jpeg', data: 'L0' }, { mime_type: 'image/png', data: 'L1' }]));
    const r = await api().generateWithInteractions({ model: NB3, prompt: 'make it blue', previousInteractionId: 'v1_prev' });
    expect(only().body.previous_interaction_id).toBe('v1_prev');
    expect(r.interactionId).toBe('v1_img1');
    expect(r.images).toEqual([{ mimeType: 'image/jpeg', data: 'L0' }, { mimeType: 'image/png', data: 'L1' }]);
    expect(r.text).toBe('Here it is');
  });

  it('url_citation annotations on the output become sources (page url, image url), deduplicated', async () => {
    const cite = (url: string, image_url?: string) => ({ type: 'url_citation', url, title: 'T', ...(image_url && { image_url }) });
    nextResponse = respondJson(200, {
      id: 'v1_g', status: 'completed', model: NB3,
      steps: [{ type: 'model_output', content: [
        { type: 'text', text: 'ok', annotations: [cite('https://a.example/page')] },
        { type: 'image', mime_type: 'image/png', data: 'AAAA', annotations: [cite('https://b.example/p', 'https://b.example/i.jpg'), cite('https://a.example/page')] },
      ] }],
    });
    const r = await api().generateWithInteractions({ model: NB3, prompt: 'x', googleSearch: ['web', 'image'] });
    expect(r.sources).toEqual([
      { url: 'https://a.example/page', title: 'T' },
      { url: 'https://b.example/p', title: 'T', imageUrl: 'https://b.example/i.jpg' },
    ]);
  });

  it('grounding steps → searchQueries and searchSuggestions (the shape seen live, R8)', async () => {
    nextResponse = respondJson(200, {
      id: 'v1_s', status: 'completed', model: NB3,
      steps: [
        { id: 'c1', type: 'google_search_call', arguments: { queries: ['Heliconius timareta'] }, search_type: 'web_search' },
        { call_id: 'c1', type: 'google_search_result', result: [{ search_suggestions: '<div>chip</div>' }] },
        { id: 'c2', type: 'google_search_call', search_type: 'image_search' },
        { call_id: 'c2', type: 'google_search_result' },
        { type: 'model_output', content: [{ type: 'image', mime_type: 'image/jpeg', data: 'AAAA' }] },
      ],
    });
    const r = await api().generateWithInteractions({ model: NB3, prompt: 'x', googleSearch: ['web', 'image'] });
    expect(r.searchQueries).toEqual(['Heliconius timareta']);
    expect(r.searchSuggestions).toEqual(['<div>chip</div>']);
    expect(r.sources).toBeUndefined();
  });

  it('UPSCALE with previousInteractionId needs no input image (Google: images "from the request or else the previous model turn")', async () => {
    await api().generateWithInteractions({ model: NB3, task: 'UPSCALE', imageSize: '2K', previousInteractionId: 'v1_prev' });
    expect(only().body.input).toEqual([]);
  });

  it('SVG_LAYERING with previousInteractionId is refused before the network (single turn only)', async () => {
    await expect(api().generateWithInteractions({ model: NB3, prompt: 'x', task: 'SVG_LAYERING', previousInteractionId: 'v1_prev' })).rejects.toThrow('single-turn only');
    expect(calls).toHaveLength(0);
  });

  it('a 503 is NOT retried: one billed attempt (the Interactions client retries by default)', async () => {
    nextResponse = respondJson(503, [{ error: { code: 503, message: 'The service is currently unavailable.', status: 'UNAVAILABLE' } }]);
    const err = await rejection(api().generateWithInteractions({ model: NB3, prompt: 'x' }));
    expect(calls).toHaveLength(1);
    expect(err.classification).toBe('TRANSIENT');
    expect(err.surface).toBe('image');
  });

  it('completed with no image → an error carrying interactionId and what the model said', async () => {
    nextResponse = respondJson(200, { id: 'v1_none', status: 'completed', model: NB3, steps: [{ type: 'model_output', content: [{ type: 'text', text: 'I cannot make that.' }] }] });
    const err = await rejection(api().generateWithInteractions({ model: NB3, prompt: 'x' }));
    expect(err.interactionId).toBe('v1_none');
    expect(err.message).toContain('I cannot make that.');
  });
});

describe('API version (spec 4.0 D32)', () => {
  // SDK 3.x defaults the Gemini Developer API to v1, which rejects
  // imageConfig.task and lists no Omni model (live 2026-12-13). Every client
  // pins v1beta in code, which outranks the SDK's environment variable.
  const videoOk = { candidates: [{ content: { role: 'model', parts: [{ text: 'ok' }] } }] };
  const omniOk = {
    id: 'v1_abc', status: 'completed', model: 'gemini-omni-1.2-flash', object: 'interaction',
    steps: [{ type: 'model_output', content: [{ type: 'video', mime_type: 'video/mp4', data: 'AAAA' }] }],
  };

  for (const env of [undefined, 'v1']) {
    const label = env ? `GOOGLE_GENAI_API_VERSION=${env}` : 'no environment override';
    it(`all three clients send /v1beta/ (${label})`, async () => {
      if (env) vi.stubEnv('GOOGLE_GENAI_API_VERSION', env);
      await api().generateWithGemini({ prompt: 'x' });
      nextResponse = respondJson(200, videoOk);
      await new GoogleGenAIVideoAPI('test-key', 'error').generateFromVideo({ prompt: 'x', fileUri: 'files/abc', mimeType: 'video/mp4' });
      nextResponse = respondJson(200, omniOk);
      await new GoogleGenAIOmniAPI('test-key', 'error').generate({ prompt: 'x' });
      expect(calls.map((c) => c.url.pathname.split('/')[1])).toEqual(['v1beta', 'v1beta', 'v1beta']);
    });
  }
});

describe('image errors from the wire (spec D13)', () => {
  const vendor400 = {
    error: {
      code: 400,
      message: 'Image size 2K is not supported for this model',
      status: 'INVALID_ARGUMENT',
      details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', metadata: { consumer: 'projects/123456789' } }],
    },
  };
  const vendor403 = {
    error: { code: 403, message: 'Your API key was reported as leaked.', status: 'PERMISSION_DENIED', details: [{ metadata: { consumer: 'projects/123456789' } }] },
  };
  const vendor429 = {
    error: { code: 429, message: 'Quota exceeded for metric generate_content_requests', status: 'RESOURCE_EXHAUSTED', details: [{ quotaId: 'GenerateRequestsPerMinute' }] },
  };
  const html400 = () =>
    new Response('<html><body>Bad Request — upstream proxy</body></html>', { status: 400, statusText: 'BAD_REQUEST', headers: { 'content-type': 'text/html' } });

  async function failure(): Promise<Error & Record<string, unknown>> {
    try {
      await api().generateWithGemini({ prompt: 'x', model: 'gemini-9-imaginary' });
    } catch (e) {
      expect(calls).toHaveLength(1); // no retry
      return e as Error & Record<string, unknown>;
    }
    throw new Error('expected a failure');
  }

  describe('outside production: the original SDK error, with fields added', () => {
    it('keeps the SDK error identity and message; adds status/classification/surface', async () => {
      nextResponse = respondJson(400, vendor400);
      const err = await failure();
      expect(err.name).toBe('ApiError');
      expect(err.message).toContain('Image size 2K is not supported');
      expect(err.status).toBe(400);
      expect(err.classification).toBe('USER_ACTIONABLE');
      expect(err.surface).toBe('image');
      expect(err).not.toHaveProperty('cause');
    });
  });

  describe('in production', () => {
    beforeEach(() => vi.stubEnv('NODE_ENV', 'production'));

    it('400 with a Gemini error body → the vendor message, never details[]', async () => {
      nextResponse = respondJson(400, vendor400);
      const err = await failure();
      expect(err.message).toBe('Image generation failed (HTTP 400): Image size 2K is not supported for this model');
      expect(err.message).not.toContain('projects/');
      expect(err.status).toBe(400);
      expect(err.classification).toBe('USER_ACTIONABLE');
      expect(err.cause).toBeUndefined();
    });

    it('400 with an HTML body (reason phrase BAD_REQUEST) → no body text at all', async () => {
      nextResponse = html400;
      const err = await failure();
      expect(err.message).toBe('Image generation failed (HTTP 400): the request was rejected. Please check your inputs.');
      expect(err.message).not.toContain('html');
      expect(err.message).not.toContain('proxy');
    });

    it('403 → auth sentence, no vendor text, no project metadata', async () => {
      nextResponse = respondJson(403, vendor403);
      const err = await failure();
      expect(err.message).toBe('Image generation failed: authentication or permission failure (HTTP 403).');
      expect(err.classification).toBe('AUTH');
    });

    it('429 → transient sentence, no quota metadata', async () => {
      nextResponse = respondJson(429, vendor429);
      const err = await failure();
      expect(err.message).toBe('Image generation failed: a temporary error occurred (HTTP 429). Please try again.');
      expect(err.message).not.toContain('Quota');
      expect(err.classification).toBe('TRANSIENT');
    });
  });
});

describe('video understanding request on the wire', () => {
  it('clipping offsets travel beside fileData on the part (1.x nested them; the API rejects that)', async () => {
    nextResponse = respondJson(200, { candidates: [{ content: { role: 'model', parts: [{ text: 'ok' }] } }] });
    await new GoogleGenAIVideoAPI('test-key', 'error').generateFromVideo({
      prompt: 'describe',
      fileUri: 'https://generativelanguage.googleapis.com/v1beta/files/abc',
      mimeType: 'video/mp4',
      videoMetadata: { startOffset: '2s', endOffset: '6s' },
    });
    const part = only().body.contents[0].parts[1];
    expect(part.videoMetadata).toEqual({ startOffset: '2s', endOffset: '6s' });
    expect(part.fileData).toEqual({ fileUri: 'https://generativelanguage.googleapis.com/v1beta/files/abc', mimeType: 'video/mp4' });
  });
});

describe('video understanding: mediaProcessing and fps (spec 4.0 D37)', () => {
  const ok = { candidates: [{ content: { role: 'model', parts: [{ text: 'ok' }] } }] };
  const video = () => new GoogleGenAIVideoAPI('test-key', 'error');

  it('mediaProcessing (sent uppercase) and fps travel on the video part', async () => {
    nextResponse = respondJson(200, ok);
    await video().generateFromVideo({
      prompt: 'x', fileUri: 'files/abc', mimeType: 'video/mp4',
      mediaProcessing: 'static', videoMetadata: { fps: 0.5, startOffset: '0s' },
    });
    const part = only().body.contents[0].parts[1];
    expect(part.mediaProcessing).toBe('STATIC');
    expect(part.videoMetadata).toEqual({ fps: 0.5, startOffset: '0s' });
  });

  it('AGENTIC alone is sent; AGENTIC with clipping or fps is refused before the network (live B21: Google allows them only with STATIC)', async () => {
    nextResponse = respondJson(200, ok);
    await video().generateFromVideo({ prompt: 'x', fileUri: 'files/abc', mimeType: 'video/mp4', mediaProcessing: 'AGENTIC' });
    expect(only().body.contents[0].parts[1].mediaProcessing).toBe('AGENTIC');
    const err = await rejection(video().generateFromVideo({ prompt: 'x', fileUri: 'files/abc', mimeType: 'video/mp4', mediaProcessing: 'AGENTIC', videoMetadata: { fps: 2 } }));
    expect(err.name).toBe('ValidationError');
    expect(err.message).toContain("cannot be combined with mediaProcessing 'AGENTIC'");
    expect(calls).toHaveLength(1);
  });

  it('neither set → no mediaProcessing on the part', async () => {
    nextResponse = respondJson(200, ok);
    await video().generateFromVideo({ prompt: 'x', fileUri: 'files/abc', mimeType: 'video/mp4' });
    expect(only().body.contents[0].parts[1]).toEqual({ fileData: { fileUri: 'files/abc', mimeType: 'video/mp4' } });
  });

  it('an unknown mediaProcessing (a typo) is refused before the network (consumer-validate run #3)', async () => {
    const err = await rejection(video().generateFromVideo({ prompt: 'x', fileUri: 'files/abc', mimeType: 'video/mp4', mediaProcessing: 'AGENTC' }));
    expect(err.name).toBe('ValidationError');
    expect(err.message).toContain('must be one of STATIC, AGENTIC');
    expect(calls).toHaveLength(0);
  });

  for (const fps of [0, -1, 30, Number.NaN]) {
    it(`fps ${fps} is refused before the network (Google: (0, 24]; 30 refused live)`, async () => {
      const err = await rejection(video().generateFromVideo({ prompt: 'x', fileUri: 'files/abc', mimeType: 'video/mp4', videoMetadata: { fps } }));
      expect(err.name).toBe('ValidationError');
      expect(calls).toHaveLength(0);
    });
  }
});

describe('Omni request on the wire (spec 3.0 D19, D22)', () => {
  const OMNI_OK = {
    id: 'v1_abc',
    status: 'completed',
    model: 'gemini-omni-1.2-flash',
    object: 'interaction',
    steps: [{ type: 'model_output', content: [{ type: 'video', mime_type: 'video/mp4', data: 'AAAAIGZ0eXA=' }] }],
  };
  const omni = (options?: ConstructorParameters<typeof GoogleGenAIOmniAPI>[2]) => new GoogleGenAIOmniAPI('test-key', 'error', options);
  const img = { data: 'aGVsbG8=', mimeType: 'image/png' };

  beforeEach(() => {
    nextResponse = respondJson(200, OMNI_OK);
  });

  it('POST …/v1beta/interactions with the model in the body', async () => {
    await omni().generate({ prompt: 'x' });
    const { url, method, body } = only();
    expect(method).toBe('POST');
    expect(url.host).toBe(GEMINI_HOST);
    expect(url.pathname).toBe('/v1beta/interactions');
    expect(body.model).toBe(OMNI_MODELS.OMNI_1_2_FLASH);
  });

  it('a bare prompt is sent as a string, with no response_format or generation_config', async () => {
    await omni().generate({ prompt: 'a red ball bounces' });
    expect(only().body).toEqual({ model: 'gemini-omni-1.2-flash', input: 'a red ball bounces' });
  });

  it('settings → response_format: aspect_ratio, resolution, duration as "<n>s", delivery', async () => {
    await omni().generate({ prompt: 'x', aspectRatio: '9:16', resolution: '1080p', durationSeconds: 8, delivery: 'uri' });
    expect(only().body.response_format).toEqual({ type: 'video', aspect_ratio: '9:16', resolution: '1080p', duration: '8s', delivery: 'uri' });
  });

  it('a string duration from the CLI is sent the same way', async () => {
    await omni().generate({ prompt: 'x', durationSeconds: '12' });
    expect(only().body.response_format).toEqual({ type: 'video', duration: '12s' });
  });

  it('images → input blocks before the text, order preserved (first frame, last frame)', async () => {
    await omni().generate({ prompt: 'from the first frame to the last', images: [img, { uri: 'https://generativelanguage.googleapis.com/v1beta/files/end' }] });
    expect(only().body.input).toEqual([
      { type: 'image', data: 'aGVsbG8=', mime_type: 'image/png' },
      { type: 'image', uri: 'https://generativelanguage.googleapis.com/v1beta/files/end' },
      { type: 'text', text: 'from the first frame to the last' },
    ]);
  });

  it('video → a video block first (Google guide order: video, images, text)', async () => {
    await omni().generate({ prompt: 'extend', video: { uri: 'https://generativelanguage.googleapis.com/v1beta/files/v1', mimeType: 'video/mp4' }, images: [img] });
    expect(only().body.input.map((b: { type: string }) => b.type)).toEqual(['video', 'image', 'text']);
    expect(only().body.input[0]).toEqual({ type: 'video', uri: 'https://generativelanguage.googleapis.com/v1beta/files/v1', mime_type: 'video/mp4' });
  });

  it('referenceVideos → video blocks after the edit video slot, before images (spec 4.0 D39)', async () => {
    await omni().generate({ prompt: 'use the dancer from the reference videos', referenceVideos: [{ uri: 'files/r1' }, { uri: 'files/r2', mimeType: 'video/mp4' }], images: [img], durationSeconds: 8 });
    expect(only().body.input).toEqual([
      { type: 'video', uri: 'files/r1' },
      { type: 'video', uri: 'files/r2', mime_type: 'video/mp4' },
      { type: 'image', data: img.data, mime_type: 'image/png' },
      { type: 'text', text: 'use the dancer from the reference videos' },
    ]);
  });

  it('reference videos with previousInteractionId, or 2 at 12 s, never reach the network', async () => {
    await expect(omni().generate({ prompt: 'x', referenceVideos: [{ uri: 'files/r1' }], previousInteractionId: 'v1_abc' })).rejects.toThrow('new videos only');
    await expect(omni().generate({ prompt: 'x', referenceVideos: [{ uri: 'files/r1' }, { uri: 'files/r2' }], durationSeconds: 12 })).rejects.toThrow('at most 1 reference video');
    expect(calls).toHaveLength(0);
  });

  it('previousInteractionId and store map to their wire names', async () => {
    await omni().generate({ prompt: 'Make the violin invisible.', previousInteractionId: 'v1_prev', store: false });
    const { body } = only();
    expect(body.previous_interaction_id).toBe('v1_prev');
    expect(body.store).toBe(false);
    expect(body).not.toHaveProperty('generation_config');
  });

  it('task → generation_config.video_config.task', async () => {
    await omni().generate({ prompt: 'Make this anime.', video: { uri: 'https://generativelanguage.googleapis.com/v1beta/files/v1' }, task: 'edit' });
    expect(only().body.generation_config).toEqual({ video_config: { task: 'edit' } });
  });

  it('task with previousInteractionId never reaches the network (the API rejects the pair, live 2026-11-08)', async () => {
    await expect(omni().generate({ prompt: 'x', previousInteractionId: 'v1_prev', task: 'edit' })).rejects.toThrow(/previousInteractionId/);
    expect(calls).toHaveLength(0);
  });

  it('durationSeconds 0 is sent in warn mode, not silently dropped to the default', async () => {
    await omni({ capabilityValidation: 'warn' }).generate({ prompt: 'x', durationSeconds: 0 });
    expect(only().body.response_format.duration).toBe('0s');
  });

  it('unknown Omni id: sent with every param, no capability check (spec D3)', async () => {
    await omni().generate({ prompt: 'x', model: 'gemini-omni-9-flash', resolution: '8k', durationSeconds: 60 });
    expect(only().body).toMatchObject({ model: 'gemini-omni-9-flash', response_format: { resolution: '8k', duration: '60s' } });
  });

  it('a rejected parameter never reaches the network', async () => {
    await expect(omni().generate({ prompt: 'x', resolution: '8k' })).rejects.toThrow(/Invalid resolution/);
    await expect(omni().generate({ prompt: 'x', negativePrompt: 'blur' } as never)).rejects.toThrow(/not supported by Gemini Omni/);
    expect(calls).toHaveLength(0);
  });

  it('returns the interaction id and the inline video', async () => {
    const result = await omni().generate({ prompt: 'x' });
    expect(result).toEqual({
      interactionId: 'v1_abc',
      model: 'gemini-omni-1.2-flash',
      status: 'completed',
      video: { mimeType: 'video/mp4', data: 'AAAAIGZ0eXA=' },
    });
  });

  it('a uri delivery returns the uri, not data', async () => {
    const uri = 'https://generativelanguage.googleapis.com/v1beta/files/abc123:download?alt=media';
    nextResponse = respondJson(200, { ...OMNI_OK, steps: [{ type: 'model_output', content: [{ type: 'video', mime_type: 'video/mp4', uri }] }] });
    const result = await omni().generate({ prompt: 'x', delivery: 'uri' });
    expect(result.video).toEqual({ mimeType: 'video/mp4', uri });
  });

  it('saveVideo: a uri video whose file FAILED processing throws at once, without downloading', async () => {
    const uri = 'https://generativelanguage.googleapis.com/v1beta/files/bad1:download?alt=media';
    const result = { interactionId: 'v1_abc', model: 'gemini-omni-1.2-flash', status: 'completed', video: { mimeType: 'video/mp4', uri } };
    nextResponse = respondJson(200, { name: 'files/bad1', state: 'FAILED' });
    await expect(omni().saveVideo(result, path.join(mkdtempSync(path.join(tmpdir(), 'omni-wire-')), 'never-written.mp4'))).rejects.toThrow('files/bad1 failed processing');
    expect(calls.map((c) => c.url.pathname)).toEqual(['/v1beta/files/bad1']);
  });

  it.each(['development', 'production'])(
    'saveVideo: the file-poll timeout is thrown as is, with isTimeout (%s) — parity with video understanding',
    async (env) => {
      vi.stubEnv('NODE_ENV', env);
      const saved = { ...OMNI_TIMEOUTS };
      Object.assign(OMNI_TIMEOUTS, { FILE_POLL_MAX_ATTEMPTS: 2, FILE_POLL_INTERVAL: 0 });
      try {
        const uri = 'https://generativelanguage.googleapis.com/v1beta/files/slow1:download?alt=media';
        const result = { interactionId: 'v1_abc', model: 'gemini-omni-1.2-flash', status: 'completed', video: { mimeType: 'video/mp4', uri } };
        nextResponse = respondJson(200, { name: 'files/slow1', state: 'PROCESSING' });
        const err = await rejection(omni().saveVideo(result, path.join(mkdtempSync(path.join(tmpdir(), 'omni-wire-')), 'never-written.mp4')));
        expect(err.isTimeout).toBe(true);
        expect(err.message).toBe('Video file files/slow1 was not ready after 2 checks');
        expect(calls).toHaveLength(2);
      } finally {
        Object.assign(OMNI_TIMEOUTS, saved);
      }
    }
  );

  it('completed with no video → an error naming the interaction and what the model said', async () => {
    nextResponse = respondJson(200, { ...OMNI_OK, steps: [{ type: 'model_output', content: [{ type: 'text', text: 'I cannot generate that.' }] }] });
    const err = await rejection(omni().generate({ prompt: 'x' }));
    expect(err.message).toBe('Omni interaction v1_abc completed without a video. Model said: I cannot generate that.');
    expect(err.interactionId).toBe('v1_abc');
    expect(err.surface).toBe('video');
  });

  it("status 'failed' → an error carrying the interaction's own message", async () => {
    nextResponse = respondJson(200, { id: 'v1_f', status: 'failed', object: 'interaction', errors: [{ code: 'x', message: 'Video generation was blocked by safety filters.' }] });
    const err = await rejection(omni().generate({ prompt: 'x' }));
    expect(err.message).toContain("ended with status 'failed': Video generation was blocked by safety filters.");
    expect(err.classification).toBe('SAFETY_BLOCKED');
  });

  it('Vertex environment variables do not reroute Omni', async () => {
    vi.stubEnv('GOOGLE_GENAI_USE_VERTEXAI', 'true');
    vi.stubEnv('GOOGLE_CLOUD_PROJECT', 'some-project');
    vi.stubEnv('GOOGLE_CLOUD_LOCATION', 'us-central1');
    await omni().generate({ prompt: 'x' });
    expect(only().url.host).toBe(GEMINI_HOST);
  });
});

describe('Omni errors from the wire (spec D13, 3.0 D22)', () => {
  // The Interactions client's error body: a JSON ARRAY of one Gemini error (observed live 2026-11-08).
  const vendor = (code: number, status: string, message: string) => () =>
    new Response(JSON.stringify([{ error: { code, message, status, details: [{ metadata: { consumer: 'projects/123456789' } }] } }]), {
      status: code,
      headers: { 'content-type': 'application/json' },
    });

  async function failure(): Promise<Error & Record<string, unknown>> {
    try {
      await new GoogleGenAIOmniAPI('test-key', 'error').generate({ prompt: 'x' });
    } catch (e) {
      return e as Error & Record<string, unknown>;
    }
    throw new Error('expected a failure');
  }

  it('a 503 is NOT retried: one billed generation attempt, never five (the SDK default)', async () => {
    nextResponse = vendor(503, 'UNAVAILABLE', 'The model is overloaded.');
    const err = await failure();
    expect(calls).toHaveLength(1);
    expect(err.classification).toBe('TRANSIENT');
  });

  it('outside production: the SDK error itself, with status/classification/surface added', async () => {
    nextResponse = vendor(400, 'INVALID_ARGUMENT', 'Duration must be between 3s and 15s.');
    const err = await failure();
    expect(err.constructor.name).toBe('BadRequestError'); // identity kept
    // The Interactions client's own message is `400 API error occurred: {"httpMeta":…}`;
    // it is replaced by the vendor error, as the models client's ApiError message already is (3.0 D27).
    expect(err.message).not.toContain('httpMeta');
    expect(JSON.parse(err.message)).toMatchObject({ error: { code: 400, status: 'INVALID_ARGUMENT', message: 'Duration must be between 3s and 15s.' } });
    expect(err.status).toBe(400);
    expect(err.classification).toBe('USER_ACTIONABLE');
    expect(err.surface).toBe('video');
  });

  // The Interactions client wraps transport failures in its own classes, which
  // carry no status: APIConnectionError and APIConnectionTimeoutError (SDK 2.32).
  it('a connection failure is NETWORK, as on the image client (consumer-validate #8)', async () => {
    nextResponse = () => {
      throw new TypeError('fetch failed');
    };
    const err = await failure();
    expect(err.constructor.name).toBe('APIConnectionError');
    expect(err.classification).toBe('NETWORK');
  });

  it('timeoutMs expiring is TIMEOUT, not USER_ACTIONABLE (consumer-validate #8)', async () => {
    vi.stubGlobal('fetch', (input: string | URL | Request, init: RequestInit = {}) => {
      const signal = input instanceof Request ? input.signal : init.signal;
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason ?? new DOMException('aborted', 'AbortError')));
      });
    });
    const err = await rejection(new GoogleGenAIOmniAPI('test-key', 'error').generate({ prompt: 'x', timeoutMs: 50 }));
    expect(err.constructor.name).toBe('APIConnectionTimeoutError');
    expect(err.classification).toBe('TIMEOUT');
  });

  it('completed without a video: a refusal naming safety or policy is SAFETY_BLOCKED; other text is USER_ACTIONABLE', async () => {
    const said = (text: string) => respondJson(200, { id: 'v1_n', status: 'completed', object: 'interaction', model: 'gemini-omni-1.2-flash', steps: [{ type: 'model_output', content: [{ type: 'text', text }] }] });
    nextResponse = said('I cannot create this video because it violates our safety policy.');
    expect((await failure()).classification).toBe('SAFETY_BLOCKED');
    nextResponse = said('Here is a description instead of a video.');
    expect((await failure()).classification).toBe('USER_ACTIONABLE'); // control: our own prefix triggers nothing
  });

  describe('in production', () => {
    beforeEach(() => vi.stubEnv('NODE_ENV', 'production'));

    it('a connection failure → the network sentence, not the SDK text', async () => {
      nextResponse = () => {
        throw new TypeError('fetch failed');
      };
      const err = await failure();
      expect(err.classification).toBe('NETWORK');
      expect(err.message).toBe('Video generation failed: network error. Please try again.');
    });

    it('timeoutMs expiring → says it may be billed and to raise timeoutMs, not "please try again"', async () => {
      vi.stubGlobal('fetch', (input: string | URL | Request, init: RequestInit = {}) => {
        const signal = input instanceof Request ? input.signal : init.signal;
        return new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => reject(signal.reason ?? new DOMException('aborted', 'AbortError')));
        });
      });
      const err = await rejection(new GoogleGenAIOmniAPI('test-key', 'error').generate({ prompt: 'x', timeoutMs: 50 }));
      expect(err.classification).toBe('TIMEOUT');
      expect(err.message).toBe('Video generation failed: the request timed out. The video may still have been generated and billed; raise timeoutMs rather than retrying.');
    });

    it("a failed interaction keeps its interactionId, so a billed failure can be traced (consumer-validate #8)", async () => {
      nextResponse = respondJson(200, { id: 'v1_f', status: 'failed', object: 'interaction', errors: [{ code: 'x', message: 'Internal error while generating.' }] });
      const err = await failure();
      expect(err.interactionId).toBe('v1_f');
    });

    it('a video completed without a video keeps its interactionId too', async () => {
      nextResponse = respondJson(200, { id: 'v1_n', status: 'completed', object: 'interaction', steps: [] });
      const err = await failure();
      expect(err.interactionId).toBe('v1_n');
    });

    it('400 → the vendor message read from the array body, never details[]', async () => {
      nextResponse = vendor(400, 'INVALID_ARGUMENT', 'Duration must be between 3s and 15s.');
      const err = await failure();
      expect(err.message).toBe('Video generation failed (HTTP 400): Duration must be between 3s and 15s.');
      expect(err.message).not.toContain('projects/');
      expect(err.message).not.toContain('httpMeta');
      expect(err.cause).toBeUndefined();
    });

    it("400 in the Interactions API's own format ({error: {message, code: 'invalid_request'}}) → the vendor message", async () => {
      // Observed live 2026-11-08 for request validation (aspect_ratio 1:1): no gRPC status, a string code, no array.
      const message = "The value '1:1' is not supported for 'response_format.aspect_ratio'. Supported values: '16:9', '9:16'.";
      nextResponse = respondJson(400, { error: { message, code: 'invalid_request' } });
      const err = await failure();
      expect(err.message).toBe(`Video generation failed (HTTP 400): ${message}`);
    });

    it('a JSON body whose code is not a lowercase identifier is not trusted as a vendor message', async () => {
      nextResponse = respondJson(400, { error: { message: 'internal stack trace at proxy.js:12', code: 'Some Proxy 1.0' } });
      const err = await failure();
      expect(err.message).toBe('Video generation failed (HTTP 400): the request was rejected. Please check your inputs.');
    });

    it('402 (prepaid credits depleted) → the vendor message, so the user learns it is billing', async () => {
      nextResponse = vendor(402, 'RESOURCE_EXHAUSTED', 'Your prepayment credits are depleted. Please go to AI Studio to manage your project and billing. ');
      const err = await failure();
      expect(err.message).toBe('Video generation failed (HTTP 402): Your prepayment credits are depleted. Please go to AI Studio to manage your project and billing.');
      expect(err.classification).toBe('USER_ACTIONABLE');
    });

    it('403 → auth sentence, no vendor text', async () => {
      nextResponse = vendor(403, 'PERMISSION_DENIED', 'Your API key was reported as leaked.');
      const err = await failure();
      expect(err.message).toBe('Video generation failed: authentication or permission failure (HTTP 403).');
    });
  });
});
