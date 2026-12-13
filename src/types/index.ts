/**
 * Google GenAI API Type Definitions
 *
 * Comprehensive TypeScript types for the Google GenAI API wrapper,
 * including Gemini image, video-understanding, and Gemini Omni video models.
 */

import type { GroundingMetadata } from '@google/genai';

/** The SDK's grounding type, as `GeminiCandidate.groundingMetadata` carries it. */
export type { GroundingMetadata };

// ==================== API CONFIGURATION TYPES ====================

/**
 * Options for initializing the GoogleGenAIAPI class.
 */
export interface GoogleGenAIApiOptions {
  /** Google GenAI API key */
  apiKey?: string | null;
  /** Logging level (debug, info, warn, error) */
  logLevel?: string;
}

/**
 * Options for initializing the GoogleGenAIVideoAPI class.
 */
export interface GoogleGenAIVideoApiOptions {
  /** Google GenAI API key */
  apiKey?: string | null;
  /** Logging level (debug, info, warn, error) */
  logLevel?: string;
}

/**
 * Options for `extractGeminiParts`.
 */
export interface ExtractGeminiPartsOptions {
  /** Include interim "thinking" parts (`thought: true`). Default false: only final output. */
  includeThoughts?: boolean;
}

/**
 * Third constructor argument of `GoogleGenAIAPI` and `GoogleGenAIOmniAPI`.
 */
export interface GoogleGenAIClientOptions {
  /**
   * What to do when a known model's constraint table rejects a parameter
   * (a `capability` violation). `'error'` (default) throws `ValidationError`
   * before any network call; `'warn'` logs each violation and sends the request
   * anyway — for when the vendor accepts something the table does not know yet.
   * Shape violations always throw.
   */
  capabilityValidation?: 'error' | 'warn';
}

// ==================== MODEL TYPES ====================

/**
 * Gemini model identifiers.
 */
export type GeminiModel =
  | 'gemini-nano-banana-3'
  | 'gemini-nano-banana-2.1'
  | 'gemini-3.1-flash-image'
  | 'gemini-3.1-flash-lite-image'
  | 'gemini-3-pro-image'
  | 'gemini-3.8-flash';

/**
 * Gemini image-generation model identifiers this package catalogs
 * (current models only — spec D2).
 */
export type GeminiImageModel = Exclude<GeminiModel, 'gemini-3.8-flash'>;

/**
 * Any image model id. Known ids autocomplete; any other string is accepted and
 * sent without capability validation (spec D3), so a model Google releases
 * after this package does, or one dropped from the catalog that Google still
 * serves, stays usable.
 */
export type ImageModelId = GeminiImageModel | (string & {});

/**
 * All supported models.
 */
export interface Models {
  /** Added in 4.0. Paid tier only. */
  GEMINI_NANO_BANANA_3: GeminiModel;
  /** Added in 3.0. The default image model. */
  GEMINI_NANO_BANANA_2_1: GeminiModel;
  /**
   * Google names `gemini-nano-banana-3` as its recommended replacement. No
   * shutdown is announced, so it stays cataloged (spec 4.0 D38).
   */
  GEMINI_3_1_FLASH: GeminiModel;
  GEMINI_3_1_FLASH_LITE: GeminiModel;
  GEMINI_3_PRO: GeminiModel;
  GEMINI_VIDEO: GeminiModel;
}

// ==================== ASPECT RATIO & RESOLUTION TYPES ====================

/**
 * Image aspect ratios for Gemini image models.
 */
export type AspectRatio =
  | '1:1'
  | '3:2'
  | '2:3'
  | '3:4'
  | '4:3'
  | '4:5'
  | '5:4'
  | '9:16'
  | '16:9'
  | '21:9'
  | '1:4'
  | '4:1'
  | '1:8'
  | '8:1'
  | (string & {});

/**
 * Gemini image output sizes (`imageConfig.imageSize`). Uppercase K; `'512'` is
 * the 3.1 Flash half-K tier; `'8K'` is Nano Banana 3 only. Nano Banana 3 also
 * takes exact pixel dimensions as `'<width>x<height>'` (e.g. `'1024x1024'`),
 * which cannot be combined with `aspectRatio`. Which sizes a model accepts is
 * in its constraint.
 */
export type ImageSize = '512' | '1K' | '2K' | '4K' | '8K' | `${number}x${number}` | (string & {});

/**
 * `imageConfig.background` (Nano Banana 3). `TRANSPARENT` returns an RGBA PNG;
 * `OPAQUE` forces an opaque image (JPEG unless the input was PNG); `AUTO`
 * (Google's default) decides from the prompt and any input alpha channel.
 */
export type ImageBackground = 'AUTO' | 'TRANSPARENT' | 'OPAQUE';

/**
 * `imageConfig.task` (Nano Banana 3). Unset, the model decides from the prompt
 * and inputs.
 * - `UPSCALE`: upscale 1-14 input images to `imageSize` (`2K`, `4K`, `8K`;
 *   default `2K`), one output per input, in order. No prompt, no aspectRatio.
 * - `SVG_LAYERING`: a layered, editable SVG (`image/svg+xml`) plus a flattened
 *   PNG preview. Single turn only; no search tools.
 */
export type ImageTask = 'UPSCALE' | 'SVG_LAYERING';

/**
 * `thinkingConfig.thinkingLevel` for image models. Per model: Nano Banana 3 and
 * 2.1 take `MINIMAL`, `MEDIUM` (default), `HIGH`; 3.1 Flash and 3.1 Flash Lite
 * take `MINIMAL` (default) and `HIGH`; 3 Pro took all four live. `MINIMAL` lowers latency but does not
 * turn thinking off. Thinking tokens are billed either way.
 */
export type ImageThinkingLevel = 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH';

/** Grounding with Google Search: `web` (text results) and/or `image` (Image Search). */
export type SearchType = 'web' | 'image';

// ==================== MODE TYPES ====================

/**
 * Gemini generation modes.
 */
export type GeminiMode = 'text-to-image' | 'image-to-image' | 'semantic-masking';

/**
 * Gemini modes object.
 */
export interface GeminiModes {
  TEXT_TO_IMAGE: GeminiMode;
  IMAGE_TO_IMAGE: GeminiMode;
  SEMANTIC_MASKING: GeminiMode;
}

// ==================== DATA TYPES ====================

/**
 * Inline data format for Gemini API (base64-encoded image).
 */
export interface InlineData {
  /** MIME type (e.g., 'image/png', 'image/jpeg') */
  mimeType: string;
  /** Base64-encoded image data */
  data: string;
}

/**
 * File data for video understanding.
 */
export interface FileData {
  /** File URI from Files API */
  fileUri: string;
  /** Video MIME type */
  mimeType: string;
  /** Optional video clipping metadata */
  videoMetadata?: VideoClipMetadata;
}

// ==================== GENERATION PARAMETER TYPES ====================

/**
 * Parameters for Gemini image generation.
 */
export interface GeminiGenerateParams {
  /**
   * Generation or editing prompt. Required, except with `task: 'UPSCALE'`,
   * which takes images only (Google rejects text with it).
   */
  prompt?: string;
  /** Input images for editing / reference (per-model limit: `MODEL_CONSTRAINTS[model].inputImagesMax`) */
  inputImages?: InlineData[];
  /**
   * Aspect ratio, sent as `imageConfig.aspectRatio`. Omit it to let the model
   * choose the framing — which is what every 1.x call actually got, because 1.x
   * never sent this value (spec §1.4).
   */
  aspectRatio?: AspectRatio;
  /** Output size, sent as `imageConfig.imageSize` (per-model: `MODEL_CONSTRAINTS[model].imageSizes`) */
  imageSize?: ImageSize;
  /** Model to use (default `DEFAULT_IMAGE_MODEL`); unknown ids pass through with a warning */
  model?: ImageModelId;
  /** Override auto-detection mode */
  mode?: GeminiMode;
  /** `imageConfig.background` (Nano Banana 3); see `ImageBackground` */
  background?: ImageBackground | (string & {});
  /** `imageConfig.task` (Nano Banana 3); see `ImageTask` */
  task?: ImageTask | (string & {});
  /** `thinkingConfig.thinkingLevel`; see `ImageThinkingLevel`. Any case is accepted; sent uppercase */
  thinkingLevel?: ImageThinkingLevel | (string & {});
  /**
   * Ground the image in Google Search results: `['web']`, `['image']` or both.
   * The response's `candidates[0].groundingMetadata` lists the sources; Google
   * requires showing a link to each source page when you display them, and
   * Image Search cannot be used to search for people. Billed per search query.
   */
  googleSearch?: Array<SearchType | (string & {})>;
  /**
   * Hard mask edit (Nano Banana 3): a binary PNG the size of the first input
   * image. White pixels (> 127) may change; black pixels are kept. The first
   * entry of `inputImages` is sent as the base image; any others are references.
   */
  mask?: InlineData;
}

/**
 * Parameters for `GoogleGenAIAPI.generateWithInteractions`: those of
 * `generateWithGemini` (except `mode`) plus the Interactions API's own.
 */
export interface ImageInteractionParams extends Omit<GeminiGenerateParams, 'mode'> {
  /**
   * Continue an earlier interaction: edit (or upscale) the image it produced,
   * with the whole conversation as context. Google stores the history; nothing
   * is resent. Not with `task: 'SVG_LAYERING'` (single turn only).
   */
  previousInteractionId?: string;
  /**
   * `false` asks Google not to store the interaction. Its id then gives no
   * context to a later call, but Google does not reject that call: on Omni it
   * silently starts over and bills (live 2026-11-08). Default: not sent (Google stores it).
   */
  store?: boolean;
  /**
   * `response_format.mime_type`: `'image/png'` gives lossless output for opaque
   * images too (layers, depth maps), which `generateContent` cannot request.
   * `'image/jpeg'` cannot be combined with `background: 'TRANSPARENT'`.
   */
  outputMimeType?: 'image/png' | 'image/jpeg' | (string & {});
  /** Request timeout in ms (default `IMAGE_INTERACTION_TIMEOUT_MS`, 10 min) */
  timeoutMs?: number;
}

/** What `generateWithInteractions` returns. */
export interface ImageInteractionResult {
  /** Pass as `previousInteractionId` to keep editing this image */
  interactionId: string;
  model: string;
  status: string;
  /** Every final image the model returned, in order (layers, cutouts, SVG + preview) */
  images: Array<{ mimeType: string; data: string }>;
  /** Text the model returned alongside, if any */
  text?: string;
  /**
   * Grounding sources (`googleSearch`): each `url_citation` annotation on the
   * output. The SDK types them, but for image output Google returned none in
   * the 2026-12-13 live battery (R8): source links come back on
   * `generateWithGemini` (`groundingMetadata`), not here.
   */
  sources?: Array<{ url: string; title?: string; imageUrl?: string }>;
  /** Grounding: the queries Google ran (`google_search_call` steps) */
  searchQueries?: string[];
  /**
   * Grounding: Google's "Search Suggestions" chip, as HTML (`google_search_result`
   * steps). Google's grounding terms require showing it with grounded output.
   */
  searchSuggestions?: string[];
  /** The SDK's interaction object as Google returned it (steps, usage, search calls) */
  raw: unknown;
}

/** Options for `GoogleGenAIAPI.startChat`. */
export interface GeminiChatOptions {
  /** Model for every turn (default `DEFAULT_IMAGE_MODEL`); unknown ids pass through with a warning */
  model?: ImageModelId;
}

/** One chat turn: `generateWithGemini`'s parameters without `model` and `mode`. */
export type GeminiChatSendParams = Omit<GeminiGenerateParams, 'model' | 'mode'>;

/**
 * Parameters for video understanding.
 */
export interface VideoGenerateParams {
  /** Analysis prompt */
  prompt: string;
  /** File URI from uploadVideoFile() */
  fileUri: string;
  /** Video MIME type */
  mimeType: string;
  /** Optional video clipping and frame-rate metadata */
  videoMetadata?: VideoClipMetadata;
  /**
   * How the model reads the video (`Part.mediaProcessing`). `STATIC` (Google's
   * default): frames at a fixed rate, all in context; best for short clips.
   * `AGENTIC`: the model navigates the timeline and loads only what the prompt
   * needs; best for long videos, up to 88% fewer tokens (Google). Clipping and
   * `fps` work only with `STATIC`: with `AGENTIC` they throw `ValidationError`
   * before the network (Google refuses the pair, live 2026-12-13).
   */
  mediaProcessing?: VideoMediaProcessing | (string & {});
}

/** `Part.mediaProcessing` for video understanding. */
export type VideoMediaProcessing = 'STATIC' | 'AGENTIC';

/**
 * Video clipping metadata for time-based analysis.
 */
export interface VideoClipMetadata {
  /** Start offset (e.g., "30s") */
  startOffset?: string;
  /** End offset (e.g., "90s") */
  endOffset?: string;
  /** Frames sampled per second, in (0, 24] (Google's default 1). Below 1 suits long, mostly static video */
  fps?: number;
}

// ==================== RESPONSE TYPES ====================

/**
 * Part extracted from Gemini response.
 */
export interface GeminiPart {
  /** Part type */
  type: 'text' | 'image';
  /** Text content (for text parts) */
  content?: string;
  /** MIME type (for image parts) */
  mimeType?: string;
  /** Base64 image data (for image parts) */
  data?: string;
}

/**
 * Gemini API response structure.
 */
export interface GeminiResponse {
  /** Response candidates */
  candidates?: GeminiCandidate[];
  /** Set when the prompt itself was blocked; there are then no candidates */
  promptFeedback?: { blockReason?: string };
}

/**
 * Gemini response candidate.
 */
export interface GeminiCandidate {
  /** Search sources and queries when `googleSearch` was used (the SDK's type) */
  groundingMetadata?: GroundingMetadata;
  /** Content object */
  content?: {
    /** Parts array */
    parts?: GeminiResponsePart[];
  };
  /** Why generation stopped: `STOP`, or e.g. `IMAGE_SAFETY` / `IMAGE_RECITATION` when no image is returned */
  finishReason?: string;
}

/**
 * Gemini response part.
 */
export interface GeminiResponsePart {
  /** Opaque signature the model needs back in a later turn; `GeminiImageChat` keeps it */
  thoughtSignature?: string;
  /** True for an interim "thinking" part (e.g. gemini-3-pro-image's draft images), not final output */
  thought?: boolean;
  /** Text content */
  text?: string;
  /** Inline data (image) */
  inlineData?: {
    /** MIME type */
    mimeType?: string;
    /** Base64 data */
    data?: string;
  };
}

/**
 * Video upload result from Files API.
 */
export interface VideoUploadResult {
  /** File URI for referencing */
  uri: string;
  /** File name */
  name: string;
  /** Video MIME type */
  mimeType: string;
  /** Processing state (ACTIVE, PROCESSING, FAILED) */
  state: string;
  /** File size in bytes */
  sizeBytes: number;
}

/**
 * File info from Files API.
 */
export interface FileInfo {
  /** File URI */
  uri: string;
  /** File name */
  name: string;
  /** MIME type */
  mimeType: string;
  /** Processing state */
  state: string;
  /** File size in bytes */
  sizeBytes: number;
  /** Error info if failed */
  error?: {
    message?: string;
  };
}

/**
 * Video analysis result.
 */
export interface VideoAnalysisResult {
  /** Analysis text */
  text: string;
  /** Extracted timestamp frames */
  frames: VideoFrame[];
}

/**
 * Video frame with timestamp.
 */
export interface VideoFrame {
  /** Timestamp string (e.g., "1:30") */
  timestamp: string;
  /** Description/context around timestamp */
  description: string;
}

// ==================== CONSTRAINT TYPES ====================

/**
 * Model constraint for Gemini models.
 */
export interface ModelConstraint {
  /** Supported aspect ratios */
  aspectRatios?: AspectRatio[];
  /** Accepted `imageSize` values; `null`/absent means the model does not take the parameter */
  imageSizes?: ImageSize[] | null;
  /** Maximum prompt length */
  promptMaxLength?: number;
  /** Number of images constraints (1.x field, kept for compatibility; no current model sets it) */
  numberOfImages?: {
    min: number;
    max: number;
    default: number;
  };
  /** Maximum input images (Gemini) */
  inputImagesMax?: number;
  /** `background` values accepted; absent: the model does not take it */
  backgrounds?: ImageBackground[];
  /** `task` values accepted; absent: the model does not take it */
  tasks?: ImageTask[];
  /** `imageSize` values accepted with `task: 'UPSCALE'` */
  upscaleImageSizes?: ImageSize[];
  /** Accepts `'<width>x<height>'` pixel sizes */
  customImageSize?: boolean;
  /** `thinkingLevel` values accepted; absent: not documented for the model, so not accepted */
  thinkingLevels?: ImageThinkingLevel[];
  /** Google Search grounding types accepted; absent: no grounding */
  searchTypes?: SearchType[];
  /** Accepts `mask` (hard mask editing) */
  maskEditing?: boolean;
  /** Supported generation modes */
  supportedModes?: GeminiMode[];
  /** Feature flags */
  features?: Record<string, boolean>;
  /** Response format type */
  responseFormat?: string;
  /** Video-specific constraints */
  video?: VideoModelConstraints;
}

/**
 * Video model constraints.
 */
export interface VideoModelConstraints {
  /** Supported video formats */
  supportedFormats: string[];
  /** Maximum file size in bytes */
  maxFileSize: number;
  /** Size threshold requiring Files API */
  requiresFilesAPI: number;
  /** Supports video clipping */
  supportsClipping: boolean;
  /** Supports FPS control */
  supportsFps: boolean;
  /** Default FPS */
  defaultFps: number;
  /** Tokens per second of video */
  tokenPerSecond: {
    default: number;
    low: number;
  };
}

/**
 * Model constraints mapping.
 */
export interface ModelConstraints {
  [model: string]: ModelConstraint;
}

// ==================== VALIDATION TYPES ====================

/**
 * Validation result.
 */
export interface ValidationResult {
  /** Whether validation passed */
  valid: boolean;
  /** Array of error messages */
  errors: string[];
}

/**
 * Video path validation result.
 */
export interface VideoValidationResult {
  /** Whether validation passed */
  valid: boolean;
  /** Detected MIME type */
  mimeType: string;
  /** File size in bytes */
  size: number;
}

/**
 * Parsed time offsets from validation.
 */
export interface ParsedTimeOffsets {
  /** Start offset in seconds */
  startSeconds?: number;
  /** End offset in seconds */
  endSeconds?: number;
}

/**
 * Parameters for model validation.
 */
export interface ModelValidationParams {
  /** Generation prompt (required unless `task` is `UPSCALE`) */
  prompt?: string;
  /** Aspect ratio */
  aspectRatio?: string;
  /** Output image size (`'512'`, `'1K'`, `'2K'`, `'4K'`) */
  imageSize?: string;
  /** Number of images — Gemini generates one per request; any other value is rejected */
  numberOfImages?: number;
  /** Input images (Gemini) */
  inputImages?: InlineData[];
  background?: string;
  task?: string;
  thinkingLevel?: string;
  googleSearch?: string[];
  mask?: InlineData;
  /** Set by `GeminiImageChat`: the request is a turn of a chat */
  chat?: boolean;
  /** Set by `GeminiImageChat`: an earlier model turn of this chat holds an image */
  hasPreviousTurn?: boolean;
  /** Interactions only: the interaction this request continues */
  previousInteractionId?: string;
  /** Interactions only: `response_format.mime_type` */
  outputMimeType?: string;
}

/**
 * Parameters for video time validation.
 */
export interface VideoTimeParams {
  /** Start offset string */
  startOffset?: string;
  /** End offset string */
  endOffset?: string;
}

// ==================== ERROR TYPES ====================

/**
 * Extended error with classification info.
 */
export interface ClassifiedError extends Error {
  /** HTTP status code */
  status?: number;
  /** Response object */
  response?: {
    status?: number;
    data?: unknown;
  };
  /** File state (for file processing errors) */
  fileState?: string;
  /** Whether error is a timeout */
  isTimeout?: boolean;
  /** Interaction id, when an Omni interaction failed after it was created */
  interactionId?: string;
}

// ==================== OMNI VIDEO GENERATION TYPES (3.0) ====================

/** Gemini Omni video model identifiers this package catalogs (current models only — spec D2). */
export type OmniModel = 'gemini-omni-1.2-flash';

/**
 * Any Omni model id. Known ids autocomplete; any other string is accepted and
 * sent with shape checks only (spec D3).
 */
export type OmniModelId = OmniModel | (string & {});

/** Omni models mapping. */
export interface OmniModels {
  OMNI_1_2_FLASH: OmniModel;
}

/** Omni output aspect ratios (`response_format.aspect_ratio`). Default 16:9. */
export type OmniAspectRatio = '16:9' | '9:16';

/** Omni output resolutions (`response_format.resolution`). Default 720p; 1080p and 4k are upscaled. */
export type OmniResolution = '360p' | '720p' | '1080p' | '4k';

/**
 * `generation_config.video_config.task`. Google's advice: leave it unset and say
 * in the prompt what you want; set it only when the prompt does not select the mode.
 * Not with `previousInteractionId`: the API rejects that pair (pass `video` instead).
 */
export type OmniTask = 'text_to_video' | 'image_to_video' | 'reference_to_video' | 'edit' | 'extend';

/**
 * How the video comes back. `inline`: base64 in the response (Google's default).
 * `uri`: a Files API URI, downloaded by `saveVideo` — Google recommends it for
 * videos over 4 MB.
 */
export type OmniDelivery = 'inline' | 'uri';

/** An image input: base64 bytes, or a Files API URI. */
export type OmniImageInput = { data: string; mimeType: string } | { uri: string; mimeType?: string };

/** A video input (to edit or extend): a Files API URI, or base64 bytes. */
export type OmniVideoInput = { uri: string; mimeType?: string } | { data: string; mimeType: string };

/**
 * One Omni generation. There are no separate modes: Omni reads the mode from
 * the prompt and the inputs (spec D19). Text only = text-to-video; one image =
 * image-to-video; two images described as first and last frame = interpolation;
 * up to six images described as references = subject reference;
 * `previousInteractionId` or `video` + an edit or "extend" prompt = editing or
 * extension.
 */
export interface OmniGenerateParams {
  /** What to generate, or how to change or continue the previous video */
  prompt: string;
  /** Model (default `gemini-omni-1.2-flash`); unknown ids pass through with a warning */
  model?: OmniModelId;
  /** Images, in the order the prompt refers to them (up to 6) */
  images?: OmniImageInput[];
  /** A video to edit or extend (up to 15 s). One video per request. */
  video?: OmniVideoInput;
  /**
   * Reference videos for a new video (up to 3, each up to 3 s; only 1 when
   * `durationSeconds` is over 10). Best for visual likeness; their audio is
   * ignored. Not with `video` or `previousInteractionId`: Google supports
   * reference videos for new generation only. Say in the prompt how to use each.
   */
  referenceVideos?: OmniVideoInput[];
  /** Continue an earlier interaction: edit or extend the video it produced */
  previousInteractionId?: string;
  aspectRatio?: OmniAspectRatio | (string & {});
  resolution?: OmniResolution | (string & {});
  /**
   * Whole seconds, 3-15 (default 10). Interpolation and per-turn extension
   * accept 3-10; the API rejects more, and this package does not guess which
   * of those modes a prompt selects.
   */
  durationSeconds?: number | string;
  /** Mode fallback; see `OmniTask` */
  task?: OmniTask | (string & {});
  /** Default `inline` */
  delivery?: OmniDelivery;
  /**
   * `false` asks Google not to store the interaction: faster, but its video can
   * then not be edited or extended with `previousInteractionId`. Default: not sent (Google stores).
   */
  store?: boolean;
  /** Request timeout in ms (default `OMNI_TIMEOUTS.REQUEST`) */
  timeoutMs?: number;
}

/** The video an interaction produced. Exactly one of `data` and `uri` is set. */
export interface OmniVideo {
  mimeType: string;
  /** Base64 bytes (`delivery: 'inline'`) */
  data?: string;
  /** Files API URI (`delivery: 'uri'`) */
  uri?: string;
}

/** What `generate` returns. */
export interface OmniResult {
  /** Pass as `previousInteractionId` to edit or extend this video */
  interactionId: string;
  model: string;
  status: string;
  video: OmniVideo;
  /** Text the model returned alongside the video, if any */
  text?: string;
}

/** What `saveVideo` returns. */
export interface OmniSaveResult {
  path: string;
  bytes: number;
  interactionId: string;
}

/** Omni model constraint (vendor docs, 2026-11-08). */
export interface OmniModelConstraint {
  aspectRatios: OmniAspectRatio[];
  resolutions: OmniResolution[];
  /** Whole seconds accepted for `durationSeconds` */
  durationSeconds: { min: number; max: number; default: number };
  /** Longest duration with first and last frames, or per extension turn (seconds) */
  interpolationAndExtensionMaxSeconds: number;
  /** Longest a video can get by repeated extension (seconds) */
  extendedTotalMaxSeconds: number;
  /** Longest input video for editing (seconds) */
  editInputMaxSeconds: number;
  maxImages: number;
  /** Most reference videos for a duration up to `interpolationAndExtensionMaxSeconds` */
  maxReferenceVideos: number;
  /** Most reference videos for a longer duration */
  maxReferenceVideosLong: number;
  tasks: OmniTask[];
  features: {
    textToVideo: boolean;
    imageToVideo: boolean;
    interpolation: boolean;
    subjectReference: boolean;
    editing: boolean;
    extension: boolean;
    nativeAudio: boolean;
  };
}

/** Omni model constraints mapping. */
export interface OmniModelConstraints {
  [model: string]: OmniModelConstraint;
}

/** Omni model info (`getModelInfo`). */
export interface OmniModelInfo extends OmniModelConstraint {
  model: string;
}

/** Omni timeouts. */
export interface OmniTimeouts {
  /** One `interactions.create` call, in ms (generation is synchronous) */
  REQUEST: number;
  /** Interval between Files API state checks for a `uri` delivery, in ms */
  FILE_POLL_INTERVAL: number;
  /** Maximum Files API state checks */
  FILE_POLL_MAX_ATTEMPTS: number;
}

// ==================== UTILITY TYPES ====================

/**
 * Spinner object for long-running operations.
 */
export interface SpinnerObject {
  /** Start the spinner animation */
  start(): void;
  /** Stop the spinner and optionally show final message */
  stop(finalMessage?: string | null): void;
  /** Update the spinner message */
  update(newMessage: string): void;
}

// ==================== TIMEOUT CONFIGURATION TYPES ====================

/**
 * Video processing timeouts.
 */
export interface VideoTimeouts {
  /** Upload timeout in ms */
  UPLOAD: number;
  /** Processing timeout in ms */
  PROCESSING: number;
  /** Initial poll interval in ms */
  POLL_INTERVAL_START: number;
  /** Maximum poll interval in ms */
  POLL_INTERVAL_MAX: number;
  /** Maximum polling attempts */
  POLL_MAX_ATTEMPTS: number;
}

/**
 * Video size limits.
 */
export interface VideoSizeLimits {
  /** Maximum file size in bytes */
  MAX_FILE_SIZE: number;
  /** Recommended max for fast processing */
  RECOMMENDED_MAX: number;
  /** Maximum for inline data */
  INLINE_MAX: number;
}

// ==================== CLI TYPES ====================

/**
 * CLI options from Commander.
 */
export interface CliOptions {
  /** Use Gemini model */
  gemini?: boolean;
  /** Use Gemini 3 Pro model */
  gemini3Pro?: boolean;
  /** Video analysis mode */
  video?: boolean;
  /** Omni video generation mode */
  omni?: boolean;
  /** Generation prompts */
  prompt?: string[];
  /** Input image path */
  inputImage?: string;
  /** Aspect ratio */
  aspectRatio?: string;
  /** Input video path */
  inputVideo?: string;
  /** Video start offset */
  videoStart?: string;
  /** Video end offset */
  videoEnd?: string;
  /** Omni model */
  omniModel?: string;
  /** Omni aspect ratio */
  omniAspectRatio?: string;
  /** Omni resolution */
  omniResolution?: string;
  /** Omni duration in whole seconds */
  omniDuration?: string;
  /** Omni input images (frames or references), in order */
  omniImage?: string[];
  /** Omni input video (uploaded through the Files API) to edit or extend */
  omniVideo?: string;
  /** Omni reference videos (uploaded through the Files API) for a new video */
  omniRefVideo?: string[];
  /** Omni interaction to continue (edit or extend its video) */
  omniPrevious?: string;
  /** Omni task fallback */
  omniTask?: string;
  /** Omni delivery: inline or uri */
  omniDelivery?: string;
  /** Output directory */
  outputDir?: string;
  /** API key */
  apiKey?: string;
  /** Log level */
  logLevel?: string;
  /** Show examples */
  examples?: boolean;
  /** Show help */
  help?: boolean;
}
