# google-genai-api 4.0 — specification

| | |
|---|---|
| Version | v0.2.2 (built on branch `release/4.0`; free probes and paid live battery run 2026-12-13; consumer-validate run #1 folded) |
| Date | 2026-12-13 |
| Target repo | `misc/npm-packages/google-genai-api`, branch `release/4.0` |
| From → To | 3.0.0 (`099dd73`, published 2026-11-08) → 4.0.0 |
| Decision owner | Alex |
| Settled decisions | Bump `@google/genai` to `^3.9` and ship as 4.0.0, because SDK 3.x needs Node ≥ 22. Pin `apiVersion: 'v1beta'` in all clients. Keep `gemini-nano-banana-2.1` as the default. (Alex, 2026-12-13.) The 2.0 rule stands: the catalog lists current models only (2.0 spec D2). |
| Ship gate | §7: every check green, a review run, **and** the paid live battery (§7.2), which waits for Alex's budget call. No publish without Alex's yes. |
| Predecessor | [`google-genai-api-3.0-spec-v0_1_2.md`](./google-genai-api-3.0-spec-v0_1_2.md). D1–D31 still hold except where a decision below says otherwise. |
| Vendor source | `docs/api/*.md`, fetched 2026-12-13 from `aistudio.google.com/docs/*.md`; SDK typings of `@google/genai@3.9.0` (`dist/genai.d.ts`) |
| Tags | **[LIVE]** observed against the real API · **[PROBE]** a request Google refused before generating (unbilled), see `probes-4.0-2026-12-13.jsonl` · **[DOC]** vendor docs snapshot · **[SDK]** SDK typings · **[VERIFY]** unresolved; §7.2 settles it |

## 0. Summary

Alex's gap list of 2026-12-13 named ten things the 3.0 package does not wrap. All ten are in 4.0. Nine of them sit on `generateContent`, the transport the image and video-understanding clients already use; Omni already ran on the Interactions API. The exception is item 5, `previous_interaction_id`, an Interactions-only concept. 4.0 ships it, beside a chat on `generateContent`: two multi-turn paths (D36, D41; Alex's ruling 2026-12-13). SDK 3.x moved the default API version to `v1`. Google's own `v1` refuses `imageConfig.task` and does not list the Omni model, so the `v1beta` pin Alex asked for is required, not cosmetic (D32).

## 1. Evidence

### 1.1 Vendor state [DOC]

- `gemini-nano-banana-3`: released 2026-12-08, no shutdown date (`deprecations.md`). Its model page lists `1K` (default), `2K`, `4K`, `8K`; inputs text, image, video; native alpha via `imageConfig.background`; `imageConfig.task` `UPSCALE` and `SVG_LAYERING`; hard mask editing via `Part.imageMetadata.referenceType` `BASE_IMAGE`/`MASK`; layer decomposition, object segmentation and dense perception; web and image search grounding; thinking `minimal`/`medium` (default)/`high`. Free tier: "Not available".
- `gemini-3.1-flash-image`: no shutdown date. The deprecations page now names `gemini-nano-banana-3` as its recommended replacement (it named `gemini-nano-banana-2.1` on 2026-11-08). It is in the page's main table, not under "Deprecated models".
- Image guide (`generate-content_image-generation.md`): every Nano Banana 3 feature has a `generateContent` JavaScript example. Background, task, image metadata and `8K` "require the `v1beta` API version". Layer decomposition, segmentation and dense perception are prompts plus `background`/`thinkingLevel`, returning several image parts. Upscale rules: images only, 1–14, no `aspectRatio`, `2K`/`4K`/`8K` (default `2K`), `8K` needs a `2K`-tier input, no tools. SVG rules: single turn, no tools. Mask rules: PNG, same pixel size as the base, base between 512×512 and the 2K budget. Multi-turn on `generateContent` is `ai.chats.create`, with thought signatures handled by the SDK. Thinking table: NB3 and NB2.1 `minimal`/`medium`/`high`; 3.1 Flash and 3.1 Flash Lite `minimal`/`high`; `gemini-3-pro-image` absent. Image Search: NB3, NB2.1, 3.1 Flash.
- Omni guide (`omni.md`, model `gemini-omni-1.2-flash`): "Videos from 11 to 15 seconds support 1 reference video (up to 3 seconds long), while videos from 3 to 10 seconds support up to 3 reference videos". Reference videos are "only supported when generating a new video, not when editing or extending". It also says "Referencing or reasoning across multiple videos is not supported. Attempting multi-video prompting may result in degraded model performance". The guide states both and this spec quotes both.
- Video understanding (`generate-content_video-understanding.md`): `Part.mediaProcessing` `STATIC` (default) or `AGENTIC`; agentic supported on `gemini-3.8-flash` among others; "In static mode, you can clip video intervals, set custom frame sampling rates (`fps` in `(0, 24]`)".
- Pixel sizes: the guides do not document them. The SDK does [SDK]: `ImageConfig.imageSize` "custom pixel dimensions in `<width>x<height>` format … cannot be combined with `aspect_ratio`".

### 1.2 Probes [PROBE, 2026-12-13, 53 requests, all refused before generation]

Script `scripts/probes-4.0.mjs`; record `probes-4.0-2026-12-13.jsonl`.

| Question | Answer |
|---|---|
| Does `v1` know `imageConfig.task`? | No: "Unknown name \"task\" at 'generation_config.image_config'". `models.list` on `v1`: 29 models, no `gemini-omni-1.2-flash`; on `v1beta`: 70, with it. Bogus-key control → 400. |
| Pixel sizes, per model | NB3 accepts the form ("Supported values are: 1K, 2K, 4K, 8K, or '<width>x<height>'"); with `aspectRatio` → "aspect_ratio cannot be specified when image_size is set to custom pixel dimensions". NB2.1, 3.1 Flash, 3.1 Flash Lite, 3 Pro → "Unsupported image_size '1024x1024'". |
| `background` off NB3 | NB2.1, 3.1 Flash, 3 Pro → "Transparent image generation is not supported by this model". |
| `mask`, `8K` off NB3 | Inconclusive: refused by the size check (`'3K'`) and the background enum (`CLEARX`) first. Those rows are [DOC]. |
| `task` off NB3 | `UPSCALE` and `SVG_LAYERING` → "… is not supported for model …" on NB2.1, 3.1 Flash, 3.1 Flash Lite, 3 Pro. |
| Upscale rules on NB3 | text → "Upsampling doesn't accept text"; `aspectRatio` → refused; `1K` → "Supported values are: 2K, 4K, 8K"; 15 images → "takes 1 to 14 images, from the request or else the previous model turn". |
| Thinking | NB3 `LOW` refused; 3.1 Flash `MEDIUM` refused. 3 Pro: inconclusive (the size check fired first). |
| NB3 `512` | "Image size 512 is not supported for this model". |
| Video `fps` 30 on `gemini-3.8-flash` | "fps must be less than or equal to 24". |
| Omni reference-video counts | Inconclusive: file access (403) is checked before the count. [VERIFY] §7.2. |

### 1.3 SDK [SDK, DOC]

`@google/genai` 3.0.0: Node ≥ 22; default Gemini Developer API version `v1`; `GOOGLE_GENAI_API_VERSION` env var, outranked by `apiVersion` in code. 3.8.0: `ImageConfig.background`, `ImageConfig.task`, `Part.imageMetadata`. 3.9.0 is current. `models.generateContent` still does not retry without `retryOptions` (read in `dist/node/index.mjs` `apiCall`), so the image path still bills once per call. `Chat.sendMessage` uses the message's `config` **in place of** the chat's (`params.config ?? this.config`), and refuses an empty message ("PartListUnion is required").

## 4. Decisions

Numbering continues from the 3.0 spec.

**D32 — SDK `^3.9.0`, Node ≥ 22, `v1beta` pinned in code.** `API_VERSION = 'v1beta'` (exported from `./config`) goes into every `new GoogleGenAI(...)`, next to `vertexai: false` (D5). In code it outranks `GOOGLE_GENAI_API_VERSION`, so an environment cannot move the package to `v1`, where `task` is unknown and Omni is unlisted (§1.2). This is the same endpoint 3.x used (SDK 2.x defaulted to `v1beta`), so no request moves. Negative control: the bare SDK bump failed 6 wire/CLI tests (`/v1/` paths). A wire test sends through all three clients with and without `GOOGLE_GENAI_API_VERSION=v1`. CI matrix 22, 24; the drift job tracks 3.x. This answers 3.0 D23's deferred question: `/v1/interactions` is not where Omni lives for this key.

**D33 — Nano Banana 3 cataloged; the default stays Nano Banana 2.1 (Alex).** NB3 is paid tier only, and a default that fails on a free-tier key is worse than one that works everywhere. The row follows §1.1/§1.2. `inputImagesMax: 14` is [DOC], from the guide's "Nano Banana models allow you to mix up to 14 reference images", not from the model page. What a free-tier key gets from NB3 is [VERIFY], and it cannot be settled with the battery's paid key.

**D34 — The Nano Banana 3 features are parameters of `generateWithGemini`, not new methods.** They are fields of the same `generateContent` request, and 2.0 D15/3.0 D19 favour one call that sends what the caller set. `background`, `task` and `thinkingLevel` take Google's enum names in any case and are sent uppercase. Their shape rule is "an enum-like name", open per D3, so a value Google adds later reaches the vendor. `googleSearch` is a list of `'web' | 'image'`, mapped generically to `searchTypes.<type>Search`. `mask` tags the **first** input image `BASE_IMAGE` and sends the mask after the images, tagged `MASK`. The rejected alternative was a `role` field on each input image, which makes every caller of `InlineData` think about roles. The SDK calls BASE_IMAGE optional ("If no image is marked, the model selects"), but sending it removes the guess. Text stays first in the parts, as in every earlier release. Google's examples put text last, so whether order matters is [VERIFY].

Rule classification (D30: scope decides):
- **Shape**, every id: prompt required unless `task` is `UPSCALE`; pixel `imageSize` form; pixel size + `aspectRatio` (Google states it generally, and the SDK documents it for `ImageConfig`); a `mask` with no input image; `googleSearch` a non-empty list of names; enum-like names.
- **Capability**, cataloged ids: the values each row lists; and the task rules, which apply only to models that list the task (NB3). The task rules are: `UPSCALE` with a prompt, an `aspectRatio`, no images, a mask or search; `SVG_LAYERING` with search or in a chat; a non-PNG mask. They are capability because they are NB3's rules, observed on NB3. An unknown id that takes `task` is not held to them.
- Not checked, left to the API: `8K` upscale input tier; mask and base pixel sizes; base-image size limits. Checking them needs decoding images; 2.0 §6 kept the client to counting.

`responseModalities` is `['IMAGE']` for `UPSCALE` (Google's example) and `['TEXT','IMAGE']` otherwise. Whether `UPSCALE` also accepts `TEXT,IMAGE` is [VERIFY]; the choice follows the doc rather than guessing.

**D35 — Layer decomposition, segmentation and dense perception ship as documentation, not API.** Google implements each as an edit prompt to NB3 with `background`/`thinkingLevel`, returning several image parts (§1.1). The package already returns every final image part, and the CLI already saves several with `_N` suffixes. So the honest wrapper is the parameters plus a README table of Google's prompts. A `decompose(image, layers)` method would claim a control the API does not give, the same reasoning as 3.0 D19. Alex's note ("Interactions API; large, verify generateContent support first") is answered by §1.1: all three are documented on `generateContent`. The one Interactions-only piece, `response_format.mime_type` (lossless opaque output for depth maps), shipped with D41 as `outputMimeType`.

**D36 — Multi-turn editing ships two ways: a chat on `generateContent`, and `previous_interaction_id` on the Interactions API (Alex, 2026-12-13).** Alex's item 5 named `previous_interaction_id`, an Interactions-only field. The first build shipped only `startChat()` and flagged the substitution. Alex's ruling, after the trade-off was laid out: "Add it to 4.0 first". So both ship:
- `startChat()` → `GeminiImageChat.send()` over the SDK's `Chat` on `generateContent`. The history and the thought signatures live in the process and are resent each turn. Config is passed per turn, because the SDK replaces rather than merges config (§1.3). It cannot be resumed elsewhere.
- `generateWithInteractions()` with `previousInteractionId` (D41). Google stores the history, a later process resumes by id, and only the new turn is sent.

The chat stays because it is Google's documented `generateContent` pattern and works on the response shape every other image call returns. Upscaling "the previous turn" without resending images is possible only on the Interactions path; the SDK's chat refuses an empty message (§1.3).

**D37 — Video understanding: `mediaProcessing` and `videoMetadata.fps`.** `mediaProcessing` is sent uppercase on the video part, beside `fileData` (Google's example). Its shape rule is "an enum-like name". `fps` must be a finite number in (0, 24]: Google's documented range for every model, refused at 30 on `gemini-3.8-flash` [PROBE], so it is a shape rule. It throws `ValidationError`, the first `ValidationError` in the video-understanding client, which had no validation table (README: "it has no constraint table"). Whether `AGENTIC` together with clipping or `fps` is refused, ignored or honoured is [VERIFY]. The client does not block it.

**D38 — `gemini-3.1-flash-image` is not marked deprecated.** Alex left this optional. Google names a replacement but announces no shutdown and does not list the model as deprecated (§1.1). A `@deprecated` tag would put strikethrough on every caller's `MODELS.GEMINI_3_1_FLASH` and claim more than Google says. The README and the `Models` type say what Google says: a recommended replacement and no shutdown. If Google sets a date, D16's lifecycle gate removes the model in the next release.

**D39 — Omni reference videos.** `referenceVideos` is a separate parameter from `video`. They are different roles (a likeness source vs. the clip to edit), and Google forbids combining them. They are sent as video blocks after any edit video and before the images. Capability rules: more than `maxReferenceVideos` (3); more than `maxReferenceVideosLong` (1) when `durationSeconds` is over `interpolationAndExtensionMaxSeconds` (10); any with `video` or `previousInteractionId`. All [DOC]; §1.2 could not reach the count check for free. The 3 s per-clip limit is left to the API, because the client does not know a clip's length. CLI `--omni-ref-video` uploads through the Files API and deletes in `finally`, like `--omni-video`.

**D40 — The CLI's prompt-less run.** `--task UPSCALE` is the one image run without `--prompt`. It makes one request and writes `…_upscale.*`. `--task UPSCALE` with `--prompt` goes to the client like any request: on a model that lists `UPSCALE` it is a capability violation (exit 1, or sent under `--capability-validation warn`). The CLI does not add a rule of its own (run #1, CGC-1). Flags whose rules do not depend on the prompt (`--video-fps`, `--video-processing`, Omni counts and durations) are checked before any upload. `--chat` turns the prompts into turns of one `GeminiImageChat`, with `--input-image`/`--mask` on the first turn only; outside image mode it exits 1. An `image/svg+xml` part is saved as `.svg`. Grounding sources (`groundingChunks[].web.uri`, `.image.sourceUri`) are printed, because Google's display terms require a link to each containing page, and `groundingMetadata` is written to the metadata as `grounding`.

**D41 — `generateWithInteractions`: the image client's Interactions path.** One method on `GoogleGenAIAPI`, not a new client class. It is the same model family, the same parameters and the same validation (`_checkParams`, D30 scope). Only the transport and the result differ, so a second class would split one catalog across two entry points. It mirrors Omni's `generate`:
- `interactions.create` with `retries: { strategy: 'none' }` (3.0 D22; negative control: without it, one 503 made 5 calls), and `timeout_ms` defaulting to `IMAGE_INTERACTION_TIMEOUT_MS` (10 min; Google advises ≥ 300 s for layers, 4K/8K and SVG).
- An interaction that is not `completed`, or that completed without an image, throws with `interactionId`. This differs from `generateWithGemini`, which returns an image-less response with a warning (a 1.x contract). The Interactions path has no such contract, and Omni's precedent is to throw.
- The wire names come from Google's Interactions image guide and SDK 3.9's types: `response_format{type:'image', aspect_ratio, image_size, background, mime_type}`, `generation_config{thinking_level, image_config.task}`, input `annotations[{type:'image_metadata', reference_type}]`, and `tools[{type:'google_search', search_types:['web_search','image_search']}]`. Enum values are lowercase; the package's own params keep the `generateContent` spelling and are converted. Media come before the text, as in Google's examples.
- Result: `{ interactionId, model, status, images, text?, sources?, searchQueries?, searchSuggestions?, raw }`. `images` is every image block of the `model_output` steps, in order; `output_image` holds only the last one, which would drop layers. Grounding (live R8): the steps carry the queries and a Search Suggestions HTML chip, but no `url_citation` annotations for image output. So linked sources are a `generateWithGemini` feature, and `sources` stays for when Google adds them.

Interactions-only rules: `outputMimeType` (shape: `image/png` or `image/jpeg`, a closed list since run #3); `TRANSPARENT` + `image/jpeg` (shape: an API-wide rule from Google's `response_format` table, the same footing as 3.0's closed `delivery` list; consumer-validate run #3 asked whether stale-able vendor rules belong in shape, and the `delivery` precedent decides it); `UPSCALE` needs no input image with `previousInteractionId` (Google: "from the request or else the previous model turn"); `SVG_LAYERING` refused with `previousInteractionId` (single turn). CLI: `--interactions`, `--image-previous <id>` (implies it), `--image-mime`; with `--chat`, each prompt continues the previous prompt's id.

## 5. What did not change

The `generateContent` body for any 3.x parameter set (wire test "none of the new parameters set → the 3.0 request, unchanged"; every 3.0 wire test passes unmodified). Error surface (D13, D26–D31). Omni's no-retry (D22). The catalog rule (D2) and passthrough (D3).

## 6. Known gaps (README → Known limitations)

Video-to-image; streaming and background execution of image interactions; `includeThoughts` as a request option; image-client timeouts (Google advises ≥ 300 s for layers, `4K`/`8K`, SVG; the SDK default sets none, as in 3.x).

## 7. Ship gate

### 7.1 Checks

`npm run verify` (typecheck, build, 534 tests), `check:lifecycle` live and `--offline` (7 ids, all without a shutdown), `check:lifecycle --control` (fails as designed), `check:release`, README tables. Negative controls run in this build: the bare SDK bump (6 failures, D32); per-turn chat config dropped (1 failure, D36); the `MASK` tag dropped (1 failure, D34).

### 7.2 Paid live battery — **run 2026-12-13, ≈ $2.98** ([`../LIVE-BATTERY-2026-12-13.md`](../LIVE-BATTERY-2026-12-13.md))

Every [VERIFY] below was settled except item 11, since no free-tier key was available. Changes made from it: AGENTIC + clipping/fps is a shape rule (B21); a mask may use the previous turn as base (B16, closes CGC-2); 3 Pro thinking levels (B14/R6); the CLI prints the id on its own line (R7). Kept despite evidence: the 3 reference-video ceiling, although Google accepted 4 (B24), because it is the documented support level and `warn` sends more.

Plan as run:

Estimated **≈ $5–8** at Google's 2026-12-13 prices (NB3 1K $0.034, 2K $0.050, 4K $0.113, 8K $0.340 per image; Omni at 360p). Each line settles a [VERIFY]:

1. NB3 `background` `TRANSPARENT` / `OPAQUE` / `AUTO` at 1K: PNG with alpha / JPEG / either.
2. NB3 `UPSCALE` 1K→2K, →4K, and a 2K→8K pass; one output per input; whether `responseModalities: TEXT,IMAGE` is also accepted (D34).
3. NB3 `SVG_LAYERING` 2K: an `image/svg+xml` part and a PNG preview; CLI writes `.svg`.
4. NB3 mask edit (text-first part order, D34) and a layer decomposition (4 layers): unmasked pixels kept; Layer 0 JPEG, others PNG.
5. NB3 `1024x1536`, `8K` generation, thinking `MINIMAL`/`HIGH`.
6. Grounding: NB3 web+image, `gemini-3-pro-image` web; `groundingMetadata` shape (`image.sourceUri`).
7. `gemini-3-pro-image` with a `thinkingLevel` in `warn` mode: settles whether its row should list levels (D33/§1.2 inconclusive).
8. Chat: three turns on NB3; the third sees the first's image; a turn after a refused turn.
9. Video understanding on an Omni clip: `AGENTIC`; `fps: 0.5`; `AGENTIC` + clipping (D37).
10. Omni: two 3 s 360p clips as reference videos at 8 s (accepted), two at 12 s and four at 8 s (expected refusals, D39); a reference video + `previousInteractionId` sent in `warn` mode.
11. A free-tier key on NB3, if one is available (D33). Otherwise stays [VERIFY].

## 7.3 consumer-validate run #1 (tracker `google-genai-api`, personal org, 2026-12-13)

WARN: gate min 74 (bored-observer) under 75; average 87. Folded in the same branch:
- CGC-3: README and test titles said `mask`/`8K` were refused live on the other models; the probes hit other checks first. Wording corrected; test cases carry [PROBE]/[DOC]; §1.2 gains the row.
- CGC-1 → **D40 amended**: the CLI no longer hard-exits `--task UPSCALE` with `--prompt`. The client's capability rule decides, so `warn` and uncataloged ids behave as in the library.
- DX: `--video-fps`/`--video-processing` and the Omni count/duration rules are checked before any upload (`getVideoUnderstandingViolations`, and `getOmniViolations` with placeholder URIs). Negative control: the 3 new CLI tests and the 2 UPSCALE tests fail on the pre-fix `cli.ts`.
- DX: a capability message names the cataloged models that have the feature.
- `_sendChatTurn` is private now; `GeminiImageChat` receives closures, so no underscore method ships in `.d.ts`.
- Docs: untested-live notice moved to Upgrading to 4.0 and the Nano Banana 3 section; types listed; metadata sample; `features` no longer duplicates the enforced fields.
- Left open: **CGC-2** (a chat turn's mask needs an input image, though Google may take the previous turn as base) → §7.2 item 8; **CGC-4** (`semantic-masking` mode is inert; removing it is a breaking type change, and wording now separates it from `mask`); bored-observer's repetition of 3.0 billing text.

## 8. Open questions for Alex

- ~~Q1 (D36)~~ Settled 2026-12-13: add `previous_interaction_id` to 4.0 (D41).
- ~~Q2~~ Settled 2026-12-13: $5-8 for the battery.
- **Q3 (D38).** Confirm: no `@deprecated` on `gemini-3.1-flash-image`.

## Changelog

- v0.1.0 (2026-12-13): first version, written with the build on `release/4.0`.
- v0.2.2 (2026-12-13): consumer-validate run #3 folded. `mediaProcessing` and `outputMimeType` are closed lists; one single-turn rule for SVG (chat, previousInteractionId, CLI --chat/--image-previous); `hasPreviousTurn` needs an earlier image; §0, §6, D35, D41 brought in line with D41 shipping.
- v0.2.1 (2026-12-13): code-audit run #2 folded. First-turn chat masks refused again (`hasPreviousTurn`); TRANSPARENT+JPEG is a shape rule; the CLI refuses `--chat` SVG before turn 1; an empty `--image-previous` is refused; a failed interaction's id is printed; the original error is logged at debug. R8: Interactions grounding returns no source links.
- v0.2.0 (2026-12-13): D36 rewritten after Alex's ruling (both ways ship); D41 added (`generateWithInteractions`); Q1, Q2 settled.
- v0.1.1 (2026-12-13): §7.3 run #1 folded; D40 amended (UPSCALE+prompt is the client's capability rule, not a CLI exit); §1.2 `mask`/`8K` row marked inconclusive (CGC-3).
