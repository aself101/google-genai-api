# Live battery — 2026-12-13 (4.0)

Run through `dist/`, the built package, on branch `release/4.0`, with one key (US region, prepay billing). Script: `scripts/live-battery-4.0.mjs`. Raw record: [`specs/live-4.0-2026-12-13.jsonl`](specs/live-4.0-2026-12-13.jsonl). It holds round 1 (B1–B26), round 2 (R1–R7) and the R7 re-run. In round 2's first two rows, the check id was overwritten by the interaction id, a logging bug in the script fixed before the re-run. Budget set by Alex: $5–8. Estimated spend **≈ $2.98** from Google's 2026-12-13 price list; the real figure is on the AI Studio billing page. Before this run, 53 free probes (all refused before generation) settled the per-model rules: [`specs/probes-4.0-2026-12-13.jsonl`](specs/probes-4.0-2026-12-13.jsonl).

**Result (before R8): 38 rows (37 checks plus one re-run). 34 passed. B23's refusal was the outcome the package's rule predicts. B21, B24 and the first R7 run are findings 2, 4 and 6 below. Findings 1 and 3 came from checks that passed: Google accepted something the package refused. Five of the six findings changed the package before release.**

## What passed

| Area | Check | Evidence |
|---|---|---|
| Nano Banana 3 background | `TRANSPARENT`, `OPAQUE`, `AUTO` (B1–B3) | PNG color type 6 (RGBA); JPEG; AUTO chose RGBA PNG for a sticker |
| Pixel size | `1024x1536` (B4) | exactly 1024×1536 |
| Upscale | 1K → `2K` (B5), 2K → `8K` (B6); with `previousInteractionId` and no image (R3) | 2048², 8192² (24 MB); one output per input; 2048² from the previous turn |
| SVG | `SVG_LAYERING` (B7); CLI (B26) | `image/svg+xml` + `image/png`; CLI wrote `_1.svg`, `_2.png` |
| Mask | 1024×1536 base + generated PNG mask (B8) | edited image at the base's size |
| Layers | 3 layers via `generateContent` (B9); via Interactions with `outputMimeType: 'image/png'` (R5) | JPEG + 2 RGBA PNG; all PNG |
| 8K | generation (B10) | 8192², 31 MB, 27 s |
| Thinking | NB3 `MINIMAL` / `HIGH` (B11) | 211 / 1,397 thought tokens |
| Grounding | NB3 web+image (B12), 3 Pro web (B13) | `groundingChunks` with `image.sourceUri` / `web.uri`, `imageSearchQueries`, `searchEntryPoint` |
| Chat | 3 turns (B15) | an image each turn; history 6 |
| Interactions | new interaction, continuation, lossless PNG for opaque output (R1, R2, R4); CLI `--interactions` then `--image-previous` (R7) | new id per turn; PNG color type 2; both CLI runs exit 0 |
| Video understanding | `AGENTIC` (B19), `fps: 0.5` (B20) | 2 `MEDIA_PROCESSING` tool parts; correct description |
| Omni reference videos | 2 references at 8 s, 360p (B22) | 8.04 s video |

## Findings

1. **Google takes the previous turn as a mask's base (B16).** A chat turn with only a `MASK` part and a prompt returned an edited image. The package refused a mask with no input image (a shape rule), so it was stricter than Google. **Changed:** in a chat or with `previousInteractionId`, a mask needs no input image.
2. **`AGENTIC` rejects clipping and `fps` (B21).** Google: "[start_offset, end_offset, fps] are only supported when `media_processing` is set to `STATIC`" (400, 173 ms, unbilled). **Changed:** a shape violation before the network.
3. **3 Pro takes every thinking level (B14, R6).** Google's thinking-level table omits `gemini-3-pro-image`, so the row accepted none. `MINIMAL`, `LOW`, `MEDIUM` and `HIGH` each generated. **Changed:** the row lists all four, and `ImageThinkingLevel` gains `LOW` (Nano Banana 3 refuses it).
4. **Four Omni reference videos were accepted (B24)**, against the guide's "up to 3". **Not changed:** the documented ceiling stays as the capability rule, because it is what Google says it supports and the guide warns that multi-video prompting degrades output. `capabilityValidation: 'warn'` sends more.
5. **Two references at 12 s are refused, but only after ~31 s of server time (B23)**, with a generic "Request contains an invalid argument". The package's rule (1 reference over 10 s) catches this before the network; without the rule, that attempt may be billed.
6. **The CLI printed the interaction id inside parentheses (R7).** A copy of `--image-previous <id>)` keeps the `)` and fails with a 400. The battery's own parser did exactly that. **Changed:** the id ends its line, for images and for Omni.

7. **The Interactions API returns no source links for grounded images (R8, after code-audit run #2).** With `googleSearch: ['web', 'image']`, the steps held `google_search_call` (the queries) and `google_search_result` (only a `search_suggestions` HTML chip). The output carried no `url_citation` annotations, though SDK 3.9 types them. **Changed:** `generateWithInteractions` returns `searchQueries` and `searchSuggestions`, and `sources` only when Google sends citations. The CLI prints the queries and says where source links are not available. For linked sources, use `generateWithGemini` (B12). The first R8 run is recorded as FAIL in the JSONL because its check expected sources. A second, unrecorded run dumped the step shape.

## Not exercised

- A free-tier key on Nano Banana 3: none was available.
- Whether a mask's unmasked pixels are byte-exact (outputs are JPEG).
- `store: false` continuation for images.
- Other regions.
