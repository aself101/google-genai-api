# google-genai-api

[![npm version](https://img.shields.io/npm/v/google-genai-api.svg)](https://www.npmjs.com/package/google-genai-api)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node.js Version](https://img.shields.io/node/v/google-genai-api)](https://nodejs.org)

A TypeScript/Node.js wrapper and CLI for the [Gemini Developer API](https://ai.google.dev/gemini-api/docs): image generation and editing with the current Gemini (Nano Banana) image models, video generation and conversational video editing with Gemini Omni, and video understanding with Gemini. Built on the official [`@google/genai`](https://www.npmjs.com/package/@google/genai) SDK (3.x).

> **Upgrading from 3.x?** 4.0 needs **Node.js ≥ 22** (the SDK's floor) and adds Nano Banana 3, multi-turn image editing and Google Search grounding. Existing calls send the same requests. See [Upgrading to 4.0](#upgrading-to-40). Coming from 2.x, read [Upgrading to 3.0](#upgrading-to-30) too (Veo is gone; video generation is Gemini Omni).

## Quick Start

Requires Node.js ≥ 22 and a Gemini API key ([Authentication](#authentication)).

### CLI

```bash
npm install -g google-genai-api
export GOOGLE_GENAI_API_KEY="your-api-key"

# Image (default model: gemini-nano-banana-2.1)
google-genai --gemini --prompt "a serene mountain landscape" --aspect-ratio 16:9

# Edit with several reference images, at 2K
google-genai --gemini --prompt "put the person in the room" -i person.jpg -i room.jpg --image-size 2K

# Nano Banana 3 (paid tier): a transparent PNG, then a 4K upscale (no prompt)
google-genai --model gemini-nano-banana-3 --prompt "a brass compass icon" --background TRANSPARENT
google-genai --model gemini-nano-banana-3 --task UPSCALE --image-size 4K -i ./small.jpg

# A conversation: each prompt edits the previous image
google-genai --gemini --chat --prompt "a watercolor fox" --prompt "give it a red scarf"

# Video with Gemini Omni — prints an interaction id you can pass back to edit the video
google-genai --omni --prompt "waves crashing against a lighthouse at dusk" --omni-duration 8
google-genai --omni --prompt "Make it night. Keep everything else the same." --omni-previous <interaction-id>

# Video understanding
google-genai --video --input-video ./clip.mp4 --prompt "Summarize this video"
```

### Programmatic

```typescript
import { GoogleGenAIAPI, GoogleGenAIVideoAPI, extractGeminiParts } from 'google-genai-api';
import { GoogleGenAIOmniAPI } from 'google-genai-api/omni';

const images = new GoogleGenAIAPI(process.env.GOOGLE_GENAI_API_KEY!);
const response = await images.generateWithGemini({
  prompt: 'a serene mountain landscape',
  aspectRatio: '16:9',
  imageSize: '2K',
});
const parts = extractGeminiParts(response); // [{ type: 'image', mimeType, data }, ...]

const chat = images.startChat({ model: 'gemini-nano-banana-3' });
await chat.send({ prompt: 'a watercolor fox', background: 'TRANSPARENT' });
const scarf = await chat.send({ prompt: 'give the fox a red scarf' }); // edits the last image

const omni = new GoogleGenAIOmniAPI(process.env.GOOGLE_GENAI_API_KEY!);
const clip = await omni.generate({ prompt: 'a cat playing piano', durationSeconds: 8 });
await omni.saveVideo(clip, './cat.mp4');
const edited = await omni.generate({ prompt: 'Give the cat a top hat.', previousInteractionId: clip.interactionId });
await omni.saveVideo(edited, './cat-hat.mp4');

const video = new GoogleGenAIVideoAPI(process.env.GOOGLE_GENAI_API_KEY!);
const file = await video.uploadVideoFile('./clip.mp4');
const analysis = await video.generateFromVideo({ prompt: 'Summarize this video', fileUri: file.uri, mimeType: file.mimeType });
```

Each Omni `generate` is a billed generation and is never retried automatically, and one that times out may still be billed. See [Video generation (Omni)](#video-generation-omni) before running it in a loop.

## Table of Contents

- [Upgrading to 4.0](#upgrading-to-40)
- [Upgrading to 3.0](#upgrading-to-30)
- [Models](#models)
- [Model lifecycle](#model-lifecycle)
- [Installation](#installation)
- [Authentication](#authentication)
- [Image generation](#image-generation)
  - [Nano Banana 3](#nano-banana-3)
  - [Multi-turn editing](#multi-turn-editing)
  - [Grounding with Google Search](#grounding-with-google-search)
- [Validation](#validation)
- [Video generation (Omni)](#video-generation-omni)
- [Video understanding](#video-understanding)
- [Errors](#errors)
- [Public API](#public-api)
- [CLI](#cli)
- [Output files](#output-files)
- [Security](#security)
- [Known limitations](#known-limitations)
- [Troubleshooting](#troubleshooting)
- [Upgrading to 2.0](#upgrading-to-20) (from 1.x)
- [Development](#development)
- [Maintainer notes](#maintainer-notes)

## Upgrading to 4.0

4.0 is a major version for one reason: `@google/genai` 3.x requires **Node.js ≥ 22**, and 4.0 moves to it (`^3.9.0`) because Nano Banana 3's fields first appear in SDK 3.8. Everything else is added. A 3.x call with the same parameters sends the same request body to the same endpoint (wire tests compare them). The full list is in the [CHANGELOG](CHANGELOG.md).

| 3.x | 4.0 |
|---|---|
| Node.js ≥ 20 | **Node.js ≥ 22** |
| `@google/genai ^2.32.0` | `^3.9.0`. SDK 3.x defaults to API version `v1`, which has no `imageConfig.task` and no Omni; every client here pins `v1beta` in code, so the SDK's `GOOGLE_GENAI_API_VERSION` variable does not move it. |
| `GeminiGenerateParams.prompt: string` | `prompt?: string`: optional in the type, because `task: 'UPSCALE'` takes images only. Every other request still needs one (a `ValidationError` before the network otherwise). |
| `IMAGE_SIZES` = `512`, `1K`, `2K`, `4K` | Adds `8K` (Nano Banana 3). Code that lists `IMAGE_SIZES` to users shows it. |
| `imageSize` shape: `512` / `2K` style only | Also `'<width>x<height>'` (`ImageSize` gains the form). A pixel size **with** `aspectRatio` is a shape violation for every model id, cataloged or not, because Google rejects the pair. |
| — | Added: `gemini-nano-banana-3` (`MODELS.GEMINI_NANO_BANANA_3`); `background`, `task`, `mask`, `thinkingLevel`, `googleSearch` and pixel `imageSize` on `generateWithGemini`; multi-turn editing two ways: `startChat()` (history in your process) and `generateWithInteractions()` with `previousInteractionId` (history stored by Google, resumable by id); Omni `referenceVideos`; video understanding `mediaProcessing` and `videoMetadata.fps`. |

The default image model is still `gemini-nano-banana-2.1`. Nano Banana 3 is paid tier only, so it is opt-in: pass `model: 'gemini-nano-banana-3'`.

**Exercised live on 2026-12-13** ([docs/LIVE-BATTERY-2026-12-13.md](docs/LIVE-BATTERY-2026-12-13.md), ≈ $3): every Nano Banana 3 feature, both multi-turn paths, grounding, `AGENTIC` video and Omni reference videos generated through the built package. Four findings changed the package before release (see the battery).

## Upgrading to 3.0

3.0 exists because Google shut down every Veo model on the Gemini API on 2026-10-22 — 2.x's video generation has failed on every call since — and named Gemini Omni Flash as the replacement. Omni is not a new Veo: it runs on a different API (Interactions, not a long-running `generateVideos` operation), returns the video from one synchronous call, and edits or extends earlier videos in later turns. So the Veo client is removed rather than repointed. Every other change is a model Google superseded or scheduled for shutdown. The full list is in the [CHANGELOG](CHANGELOG.md).

| 2.x | 3.0 |
|---|---|
| `import { GoogleGenAIVeoAPI } from 'google-genai-api/veo'` | `import { GoogleGenAIOmniAPI } from 'google-genai-api/omni'`. The `./veo` subpath is gone (`ERR_PACKAGE_PATH_NOT_EXPORTED`). |
| `generateVideo` / `generateFromImage` / `generateWithReferences` / `generateWithInterpolation` / `extendVideo` | One `generate(params)`. Omni reads the mode from the prompt and inputs: say what each image is for ("first frame", "the character in the reference image"). |
| `waitForCompletion(op)` + `downloadVideo(op, path)` | `generate` resolves when the video is done; `saveVideo(result, path)` writes it. |
| `extendVideo({ video })` | `generate({ prompt: 'Extend this video…', previousInteractionId })` — or edit it the same way. 3-10 s per turn, up to 30 s total. |
| `VEO_MODELS`, `VEO_MODEL_CONSTRAINTS`, `VEO_*` constants, `getVeoViolations`, `validateVeoParams`, `isKnownVeoModel`, all `Veo*` types | `OMNI_MODELS`, `OMNI_MODEL_CONSTRAINTS`, `OMNI_*`, `getOmniViolations`, `validateOmniParams`, `isKnownOmniModel`, `Omni*` types |
| `imageToVeoInput(path)` → `{ imageBytes, mimeType }` | `imageToInlineData(path)` → `{ data, mimeType }`, passed in `images` |
| `durationSeconds: '4' \| '6' \| '8'` | Any whole number 3-15 (default 10); 3-10 with first+last frame or when extending |
| `resolution`: `720p`, `1080p`, `4k` | `360p`, `720p`, `1080p`, `4k` (1080p and 4k are upscaled) |
| `negativePrompt`, `personGeneration`, `seed` | Not supported by Omni; passing one throws `ValidationError`. Write negatives into the prompt ("No dialogue"). |
| `saveVeoMetadata`, `parseVeoMetadata`, `generateVeoOutputPath`, `createVeoSpinner` | Removed. The CLI writes its own metadata (`interaction_id`, parameters). |
| CLI `--veo`, `--veo-*` | `--omni`, `--omni-aspect-ratio`, `--omni-resolution`, `--omni-duration`, `--omni-image` (repeatable), plus `--omni-previous`, `--omni-video`, `--omni-task`, `--omni-delivery`. A 2.x command line exits 1 with this mapping. |
| Default image model `gemini-3.1-flash-image` | `gemini-nano-banana-2.1` (Google: "recommended for all new projects"). Pass `model: 'gemini-3.1-flash-image'` to keep 2.x output; it is still cataloged. Nano Banana 2.1 has no `512` size. |
| Video understanding on `gemini-2.5-flash` (shuts down 2026-12-01) | `gemini-3.8-flash` |
| `@google/genai ^2.24.0` | `^2.32.0` (still 2.x; Node ≥ 20 unchanged). 4.0 moves to 3.x and Node ≥ 22. |

**Omni bills per call, unlike polling Veo.** Three things to know before the first one:

- `generate` is never retried automatically: every attempt is a billed generation.
- A call that times out may still have been generated and billed. Raise `timeoutMs` (default 15 minutes) rather than retrying.
- Continuing a `store: false` result does not fail. Google ignores the id it never stored and bills a new, unrelated video.

Details: [Video generation (Omni)](#video-generation-omni).

## Models

The package catalogs **current models only** — those Google has announced no shutdown for. Values below are generated from the package's constraint tables (`MODEL_CONSTRAINTS`, `OMNI_MODEL_CONSTRAINTS`), which come from Google's model pages and live probes; if Google accepts something the table does not, see [`capabilityValidation`](#validation).

### Image models

<!-- generated:image-models -->
| Model | Aspect ratios | `imageSize` | Input images | `thinkingLevel` | `googleSearch` | `background`, `task`, `mask` |
|---|---|---|---|---|---|---|
| `gemini-nano-banana-3` | all 14 | `1K`, `2K`, `4K`, `8K`, or `'<width>x<height>'` | up to 14 | `MINIMAL`, `MEDIUM`, `HIGH` | `web`, `image` | background; task (`UPSCALE`, `SVG_LAYERING`); mask |
| `gemini-nano-banana-2.1` (default) | all 14 | `1K`, `2K`, `4K` | up to 14 | `MINIMAL`, `MEDIUM`, `HIGH` | `web`, `image` | — |
| `gemini-3.1-flash-image` | all 14 | `512`, `1K`, `2K`, `4K` | up to 14 | `MINIMAL`, `HIGH` | `web`, `image` | — |
| `gemini-3.1-flash-lite-image` | all 14 | `1K` | up to 14 | `MINIMAL`, `HIGH` | — | — |
| `gemini-3-pro-image` | `1:1`, `3:2`, `2:3`, `3:4`, `4:3`, `4:5`, `5:4`, `9:16`, `16:9`, `21:9` | `1K`, `2K`, `4K` | up to 14 | `MINIMAL`, `LOW`, `MEDIUM`, `HIGH` | `web` | — |

All aspect ratios: `1:1`, `3:2`, `2:3`, `3:4`, `4:3`, `4:5`, `5:4`, `9:16`, `16:9`, `21:9`, `1:4`, `4:1`, `1:8`, `8:1`. All size tiers: `512`, `1K`, `2K`, `4K`, `8K` (uppercase K). Upscaling (Nano Banana 3) takes `2K`, `4K`, `8K`.
<!-- /generated:image-models -->

At the extreme ratios (`1:4`, `4:1`, `1:8`, `8:1`) Flash and Lite return the exact dimensions but often fill the frame with two or three repeated panels of the scene rather than one composition — model behaviour, seen in the live battery.

`imageSize` is a resolution tier, not a fixed edge: on `gemini-3.1-flash-image`, `2K` gave 2048×2048 at `1:1` and 2816×1536 at the model's default framing (live, 2026-09-22). All images carry Google's SynthID watermark.

`gemini-nano-banana-3` (released 2026-12-08) is **paid tier only**: Google lists no free-tier price for it. It is the only cataloged model with `background`, `task`, `mask`, `8K` and `'<width>x<height>'` sizes. On 2026-12-13, requests built to be refused (so unbilled) showed `background`, both tasks and pixel sizes refused by name on every other cataloged model. For `mask` and `8K` on those models the probes hit another check first, so those rows rest on Google's docs. See [Nano Banana 3](#nano-banana-3). Its output is priced like Nano Banana 2.1's at 1K-4K (about $0.034 per 1K image), and 8K is about $0.34 per image (Google's price list, 2026-12-13).

`gemini-3.1-flash-image` stays cataloged and is not marked deprecated: Google's deprecations page names `gemini-nano-banana-3` as its recommended replacement but announces no shutdown, and does not list it as deprecated. If Google sets a date, `check:lifecycle` fails and the model leaves the catalog.

`gemini-nano-banana-2.1` is Google's update to Nano Banana 2 (`gemini-3.1-flash-image`) and its recommendation for new work. Its row was checked live on 2026-11-08 at every ratio and size: 1:1 gives 1024², 2048², 4096²; 16:9 at `1K` gives 1376×768; `512` is refused by Google ("Image size 512 is not supported for this model").

### Omni models

<!-- generated:omni-models -->
| Model | Aspect ratios | Resolutions | Duration (s) | First+last frame / extension (s) | Images | Reference videos | Edit | Extend | Audio |
|---|---|---|---|---|---|---|---|---|---|
| `gemini-omni-1.2-flash` (default) | `16:9`, `9:16` | `360p`, `720p`, `1080p`, `4k` | 3-15 (default 10) | 3-10; extended up to 30 total | up to 6 | up to 3 (1 over 10 s) | yes | yes | yes |
<!-- /generated:omni-models -->

Up to 6 reference images (at most 3 per character, 2 characters). Up to 3 reference videos of at most 3 s each, or 1 when `durationSeconds` is over 10, for new videos only. Google notes that reasoning across several videos is not supported and may degrade results. An input video to edit can be up to 15 s; extension continues from its last 10 s. Omni does not take a negative prompt, system instructions or temperature. Editing or extending an *uploaded* video is not available in the EEA, Switzerland or the UK (editing videos Omni generated is). `gemini-omni-1.1-flash` is not cataloged: from 2026-12-03 Google routes it to 1.2.

### Video understanding

<!-- generated:video-model -->
Video understanding uses `gemini-3.8-flash`.
<!-- /generated:video-model -->

## Model lifecycle

- **Current models only.** A model is in the catalog if it generates and Google's [deprecations page](https://ai.google.dev/gemini-api/docs/deprecations) shows no shutdown date for it. When Google announces one, the model is removed in the next release.
- **Removal never cuts you off early.** Any string is accepted as an image or Omni model id (video understanding uses a fixed model, below). An id the package does not catalog — a model newer than this release, or one dropped from the catalog because Google announced its shutdown but still serves it — is sent with a one-time warning per client, with shape checks only (see [Validation](#validation)). `gemini-2.5-flash-image` keeps working this way until Google turns it off on 2027-03-15.
- **Checked automatically.** `npm run check:lifecycle` fails if a cataloged model has a shutdown date or is missing from Google's page. It runs weekly in CI and before every publish.
- `isKnownImageModel(id)` / `isKnownOmniModel(id)` tell you whether an id is cataloged. `MODEL_CONSTRAINTS` and `OMNI_MODEL_CONSTRAINTS` are keyed by string, so looking up a removed id compiles and returns `undefined` — check with the guard first.

## Installation

```bash
npm install google-genai-api          # library
npm install -g google-genai-api       # CLI: google-genai
```

Node.js 22 or newer. Runtime dependencies: `@google/genai`, `axios` (image URL downloads and one Files API call), `commander`, `dotenv`, `file-type`, `winston`.

## Authentication

Get a key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey). The CLI and `getGoogleGenAIApiKey()` look in this order:

1. `--api-key <key>` (CLI only)
2. `GOOGLE_GENAI_API_KEY` in the environment
3. `.env` in the current directory
4. `~/.google-genai/.env` (for global installs)

```bash
export GOOGLE_GENAI_API_KEY=your_key
# or
mkdir -p ~/.google-genai && echo "GOOGLE_GENAI_API_KEY=your_key" > ~/.google-genai/.env
```

The library classes take the key as their first constructor argument. Never commit `.env` files.

## Image generation

```typescript
import { GoogleGenAIAPI, extractGeminiParts } from 'google-genai-api';
import { imageToInlineData } from 'google-genai-api/utils';

const api = new GoogleGenAIAPI(apiKey);

// Text-to-image
const response = await api.generateWithGemini({ prompt: 'a red sports car', aspectRatio: '16:9' });

// Editing / reference images (local paths or HTTPS URLs)
const person = await imageToInlineData('./person.jpg');
const room = await imageToInlineData('https://example.com/room.jpg');
const edited = await api.generateWithGemini({
  prompt: 'Put the person in this room',
  inputImages: [person, room],
  model: 'gemini-3-pro-image',
  imageSize: '2K',
});

for (const part of extractGeminiParts(edited)) {
  if (part.type === 'image') console.log(part.mimeType, part.data.length);
  else console.log(part.content);
}
```

**`generateWithGemini(params)`**

| Param | Type | Notes |
|---|---|---|
| `prompt` | `string` | Required, except with `task: 'UPSCALE'`, which refuses one |
| `model` | `string` | Default `DEFAULT_IMAGE_MODEL`. Any id is accepted ([Model lifecycle](#model-lifecycle)). |
| `aspectRatio` | `string` | Sent as `imageConfig.aspectRatio`. Omit for the model's default framing. Per-model values: [Models](#models). Not with a pixel `imageSize`. |
| `imageSize` | `string` | Sent as `imageConfig.imageSize`: a tier (`512` … `8K`), or `'<width>x<height>'` on Nano Banana 3. Per-model values: [Models](#models). |
| `inputImages` | `InlineData[]` | `{ mimeType, data }` (base64). Per-model limit: [Models](#models). |
| `mode` | `GeminiMode` | Optional; detected from `inputImages` |
| `thinkingLevel` | `'MINIMAL' \| 'MEDIUM' \| 'HIGH'` | `thinkingConfig.thinkingLevel`, per model ([Models](#models)). `HIGH` helps dense layouts and layer splits; `MINIMAL` lowers latency but does not turn thinking off. Thinking is billed either way. |
| `googleSearch` | `('web' \| 'image')[]` | [Grounding with Google Search](#grounding-with-google-search) |
| `background`, `task`, `mask` | | Nano Banana 3 only: [Nano Banana 3](#nano-banana-3) |

Every request sends `responseModalities: ['TEXT', 'IMAGE']` (`['IMAGE']` for `UPSCALE`, as in Google's example). The three enum parameters accept any case and are sent uppercase. The response is the SDK's; `extractGeminiParts(response, { includeThoughts })` flattens `candidates[0].content.parts` into `{ type: 'text', content }` / `{ type: 'image', mimeType, data }`, skipping interim "thinking" parts unless asked. A request can return several images (layers, cutouts, one per upscaled input, an SVG and its PNG preview), and all of them come back. A response with no image (for example `finishReason: 'IMAGE_SAFETY'`) is returned as-is, with a warning naming the finish reason. Check `parts.length`.

### Nano Banana 3

`gemini-nano-banana-3` adds these, all on the same `generateWithGemini` call. Google documents them for both `generateContent` and the Interactions API; this package uses `generateContent`.

```typescript
const NB3 = 'gemini-nano-banana-3';

// Transparent RGBA PNG. 'OPAQUE' forces a background; 'AUTO' (Google's default) decides from the prompt.
await api.generateWithGemini({ model: NB3, prompt: 'A brass compass icon, crisp edges', background: 'TRANSPARENT' });

// Upscale 1-14 images to 2K, 4K or 8K (default 2K): images only, no prompt, no aspectRatio. One output per input.
await api.generateWithGemini({ model: NB3, task: 'UPSCALE', imageSize: '4K', inputImages: [small] });

// Layered, editable SVG plus a flattened PNG preview (two image parts: image/svg+xml and image/png)
await api.generateWithGemini({ model: NB3, task: 'SVG_LAYERING', prompt: 'A jazz festival poster', aspectRatio: '3:4' });

// Hard mask edit: a binary PNG the size of the first input image; white (> 127) may change, black is kept
await api.generateWithGemini({ model: NB3, prompt: 'Replace the mug with a terracotta one', inputImages: [photo], mask: maskPng });

// Exact pixel size (no aspectRatio with it)
await api.generateWithGemini({ model: NB3, prompt: 'A wide banner', imageSize: '1600x400' });
```

**Layer decomposition, object segmentation and dense perception are prompts, not parameters.** Google documents each as an ordinary edit request to Nano Banana 3 that returns several images. Examples of each mode:

| Mode | Prompt (from Google's guide) | Settings |
|---|---|---|
| Layers (3-6) | "Decompose this image into 4 separate full-canvas registered layers, keeping every element at its exact original pixel coordinates and scale: (1) the clean, fully inpainted background … (2) the torii gate … on a transparent background …" | `background: 'AUTO'`, the source's `aspectRatio`, `thinkingLevel: 'HIGH'`. Layer 0 comes back as JPEG, the others as PNG. |
| Cutout | "Segment and extract only the red espresso machine onto a transparent background. Keep the object at its original canvas position …" | `background: 'TRANSPARENT'` (applies to every returned image) |
| Several cutouts | "Extract 3 separate full-canvas transparent cutouts from this image, returning one image per object in order: (1) … (2) … (3) …" | `background: 'TRANSPARENT'` |
| Instance segmentation | "Segment each corn kernel in a distinct solid color, the other pixels will be solid black. No gradients, no borders, just solid colors." | `thinkingLevel: 'HIGH'` |
| Depth / surface normals | Google's colour-scale prompts ("Produce a metric depth map of this image using a continuous rainbow gradient: black at 0m …") | `thinkingLevel: 'HIGH'`. Opaque output is JPEG on `generateContent`, so compression touches the encoded values. Google offers lossless PNG only on the Interactions API. |

Checked before the network on Nano Banana 3 (capability rules, so `warn` sends anyway): `UPSCALE` takes no prompt, no `aspectRatio`, 1-14 images and `2K`/`4K`/`8K`, and no search tools; `SVG_LAYERING` takes no search tools and only a single turn, not a chat; a mask must be PNG. For every model id (a shape rule): a pixel `imageSize` cannot be combined with `aspectRatio`. Rules Google states that the client does not check: `8K` upscaling needs at least a `2K`-tier input, the mask must match the base image's pixel size, and the base image must be between 512×512 and the 2K budget. The API rejects those. Google advises a client timeout of 300 s or more for layers, `4K`/`8K` and SVG output. The image client sets no timeout of its own ([Known limitations](#known-limitations)).

### Multi-turn editing

Two ways to keep editing an image across turns. Both are new in 4.0.

| | `startChat()` | `generateWithInteractions()` + `previousInteractionId` |
|---|---|---|
| Where the conversation lives | in your process (the `GeminiImageChat` object) | on Google's side (unless `store: false`) |
| Resume later, from another process | no | yes, by interaction id |
| Each turn sends | the whole history, images included (input tokens grow) | only the new turn |
| API | `generateContent`, like `generateWithGemini` | Interactions, like Omni |
| Returns | the `generateContent` response | `{ interactionId, images, text?, raw }` |
| CLI | `--chat` | `--interactions`, `--image-previous <id>` (with `--chat`, each prompt continues the last) |

**Chat** (`generateContent`):

```typescript
const chat = api.startChat({ model: 'gemini-nano-banana-3' }); // default: DEFAULT_IMAGE_MODEL
const first = await chat.send({ prompt: 'A watercolor fox in a forest', aspectRatio: '1:1' });
const second = await chat.send({ prompt: 'Give the fox a red scarf' });   // edits the image above
const third = await chat.send({ prompt: 'Make it winter', thinkingLevel: 'HIGH' });
chat.getHistory(); // every turn so far, as sent to Google
```

`send` takes `generateWithGemini`'s parameters except `model` and `mode`, and validates them the same way. Settings apply to the turn they are sent with; nothing carries over. Each turn sends the whole conversation so far, images included, with the thought signatures Google requires, so later turns cost more input tokens. The history lives in the `GeminiImageChat` object: Google stores nothing, and a new process cannot resume it. A failed turn is not added. `SVG_LAYERING` is refused in a chat (Google: single turn only). To upscale in a chat, pass the images in `inputImages`; the SDK cannot send an empty turn.

**Interactions** (resumable):

```typescript
const first = await api.generateWithInteractions({ model: 'gemini-nano-banana-3', prompt: 'A watercolor fox', aspectRatio: '1:1' });
// first.images: every final image, in order, as { mimeType, data } (base64)
// later, in this process or another:
const scarf = await api.generateWithInteractions({ model: 'gemini-nano-banana-3', prompt: 'Give it a red scarf', previousInteractionId: first.interactionId });
const big = await api.generateWithInteractions({ model: 'gemini-nano-banana-3', task: 'UPSCALE', imageSize: '4K', previousInteractionId: scarf.interactionId });
```

`generateWithInteractions` takes `generateWithGemini`'s parameters (all of them, Nano Banana 3's included) plus `previousInteractionId`, `store`, `outputMimeType` and `timeoutMs`. `outputMimeType: 'image/png'` gives lossless output for opaque images too (layers, depth maps), which `generateContent` cannot request. `UPSCALE` with `previousInteractionId` needs no input image: Google upscales that interaction's image. Like Omni's `generate`, it is **never retried** (every attempt is a billed generation; the SDK's Interactions client would otherwise retry a 503 up to four times), it is bounded by `timeoutMs` (default `IMAGE_INTERACTION_TIMEOUT_MS`, 10 min), and an interaction that completes without an image throws with its `interactionId` and the model's text. **Grounding differs from `generateWithGemini`:** on 2026-12-13 Google returned the queries (`searchQueries`) and its Search Suggestions chip as HTML (`searchSuggestions`), but no source links, for a grounded image. When you need the source pages Google's terms ask you to link, use `generateWithGemini` (its `groundingMetadata.groundingChunks`). `sources` is filled only if Google sends citations. Continuing a `store: false` interaction is not something Google rejects for Omni (it silently starts over and bills); assume the same here. Background: spec 4.0 D36, D41.

### Grounding with Google Search

```typescript
const response = await api.generateWithGemini({
  prompt: 'A detailed painting of a Timareta butterfly resting on a flower',
  googleSearch: ['web', 'image'],
});
const sources = response.candidates?.[0]?.groundingMetadata?.groundingChunks; // web pages and image results
```

`'web'` grounds in Google Search text results; `'image'` (Image Search) also uses web images as visual context. Per model: [Models](#models). Google's terms when you display grounded output: link to each source's **containing page** (`groundingChunks[].web.uri`, or `groundingChunks[].image.sourceUri` for images), and if you show the source images, one click from each image must reach its page. Image Search cannot be used to search for people. Each search query is billed (5,000 free per month across Gemini 3 models, then $14 per 1,000, per Google's price list). The CLI prints the source pages and writes `groundingMetadata` to the metadata file.

## Validation

Both clients check parameters before any network call.

- **Shape rules** apply to every model id, cataloged or not, and always throw: a prompt is present and not too long; each input image has data and a well-formed `image/…` MIME type; `aspectRatio` looks like `W:H`; `imageSize` looks like `512` / `2K` (uppercase K) or `<width>x<height>`, and a pixel size comes without `aspectRatio`; `background`, `task` and `thinkingLevel` are enum names; `googleSearch` is a non-empty list of names; a `mask` comes with an input image to apply it to; video understanding's `fps` is in (0, 24]; Omni `resolution`, `durationSeconds` (whole seconds), `task` and `delivery` are well-formed, each image or video has exactly one of `data` and `uri`; the 2.x video parameters `negativePrompt`, `personGeneration` and `seed` are rejected.
- **Capability rules** are about one cataloged model, from its constraint table or from behaviour seen live on it: the value is in the model's list, the input count is within its limit, an Omni duration is 3-15 s, Omni's `task` is not combined with `previousInteractionId`, Omni reference videos are within their count and not used to edit or extend, and the Nano Banana 3 task rules ([Nano Banana 3](#nano-banana-3)). The 10-second ceiling for first+last frame and extension is left to the API: Omni decides from the prompt which of those a request is.

A violation throws `ValidationError` (an `Error`; `violations` lists every problem, each tagged `shape` or `capability`). Per-model knowledge comes from Google's docs and from observation, and both go stale, so capability rules can be downgraded:

```typescript
import { GoogleGenAIAPI, ValidationError } from 'google-genai-api';

const api = new GoogleGenAIAPI(apiKey, 'info', { capabilityValidation: 'warn' });
// A capability violation is now logged and the request is sent anyway.
// Shape violations still throw.

try {
  await new GoogleGenAIAPI(apiKey).generateWithGemini({ prompt: 'x', model: 'gemini-3.1-flash-lite-image', imageSize: '2K' });
} catch (e) {
  if (e instanceof ValidationError) console.log(e.violations); // [{ kind: 'capability', param: 'imageSize', allowed: [...], ... }]
}
```

Without a client, from `google-genai-api/config`: `getModelViolations(model, params)` and `getOmniViolations(model, params)` return the violations; `validateModelParams` throws on the first one (its 1.x contract) and `validateOmniParams` on any.

## Video generation (Omni)

```typescript
import { GoogleGenAIOmniAPI } from 'google-genai-api/omni';
import { imageToInlineData } from 'google-genai-api/utils';

const omni = new GoogleGenAIOmniAPI(apiKey);

// Text-to-video
const first = await omni.generate({ prompt: 'A woman playing violin outdoors.', durationSeconds: 8, resolution: '1080p' });
await omni.saveVideo(first, './violin.mp4');

// Edit it, then extend it — each turn is a new video
const edited = await omni.generate({ prompt: 'Make the violin invisible. Keep everything else the same.', previousInteractionId: first.interactionId });
const longer = await omni.generate({ prompt: 'Extend this video: she takes a bow.', previousInteractionId: edited.interactionId, durationSeconds: 5 });

// Images: say in the prompt what each one is for
const start = await imageToInlineData('./forest-day.png');
const end = await imageToInlineData('./forest-night.png');
const transition = await omni.generate({ prompt: 'Transition from the first frame to the last frame.', images: [start, end], durationSeconds: 6 });
```

**`generate(params)`** returns `{ interactionId, model, status, video: { mimeType, data? , uri? }, text? }`.

| Param | Type | Notes |
|---|---|---|
| `prompt` | `string` | Required. Omni infers the mode from it and the inputs. |
| `model` | `string` | Default `gemini-omni-1.2-flash`; any id is accepted ([Model lifecycle](#model-lifecycle)) |
| `images` | `({ data, mimeType } \| { uri })[]` | In the order the prompt refers to them; up to 6 |
| `video` | `{ uri } \| { data, mimeType }` | A video to edit or extend (up to 15 s). Upload with `GoogleGenAIVideoAPI.uploadVideoFile`. |
| `referenceVideos` | `({ uri } \| { data, mimeType })[]` | Reference videos for a **new** video: up to 3 (1 over 10 s), each up to 3 s. Best for visual likeness; their audio is ignored. Not with `video` or `previousInteractionId`. Say in the prompt how to use each. |
| `previousInteractionId` | `string` | Edit or extend the video an earlier call produced |
| `aspectRatio`, `resolution`, `durationSeconds` | | Sent as `response_format`; values: [Omni models](#omni-models) |
| `task` | `OmniTask` | Mode fallback (`generation_config.video_config.task`). Google: try the prompt first. **Not with `previousInteractionId`** — the API rejects the pair; to edit or extend with a task, pass `video`. |
| `delivery` | `'inline' \| 'uri'` | `uri` returns a Files API link instead of base64. Google recommends it over 4 MB, but inline returned 6 MB (4k, 3 s) and 8 MB (360p, 15 s) without trouble live. `saveVideo` handles both. |
| `store` | `boolean` | `false` is faster, but the result can then not be continued. **Google does not reject a later `previousInteractionId` for it**: it silently generates a new, unrelated video, and bills for it (live 2026-11-08). |
| `timeoutMs` | `number` | Default `OMNI_TIMEOUTS.REQUEST` (15 min) |

Wall time observed live (3 s clips): 360p ≈ 14 s, 720p ≈ 20 s, 1080p ≈ 38 s, 4k ≈ 91 s; 4k at 15 s took 213 s. An extension returns the whole video (3 s + 10 s → 13 s).

**One call, never retried.** `generate` is synchronous: it resolves when the video exists. It is never retried automatically, because every attempt is a billed generation — the SDK's Interactions client otherwise retries a 503 up to four times. An interaction that completes without a video (for example, refused by safety filters) throws with `interactionId` and whatever text the model returned.

`getModelInfo(model?)` returns a cataloged model's constraints and throws for an uncataloged id.

## Video understanding

```typescript
import { GoogleGenAIVideoAPI } from 'google-genai-api';

const video = new GoogleGenAIVideoAPI(apiKey);
const file = await video.uploadVideoFile('./clip.mp4'); // Files API, up to 200 MB
const result = await video.generateFromVideo({
  prompt: 'What happens between 0:30 and 1:30?',
  fileUri: file.uri,
  mimeType: file.mimeType,
  videoMetadata: { startOffset: '30s', endOffset: '1:30' },
});
await video.deleteVideoFile(file.uri); // best-effort
```

Offsets accept `"90s"`, `"90"`, `"1m30s"`, `"1:30"`, `"1:15:30"`. Supported formats are in `VIDEO_MIME_TYPES` (`google-genai-api/config`).

| Param | Notes |
|---|---|
| `videoMetadata.fps` | Frames sampled per second, in (0, 24] (Google's default 1). Below 1 suits long, mostly static video (lectures); higher suits fast motion. Checked before the network. |
| `mediaProcessing` | `'STATIC'` (Google's default: frames at a fixed rate, all in context; best under ~5 minutes) or `'AGENTIC'` (the model navigates the timeline and loads only what the prompt needs; for long videos, up to 88% fewer video tokens per Google). Google documents clipping and `fps` for static processing. With `AGENTIC` the response also holds `tool_call` / `tool_response` parts of type `MEDIA_PROCESSING`. |

## Errors

**Outside production** (`NODE_ENV` ≠ `production`), a failed API call rethrows the SDK's own error object (same class, `name` and message) with these properties added. A frozen or sealed error is rethrown as is, without them.

| Property | Meaning |
|---|---|
| `classification` | `AUTH`, `TRANSIENT`, `USER_ACTIONABLE`, `SAFETY_BLOCKED`, `AUDIO_BLOCKED`, `NETWORK`, `TIMEOUT` |
| `surface` | `image` (`GoogleGenAIAPI`), `video` (`GoogleGenAIOmniAPI`) or `video-understanding` (`GoogleGenAIVideoAPI`) |
| `status` | HTTP status, when there is one |
| `interactionId` | Omni only, when the interaction itself failed or produced no video. It may have been billed; keep the id to report it. |

(`code`, a gRPC code, is still on the type; no 3.0 client sets it.)

**In production**, the caller gets a new `Error` with the same properties and a message that names the category, for example:

```text
Image generation failed (HTTP 400): Image size 2K is not supported for this model
Video generation failed: authentication or permission failure (HTTP 403).
Image generation failed: a temporary error occurred (HTTP 429). Please try again.
Video generation failed (HTTP 402): Your prepayment credits are depleted. Please go to AI Studio …
Video generation failed: the request timed out. The video may still have been generated and billed; raise timeoutMs rather than retrying.
```

Only Google's own `error.message` is included, and only for rejected requests and safety blocks. Never included: the body's `details` (project and quota identifiers), text from a non-Gemini response such as a proxy page, anything for auth or rate-limit failures, and `cause` (Node prints cause chains). Validation errors are thrown before any API call and are never rewritten.

Exceptions, the same in every environment:

- **A video file that cannot be found** (`generateFromVideo`): a message of its own, classified `USER_ACTIONABLE`. Google usually answers a missing, expired or other-project file with 403, so the message says it may have expired (48 hours), been deleted, or belong to another project.
- **A poll that runs out of attempts** (an Omni `uri` video that never becomes ACTIVE, or video upload processing): the package's own error, with `isTimeout: true`, thrown as is.

> **Logs are not sanitized.** On failure the clients log the SDK's full error message — including any `details` — at `error` level, in every environment, as 1.x did. That reaches your logs, not your callers. Set the log level (second constructor argument, or `--log-level`) accordingly.

## Public API

Types for everything below — `GeminiGenerateParams`, `GeminiResponse`, `GeminiChatOptions`, `GeminiChatSendParams`, `ImageInteractionParams`, `ImageInteractionResult`, `GroundingMetadata`, `ImageBackground`, `ImageTask`, `ImageThinkingLevel`, `SearchType`, `VideoMediaProcessing`, `OmniGenerateParams`, `OmniResult`, `ModelConstraint`, `Violation`, … — are exported from the root: `import type { … } from 'google-genai-api'`.

### `google-genai-api`

```typescript
import {
  GoogleGenAIAPI,       // image generation and editing; startChat() → GeminiImageChat
  GeminiImageChat,      // multi-turn image editing (the class startChat returns)
                        // GoogleGenAIAPI.generateWithInteractions: resumable multi-turn (Interactions API)
  GoogleGenAIVideoAPI,  // video understanding
  extractGeminiParts,   // flatten a response into text/image parts
  ValidationError,      // thrown before any API call
} from 'google-genai-api';
```

### `google-genai-api/omni`

```typescript
import {
  GoogleGenAIOmniAPI,
  OMNI_MODELS,
  OMNI_TIMEOUTS,
  getGoogleGenAIApiKey,
} from 'google-genai-api/omni';
```

### `google-genai-api/video`

```typescript
import { GoogleGenAIVideoAPI, getGoogleGenAIApiKey } from 'google-genai-api/video';
```

### `google-genai-api/config`

```typescript
import {
  // catalog
  MODELS,
  DEFAULT_IMAGE_MODEL,
  MODEL_CONSTRAINTS,
  ASPECT_RATIOS,
  IMAGE_SIZES,
  IMAGE_BACKGROUNDS,
  IMAGE_TASKS,
  IMAGE_THINKING_LEVELS,
  IMAGE_INTERACTION_TIMEOUT_MS,
  SEARCH_TYPES,
  SUPPORTED_IMAGE_MIME_TYPES,
  GEMINI_MODES,
  API_VERSION,          // 'v1beta', pinned in every client
  OMNI_MODELS,
  OMNI_MODEL_CONSTRAINTS,
  OMNI_ASPECT_RATIOS,
  OMNI_RESOLUTIONS,
  OMNI_TASKS,
  OMNI_TIMEOUTS,
  VIDEO_MIME_TYPES,
  VIDEO_SIZE_LIMITS,
  VIDEO_TIMEOUTS,
  DEFAULT_OUTPUT_DIR,
  // validation
  ValidationError,
  getModelViolations,
  getOmniViolations,
  validateModelParams,
  validateOmniParams,
  validateVideoParams,
  isKnownImageModel,
  isKnownOmniModel,
  isPixelImageSize,     // true for '<width>x<height>'
  detectGeminiMode,
  // keys and helpers
  getGoogleGenAIApiKey,
  validateApiKeyFormat,
  redactApiKey,
  parseTimeOffset,
} from 'google-genai-api/config';
```

### `google-genai-api/utils`

```typescript
import {
  imageToInlineData,     // local path or HTTPS URL → { mimeType, data }
  validateImageUrl,      // SSRF checks (see Security)
  validateImagePath,     // magic-byte check
  validateVideoPath,     // format, size, magic bytes
  saveBase64Image,
  saveMetadata,
  generateFilename,
  ensureDirectory,
  extractVideoMetadata,
  formatTimeOffset,
  createSpinner,
  setLogLevel,
  logger,
  pause,
} from 'google-genai-api/utils';
```

`GoogleGenAIAPI` and `GoogleGenAIOmniAPI` take `(apiKey, logLevel = 'info', options?)`; `options.capabilityValidation` is `'error'` (default) or `'warn'`. `GoogleGenAIVideoAPI` takes `(apiKey, logLevel = 'info')`: it has no constraint table to validate against.

## CLI

```bash
google-genai <mode> --prompt "…" [options]
```

| Mode | |
|---|---|
| `--gemini` | Image generation/editing with `--model` (default `gemini-nano-banana-2.1`) |
| `--model <id>` | Image model; implies image mode. Any id is sent (uncataloged ids with a warning). |
| `--gemini-3-pro` | Shorthand for `--model gemini-3-pro-image` |
| `--omni` | Video generation and editing |
| `--video` | Video understanding (needs `--input-video`) |

| Option | |
|---|---|
| `-p, --prompt <text...>` | One or more prompts (each is a separate request) |
| `-i, --input-image <path>` | Input/reference image; repeat for several |
| `-a, --aspect-ratio <ratio>` | Omit for the model's default framing |
| `--image-size <size>` | `512`, `1K`, `2K`, `4K`, `8K`, or `<width>x<height>` — per model |
| `--background`, `--task`, `--mask <path>` | Nano Banana 3: `TRANSPARENT`/`OPAQUE`/`AUTO`; `UPSCALE` (no `--prompt`) or `SVG_LAYERING`; a PNG mask for the first `--input-image` |
| `--thinking-level <level>` | `MINIMAL`, `MEDIUM`, `HIGH` — per model |
| `--search <type>` | `web` or `image`; repeat for both. Sources are printed and written to the metadata. |
| `--chat` | The prompts become turns of one conversation; input images and the mask go with the first turn |
| `--interactions`, `--image-previous <id>`, `--image-mime <type>` | Image mode through the Interactions API: each run prints an interaction id; `--image-previous` continues one (and implies `--interactions`); `--image-mime image/png` for lossless output |
| `--capability-validation <mode>` | `error` (default) or `warn` |
| `--omni-model`, `--omni-aspect-ratio`, `--omni-resolution`, `--omni-duration` | Omni settings; Google's defaults when omitted (`gemini-omni-1.2-flash`, `16:9`, `720p`, 10 s) |
| `--omni-image <path>` | Image to animate, a first/last frame, or a reference; repeat (up to 6, in order) |
| `--omni-previous <id>` | Edit or extend the video of an earlier run (each run prints its id) |
| `--omni-video <path>` | Upload a video (up to 15 s) to edit or extend |
| `--omni-ref-video <path>` | Upload a reference video for a new video; repeat (up to 3) |
| `--omni-task`, `--omni-delivery` | Mode fallback; `inline` (default) or `uri` |
| `--input-video`, `--video-start`, `--video-end`, `--video-fps`, `--video-processing` | Video understanding |
| `-o, --output-dir <path>` | Default `datasets/google`, or `GOOGLE_GENAI_OUTPUT_DIR` |
| `--api-key`, `--log-level` | |
| `--examples` | Worked examples |

The CLI exits 1 on a validation error, an API error, a run that returns no image or no video analysis (the message names the `finishReason` or block reason), and when no mode is given. `--help` and `--examples` exit 0.

```bash
google-genai --model gemini-3.1-flash-lite-image --prompt "a flat paper-plane icon"
google-genai --gemini-3-pro --prompt "hyper-real mountain lake" --image-size 4K
google-genai --omni --prompt "rain on a window, single continuous shot" --omni-resolution 1080p --omni-duration 8
google-genai --omni --prompt "the cat in this photo wakes up and stretches" --omni-image ./cat.png
google-genai --video --input-video ./clip.mp4 --prompt "Summarize" --prompt "List key moments with timestamps"
```

## Output files

The CLI writes under `--output-dir` (default `datasets/google`), one directory per model:

```text
datasets/google/
├── gemini-nano-banana-2.1/
│   ├── 20261108_101530_a-red-apple.jpg
│   └── 20261108_101530_a-red-apple.json
├── omni/gemini-omni-1.2-flash/
│   ├── 20261108_102210_waves-at-dusk.mp4
│   └── 20261108_102210_waves-at-dusk.json   # interaction_id, parameters, bytes
└── video-analysis/
```

Images take the extension of the bytes the model returned (JPEG from the current models for opaque images, so `.jpg`; PNG for transparent ones; `.svg` for `SVG_LAYERING`) and share their stem with the metadata file. When a response holds several images they are saved as `…_1.jpg`, `…_2.png`, in the order returned (for layers, Layer 0 first). An upscale run, which has no prompt, is named `…_upscale`. With `--search`, the metadata also holds `grounding` (Google's `groundingMetadata`); with `--chat`, `chat.turn`. Image metadata:

```json
{
  "model": "gemini-nano-banana-2.1",
  "timestamp": "2026-11-08T10:15:30.123Z",
  "prompt": "a red apple",
  "parameters": { "aspectRatio": "16:9", "imageSize": "2K" },
  "finishReason": "STOP",
  "outputs": [{ "type": "image", "filename": "20261108_101530_a-red-apple.jpg" }],
  "text": []
}
```

With `--search` and `--chat` the same file gains:

```json
{
  "chat": { "turn": 2 },
  "parameters": { "googleSearch": ["web", "image"] },
  "grounding": {
    "imageSearchQueries": ["timareta butterfly"],
    "groundingChunks": [{ "image": { "sourceUri": "https://…", "imageUri": "https://…" } }, { "web": { "uri": "https://…", "title": "…" } }]
  }
}
```

`outputs` lists the files actually written (1.x regenerated names here that did not match).

## Security

- **API keys** are logged only redacted (last four characters), and only at `debug`.
- **Image URLs** (`imageToInlineData`, `--input-image`) must be HTTPS and may not reach an internal address: `localhost`, the cloud metadata hosts, or any address in the loopback, private, link-local (incl. `169.254.169.254`), carrier-grade NAT, unique-local (`fc00::/7`), multicast or reserved ranges, including when written as IPv4-mapped (`[::ffff:a9fe:a9fe]`), IPv4-compatible (`[::169.254.169.254]`), NAT64, 6to4 or Teredo IPv6, or in numeric forms (`2130706433`, `0x7f.1`). The list of ranges is in `src/download-guard.ts`. The check runs three times: on the URL before downloading; **at connect time** on every address the hostname resolves to (so a second DNS answer, or one that changes after the first check, is caught); and on **every redirect**, which must stay HTTPS and pass the same address check.
- **Downloads** time out after 60 s, are capped at 50 MB, follow at most 5 redirects, and must be PNG, JPEG, WebP or GIF both by `Content-Type` and by magic bytes; the type sent to Gemini is the one the bytes show. Local files are checked by magic bytes.
- **Error messages** in production are limited as described in [Errors](#errors).

See [Known limitations](#known-limitations) for what the URL checks do not cover.

## Known limitations

- **The URL checks cover addresses, not proxies.** With `HTTPS_PROXY` set, the connection goes to the proxy and the target is resolved by the proxy, outside these checks. The IP ranges are a fixed list of special-purpose blocks; an internal network that uses public address space is not recognised as internal.
- **Nano Banana 3 needs a paid-tier key.** What a free-tier key gets back has not been observed; expect an error from Google, not from this package.
- **Image chats live in one process.** `startChat` keeps the history in memory and resends it every turn; it cannot be resumed elsewhere and grows in tokens per turn. For a conversation Google stores, use `generateWithInteractions` with `previousInteractionId`.
- **Few timeouts on API calls.** Omni generation is bounded (`OMNI_TIMEOUTS.REQUEST`, 15 min, overridable per call) and so are image downloads (60 s) and the video-file delete (30 s). Image generation, video understanding and the Omni `uri` download (the SDK's `files.download`) use the SDK's defaults, which set none.
- **Video understanding uses a fixed model**, `gemini-3.8-flash`, with no override. When Google shuts it down, calls either fail or are silently routed to another model, the pattern Google's deprecations page shows for its recent flash and Omni shutdowns. Routing changes answers, token use and cost with no error. `check:lifecycle` flags the announcement for the next release (a routed id still carries a shutdown date in Google's table), not for installed copies.
- **Some Omni mistakes cost a generation instead of an error.** Continuing a `store: false` interaction silently makes a new video. Extending past 30 s in total fails only after about a minute of server time ("Request contains an invalid argument"). The client cannot check either one, because it does not know an earlier interaction's storage or length.
- **An Omni call that times out may still have been billed.** The request is synchronous; if the client gives up, Google may finish the video anyway, and there is no operation to resume. Raise `timeoutMs` for 4k or 15 s rather than retrying.
- **What has been exercised live.** 4.0: the battery in [docs/LIVE-BATTERY-2026-12-13.md](docs/LIVE-BATTERY-2026-12-13.md): Nano Banana 3's background, pixel sizes, upscale to 2K/8K, SVG, mask, layers, 8K and thinking; grounding on NB3 and 3 Pro; the chat and the Interactions path, CLI included; `AGENTIC` video; Omni reference videos. Before it, 53 unbilled probes settled the per-model rules. Not exercised: a free-tier key on Nano Banana 3, and image `store: false`. 3.0: the battery in [docs/LIVE-BATTERY-2026-11-08.md](docs/LIVE-BATTERY-2026-11-08.md) (through the built package; one key, US region). It covered the Nano Banana 2.1 grid; every Omni aspect ratio, resolution and duration; every mode, task and delivery; editing and extension, including uploaded videos; video understanding on `gemini-3.8-flash`; the error surface; and the CLI. Image models and video understanding from 2.0: [docs/LIVE-BATTERY-2026-09-23.md](docs/LIVE-BATTERY-2026-09-23.md). **Not** exercised live: other regions (Omni's EEA/CH/UK limits), a 429 or a safety refusal on Omni, the rate-limit and long-processing branches of upload polling, and Pro's thought parts.
- **No total-size check on input images.** Validation checks the count; the Gemini API rejects requests over its inline size limit. Up to 14 input images were exercised live on Nano Banana 2.1 (3.0 battery); 4.0 has not exercised Nano Banana 3's.
- **The constraint tables come from Google's docs and a set of live probes** (see the list above). `capabilityValidation: 'warn'` exists because the docs have been wrong. Omni's regional limits (uploaded-video editing in the EEA, CH, UK) are not modeled.
- **A vendor field this package does not declare cannot be sent.** The SDK only serializes fields it knows; new ones arrive in a release.
- **SDK drift is detected weekly, not prevented.** The package depends on `@google/genai ^3.9.0`; a new 3.x minor is tested by the weekly workflow, not at your install.
- **Not wrapped:** video-to-image (Nano Banana models accept video input), streaming and background execution of image interactions, and `includeThoughts` as a request option (`extractGeminiParts` can still keep thought parts the model returns).
- **Logs include full SDK error messages** ([Errors](#errors)).

## Troubleshooting

**`GOOGLE_GENAI_API_KEY not found`** — set the variable or create a `.env` ([Authentication](#authentication)).

**`… (HTTP 403)`, or "API key was reported as leaked"** — Google has disabled that key; create a new one.

**`Invalid aspect ratio` / `Invalid imageSize` / `accepts at most N input images`** — the value is not in that model's list ([Models](#models)). If Google has started accepting it, pass `capabilityValidation: 'warn'` (`--capability-validation warn`).

**`returned no image (finishReason: IMAGE_SAFETY)`** — the prompt or input was blocked; rephrase. Other finish reasons are listed in Google's docs.

**`negativePrompt is not supported by Gemini Omni`** (or `personGeneration`, `seed`) — a 2.x Veo parameter ([Upgrading to 3.0](#upgrading-to-30)); write negatives into the prompt ("No dialogue", "No text on screen").

**`--veo … removed in 3.0`** — Google shut Veo down; use `--omni` ([Upgrading to 3.0](#upgrading-to-30)).

**`HTTP 402 … prepayment credits are depleted`** — the key's project has no prepaid balance left; top it up in AI Studio under the project's billing. Every model returns this, not only video.

**`Model '…' is not in this package's catalog`** — a warning, not an error: the request was sent. Check the id if it was a typo.

**Omni `completed without a video`** — usually a safety refusal; the error includes what the model said and the `interactionId`. Rephrase, or describe the edit more simply ("Keep everything else the same").

**`429 … spend-based rate limit`** — Google caps the rate of spend per account by billing history and tier; it is not a per-minute request quota. Space requests out (the battery ran fine at one every 20 s) and retry; the error is classified `TRANSIENT`.

## Upgrading to 2.0

This table records the 1.x → 2.0 step; its Veo rows describe 2.x, which 3.0 replaced with Omni ([Upgrading to 3.0](#upgrading-to-30)). 2.0 exists because Google retired most of what 1.x wrapped, and because 1.x never sent the aspect ratio you passed. Nothing below was removed on this package's own initiative: every removal is a model Google shut down or announced a shutdown for. The full list is in the [CHANGELOG](CHANGELOG.md).

**Requires Node.js ≥ 20** (the `@google/genai` 2.x floor).

| 1.x | 2.0 |
|---|---|
| `generateWithImagen({ prompt, numberOfImages, aspectRatio })` | `generateWithGemini({ prompt, aspectRatio })` — one image per call; call again for more. Imagen was shut down on 2026-08-17. |
| `extractImagenImages(res)` | `extractGeminiParts(res)` |
| `MODELS.IMAGEN` | `DEFAULT_IMAGE_MODEL` or `MODELS.GEMINI_3_1_FLASH` |
| `MODELS.GEMINI` (`gemini-2.5-flash-image`, shutdown 2026-10-02) | Removed — use `DEFAULT_IMAGE_MODEL`. It was removed rather than pointed at a new model so code that used it fails visibly instead of silently switching models. |
| `MODELS.GEMINI_3_PRO` = `gemini-3-pro-image-preview` | Same key, now the GA `gemini-3-pro-image` |
| Implicit default model `gemini-2.5-flash-image` | `gemini-3.1-flash-image` |
| `aspectRatio` accepted but **never sent** | Sent (`imageConfig.aspectRatio`). **Output framing now follows the value you pass.** Omit it to keep what 1.x actually gave you: the model's default framing. |
| `aspectRatio` defaulted to `1:1` | No default |
| — | `imageSize` (`512`, `1K`, `2K`, `4K`, per model) |
| One input image | Up to 14, per model |
| `generateWithGemini` did not validate | Validates before any API call; throws `ValidationError`. `capabilityValidation: 'warn'` downgrades table-based rejections to warnings. |
| Unknown model id: CLI and Veo threw | Sent with a one-time warning (see [Model lifecycle](#model-lifecycle)) |
| `validateModelParams` / `validateVeoParams` threw `Error`, also for unknown ids | Throw `ValidationError` (an `Error`), not for unknown ids |
| `detectGeminiMode` threw on more than one image | Never throws on count |
| `extractGeminiParts` returned thought parts as output | Skips them; `{ includeThoughts: true }` keeps them |
| `GeminiResponse.parts` (not an SDK field) | Removed; parts are in `candidates[0].content.parts` |
| `VEO_MODELS.VEO_3`, `VEO_3_FAST`, `VEO_2` (shut down 2026-06-30) | `VEO_3_1`, `VEO_3_1_FAST`, `VEO_3_1_LITE` |
| `durationSeconds: '5'` (Veo 2 only) | `'4'`, `'6'` or `'8'` |
| `VeoGenerateParams.seed` | Removed: the Gemini Developer API rejects it (every 1.x call with a seed failed). Passing it throws `ValidationError`. |
| `VeoModelConstraint.resolution1080p` | Still there, deprecated; use `durationRequired` |
| Veo polling retried 429/502/503 and any error whose message contained "network" or "timeout" | Retries only a failed poll request (network error, timeout, 408, 429, any 5xx); a job that finished with an error is thrown at once. (Veo itself is gone in 3.0: [Upgrading to 3.0](#upgrading-to-30).) |
| Video upload polling retried any error whose message contained "network", "timeout" or "processing" | Retries only a failed poll request, as Veo does; a 429 still waits 60 s |
| Production errors: one generic sentence | Category sentence plus Google's own message for rejected requests; `status`, `classification` etc. on every error. See [Errors](#errors). |
| Types not importable | `import type { GeminiGenerateParams, … } from 'google-genai-api'` |
| CLI `--imagen`, `-n/--number-of-images` | `--gemini` / `--model <id>`; one image per call |
| CLI `--aspect-ratio` defaulted to `1:1` | No default |
| CLI exited 0 when no image came back | Exits 1, naming the `finishReason` |

## Development

```bash
git clone https://github.com/aself101/google-genai-api.git && cd google-genai-api
npm install
npm run verify           # typecheck (source and tests), build, test
npm run check:lifecycle  # cataloged models vs Google's deprecations page
npm run readme:tables    # re-render the generated README tables
node dist/cli.js --help
```

Tests run offline. Most mock the SDK; `test/wire.test.ts` runs the real SDK serializer against a stubbed `fetch` and checks the request body, and `test/cli.test.ts` runs the built CLI in a subprocess against canned responses.

**Releasing** is manual. `npm publish` runs `check:release`, which refuses unless `CHANGELOG.md` has a heading for the version and an empty `[Unreleased]`, the build succeeds, the tarball holds only `package.json`, `dist/`, `README.md`, `LICENSE`, `CHANGELOG.md` and no `dist/` file without a `src/` module, and `check:lifecycle` passes (it needs network; `npm run check:release -- --offline` uses the committed snapshot of Google's page).

## Maintainer notes

- `.github/workflows/sdk-drift.yml` runs weekly: the full suite against the newest `@google/genai` 3.x, and `check:lifecycle` against Google's live page. A failure opens an issue labeled `sdk-drift` or `model-lifecycle`. GitHub disables scheduled workflows in public repositories after 60 days without activity — re-enable it under Actions if it has gone quiet.
- When `check:lifecycle` fails: remove the model from the catalog (constants, constraints, types, CLI examples) in the next release. Its id keeps working through passthrough until Google turns it off.

## Related packages

- [`openai-image-api`](https://github.com/aself101/openai-image-api) — OpenAI GPT Image
- [`bfl-api`](https://github.com/aself101/bfl-api) — Black Forest Labs FLUX
- [`kling-api`](https://github.com/aself101/kling-api) — Kling video and image
- [`ideogram-api`](https://github.com/aself101/ideogram-api) — Ideogram
- [`stability-ai-api`](https://github.com/aself101/stability-ai-api) — Stability AI

This project is an independent wrapper and is not affiliated with Google.

## License

MIT — see [LICENSE](LICENSE).
