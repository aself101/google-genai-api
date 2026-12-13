/**
 * Google GenAI API Wrapper
 *
 * Provides a unified interface for Google GenAI models:
 * - Gemini image models: text-to-image, image-to-image, semantic masking,
 *   and on Nano Banana 3 transparency, upscaling, layered SVG and mask editing
 * - Multi-turn image editing (`startChat`)
 *
 * All generated images include SynthID watermarking.
 */

import { GoogleGenAI } from '@google/genai';
import type { Chat, Content, GenerateContentConfig, ImageConfig, Interactions, Part, ThinkingConfig, Tool } from '@google/genai';
import winston from 'winston';
import { API_VERSION, IMAGE_INTERACTION_TIMEOUT_MS, redactApiKey, DEFAULT_IMAGE_MODEL, MODEL_CONSTRAINTS, detectGeminiMode, getModelViolations, isKnownImageModel } from './config.js';
import { ValidationError, toPublicError, errorMessage } from './errors.js';
import { noOutputReason } from './no-output.js';
import type {
  ExtractGeminiPartsOptions,
  GeminiChatOptions,
  GeminiChatSendParams,
  GeminiMode,
  GoogleGenAIClientOptions,
  GeminiPart,
  GeminiResponse,
  GeminiGenerateParams,
  ImageInteractionParams,
  ImageInteractionResult,
  InlineData,
} from './types/index.js';

type InteractionCreateParams = Interactions.InteractionCreateParams.CreateModelInteractionParamsNonStreaming;
type Interaction = Interactions.Interaction;

/**
 * The Interactions request for these params (spec 4.0 D41). Same parameters as
 * `generateContent`, under the Interactions API's names: lowercase enum values,
 * `response_format` for the output, `generation_config` for task and thinking,
 * `annotations` for the mask roles, `search_types` for grounding. Media come
 * before the text, as in Google's examples.
 */
function buildInteractionRequest(model: string, params: ImageInteractionParams): InteractionCreateParams {
  const images = params.inputImages ?? [];
  const media: Interactions.Content[] = images.map((image, i) => ({
    type: 'image',
    data: image.data,
    mime_type: image.mimeType,
    ...(params.mask && i === 0 && { annotations: [{ type: 'image_metadata', reference_type: 'base_image' }] }),
  }) as Interactions.ImageContent);
  if (params.mask) {
    media.push({ type: 'image', data: params.mask.data, mime_type: params.mask.mimeType, annotations: [{ type: 'image_metadata', reference_type: 'mask' }] } as Interactions.ImageContent);
  }
  const text = params.prompt !== undefined ? [{ type: 'text', text: params.prompt } as Interactions.TextContent] : [];
  const request: InteractionCreateParams = {
    model,
    // A bare prompt goes as a string, as in Google's text-to-image example.
    input: media.length === 0 && params.prompt !== undefined ? params.prompt : [...media, ...text],
  };
  const format: Record<string, unknown> = { type: 'image' };
  if (params.aspectRatio !== undefined) format.aspect_ratio = params.aspectRatio;
  if (params.imageSize !== undefined) format.image_size = params.imageSize;
  if (params.background !== undefined) format.background = params.background.toLowerCase();
  if (params.outputMimeType !== undefined) format.mime_type = params.outputMimeType;
  if (Object.keys(format).length > 1) request.response_format = format as InteractionCreateParams['response_format'];
  const generation: Record<string, unknown> = {};
  if (params.thinkingLevel !== undefined) generation.thinking_level = params.thinkingLevel.toLowerCase();
  if (params.task !== undefined) generation.image_config = { task: params.task.toLowerCase() };
  if (Object.keys(generation).length > 0) request.generation_config = generation as InteractionCreateParams['generation_config'];
  if (params.googleSearch !== undefined) {
    request.tools = [{ type: 'google_search', search_types: params.googleSearch.map((t) => `${t}_search`) }] as InteractionCreateParams['tools'];
  }
  if (params.previousInteractionId !== undefined) request.previous_interaction_id = params.previousInteractionId;
  if (params.store !== undefined) request.store = params.store;
  return request;
}

/** Final images and text from the interaction's `model_output` steps, in order. */
function readInteractionOutput(interaction: Interaction): Pick<ImageInteractionResult, 'images' | 'text' | 'sources' | 'searchQueries' | 'searchSuggestions'> {
  const images: ImageInteractionResult['images'] = [];
  const texts: string[] = [];
  const sources: NonNullable<ImageInteractionResult['sources']> = [];
  const seen = new Set<string>();
  const searchQueries: string[] = [];
  const searchSuggestions: string[] = [];
  for (const step of interaction.steps ?? []) {
    // Grounding steps (live R8): the queries, and the Search Suggestions HTML.
    const raw = step as { type: string; arguments?: { queries?: unknown }; result?: Array<{ search_suggestions?: unknown }> };
    if (raw.type === 'google_search_call' && Array.isArray(raw.arguments?.queries)) {
      for (const q of raw.arguments.queries) if (typeof q === 'string') searchQueries.push(q);
    }
    if (raw.type === 'google_search_result' && Array.isArray(raw.result)) {
      for (const r of raw.result) if (typeof r?.search_suggestions === 'string') searchSuggestions.push(r.search_suggestions);
    }
    if (step.type !== 'model_output') continue;
    for (const block of step.content ?? []) {
      // Grounding citations ride on the output blocks as `url_citation` annotations.
      for (const a of ((block as { annotations?: unknown[] }).annotations ?? []) as Array<{ type?: string; url?: string; title?: string; image_url?: string }>) {
        if (a?.type !== 'url_citation' || typeof a.url !== 'string' || seen.has(`${a.url}|${a.image_url ?? ''}`)) continue;
        seen.add(`${a.url}|${a.image_url ?? ''}`);
        sources.push({ url: a.url, ...(a.title && { title: a.title }), ...(a.image_url && { imageUrl: a.image_url }) });
      }
      if (block.type === 'image' && typeof block.data === 'string' && block.data !== '') {
        images.push({ mimeType: block.mime_type ?? 'image/png', data: block.data });
      } else if (block.type === 'text' && typeof block.text === 'string' && block.text.trim() !== '') {
        texts.push(block.text.trim());
      }
    }
  }
  // A response built without steps (REST examples) carries the SDK's convenience field.
  if (images.length === 0 && interaction.output_image?.data) {
    images.push({ mimeType: interaction.output_image.mime_type ?? 'image/png', data: interaction.output_image.data });
  }
  return {
    images,
    ...(texts.length > 0 && { text: texts.join('\n') }),
    ...(sources.length > 0 && { sources }),
    ...(searchQueries.length > 0 && { searchQueries }),
    ...(searchSuggestions.length > 0 && { searchSuggestions }),
  };
}

/**
 * What one request sends: the user turn (a bare string for text-to-image, as
 * 1.x-3.x sent it, or parts) and the generation config.
 */
interface BuiltRequest {
  message: string | Part[];
  config: GenerateContentConfig;
}

/**
 * The user turn. Text first, then the input images in order. With a mask, the
 * first input image is tagged BASE_IMAGE and the mask follows the images,
 * tagged MASK (spec 4.0 D34). Upscaling sends images only.
 */
function buildMessage(params: GeminiGenerateParams): string | Part[] {
  const inputImages = params.inputImages ?? [];
  if (inputImages.length === 0 && !params.mask && params.prompt !== undefined) return params.prompt;
  const parts: Part[] = [];
  if (params.prompt !== undefined) parts.push({ text: params.prompt });
  inputImages.forEach((image: InlineData, i) => {
    parts.push(params.mask && i === 0
      ? { inlineData: image, imageMetadata: { referenceType: 'BASE_IMAGE' as NonNullable<Part['imageMetadata']>['referenceType'] } }
      : { inlineData: image });
  });
  if (params.mask) {
    parts.push({ inlineData: params.mask, imageMetadata: { referenceType: 'MASK' as NonNullable<Part['imageMetadata']>['referenceType'] } });
  }
  return parts;
}

/**
 * The generation config. Each setting is sent only if the caller set it:
 * omitted values are the model's defaults. Image settings go in `imageConfig`,
 * the one place the SDK's serializer reads them (1.x sent a top-level
 * `aspectRatio`, which was silently dropped; spec §1.4).
 */
function buildConfig(params: GeminiGenerateParams): GenerateContentConfig {
  const task = params.task?.toUpperCase();
  const imageConfig: ImageConfig = {};
  if (params.aspectRatio !== undefined) imageConfig.aspectRatio = params.aspectRatio;
  if (params.imageSize !== undefined) imageConfig.imageSize = params.imageSize;
  if (params.background !== undefined) imageConfig.background = params.background.toUpperCase() as ImageConfig['background'];
  if (task !== undefined) imageConfig.task = task as ImageConfig['task'];
  // Google's upscaling example asks for IMAGE only; everything else keeps the
  // TEXT+IMAGE every earlier release sent.
  const config: GenerateContentConfig = { responseModalities: task === 'UPSCALE' ? ['IMAGE'] : ['TEXT', 'IMAGE'] };
  if (Object.keys(imageConfig).length > 0) config.imageConfig = imageConfig;
  if (params.thinkingLevel !== undefined) {
    config.thinkingConfig = { thinkingLevel: params.thinkingLevel.toUpperCase() as ThinkingConfig['thinkingLevel'] };
  }
  if (params.googleSearch !== undefined) {
    // 'web' → searchTypes.webSearch, 'image' → searchTypes.imageSearch. A type
    // Google adds later maps the same way (spec D3).
    const searchTypes: Record<string, object> = {};
    for (const type of params.googleSearch) searchTypes[`${type}Search`] = {};
    config.tools = [{ googleSearch: { searchTypes } } as Tool];
  }
  return config;
}

function buildRequest(params: GeminiGenerateParams): BuiltRequest {
  return { message: buildMessage(params), config: buildConfig(params) };
}

/** Count of final (non-thought) images in a response. */
function finalImageCount(response: GeminiResponse): number {
  return (response.candidates?.[0]?.content?.parts ?? []).filter((p) => p.inlineData && !p.thought).length;
}

/**
 * Google GenAI API wrapper class.
 * Image generation and editing with Gemini image models.
 */
export class GoogleGenAIAPI {
  private client: GoogleGenAI;
  private apiKey: string;
  private logger: winston.Logger;
  private capabilityValidation: 'error' | 'warn';
  /** Unknown model ids already warned about by this instance (spec D3: once per id). */
  private warnedUnknownModels = new Set<string>();

  /**
   * Create a new Google GenAI API client.
   *
   * @param apiKey - Google GenAI API key
   * @param logLevel - Logging level (debug, info, warn, error)
   * @param options - `capabilityValidation: 'warn'` to log, not throw, when a
   *   known model's constraint table rejects a parameter
   * @throws Error if API key is not provided
   *
   * @example
   * const api = new GoogleGenAIAPI('AIzaSy...');
   * const api = new GoogleGenAIAPI('AIzaSy...', 'debug');
   * const api = new GoogleGenAIAPI('AIzaSy...', 'info', { capabilityValidation: 'warn' });
   */
  constructor(apiKey: string, logLevel = 'info', options: GoogleGenAIClientOptions = {}) {
    if (!apiKey) {
      throw new Error('API key is required');
    }

    // Pinned to the Gemini Developer API: without `vertexai: false` the SDK
    // switches to Vertex/Enterprise when GOOGLE_GENAI_USE_VERTEXAI or
    // GOOGLE_GENAI_USE_ENTERPRISE is set in the environment (spec D5). Pinned
    // to v1beta: SDK 3.x defaults to v1, which has no imageConfig.task and no
    // Omni (spec 4.0 D32). In code, so GOOGLE_GENAI_API_VERSION cannot move it.
    this.client = new GoogleGenAI({ apiKey, vertexai: false, apiVersion: API_VERSION });
    this.apiKey = apiKey;
    this.capabilityValidation = options.capabilityValidation ?? 'error';

    // Configure logger
    this.logger = winston.createLogger({
      level: logLevel,
      format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.printf(({ timestamp, level, message }) => {
          return `${timestamp} - ${level.toUpperCase()} - ${message}`;
        })
      ),
      transports: [new winston.transports.Console()],
    });

    // Only log API key in debug mode to minimize exposure
    if (logLevel === 'debug') {
      this.logger.debug(`Google GenAI API initialized (API key: ${redactApiKey(apiKey)})`);
    } else {
      this.logger.info('Google GenAI API initialized');
    }
  }

  /**
   * Verify API key is set.
   * @private
   * @throws Error if API key is missing
   */
  private _verifyApiKey(): void {
    if (!this.apiKey) {
      throw new Error('API key not set. Initialize GoogleGenAIAPI with your API key.');
    }
  }

  /**
   * Generate image with Gemini models.
   * Supports text-to-image and image-to-image, including editing a region
   * the prompt describes ("semantic masking", no mask image); on Nano
   * Banana 3 also transparent output, upscaling, layered SVG, mask editing,
   * layer decomposition and segmentation (the last two are prompts; see README).
   *
   * Mode is automatically detected:
   * - No input images: Text-to-image
   * - One or more input images: Image-to-image or semantic masking
   *
   * Parameters are checked before any network call: shape rules always, and a
   * known model's constraint table (throws, or warns under
   * `capabilityValidation: 'warn'`). An id this package does not catalog is
   * sent with a one-time warning (spec D3).
   *
   * @param params - Generation parameters
   * @returns The response. A request can return several images (layers,
   *   cutouts, one per upscaled input, an SVG plus its PNG preview); read them
   *   all with {@link extractGeminiParts}.
   * @throws ValidationError if parameters are rejected (before any API call)
   * @throws Error if generation fails
   *
   * @example
   * // Text-to-image
   * const response = await api.generateWithGemini({
   *   prompt: 'A serene mountain landscape',
   *   aspectRatio: '16:9'
   * });
   *
   * // Transparent sticker (Nano Banana 3)
   * const sticker = await api.generateWithGemini({
   *   prompt: 'A brass compass icon',
   *   model: 'gemini-nano-banana-3',
   *   background: 'TRANSPARENT'
   * });
   *
   * // Upscale to 4K (Nano Banana 3; images only, no prompt)
   * const big = await api.generateWithGemini({
   *   model: 'gemini-nano-banana-3',
   *   task: 'UPSCALE',
   *   imageSize: '4K',
   *   inputImages: [await imageToInlineData('./small.jpg')]
   * });
   */
  async generateWithGemini(params: GeminiGenerateParams): Promise<GeminiResponse> {
    this._verifyApiKey();

    const { inputImages = [], aspectRatio, imageSize, model = DEFAULT_IMAGE_MODEL, mode } = params;

    // Validate before the try below, so a ValidationError reaches the caller
    // intact rather than through production error handling (spec D5).
    this._checkParams(model, { ...params, inputImages });

    // Detect or use provided mode. The image count was already validated above,
    // whether or not the caller supplied `mode` (1.x skipped the check then).
    const detectedMode: GeminiMode = mode || detectGeminiMode(inputImages);

    this.logger.info(
      `Generating with ${model} (mode: ${detectedMode}, aspectRatio: ${aspectRatio ?? 'model default'}, imageSize: ${imageSize ?? 'model default'}` +
        `${params.task ? `, task: ${params.task}` : ''}${params.background ? `, background: ${params.background}` : ''})`
    );
    this.logger.debug(`Prompt: "${params.prompt ?? '(none)'}"`);
    this.logger.debug(`Input images: ${inputImages.length}${params.mask ? ' + mask' : ''}`);

    try {
      const { message, config } = buildRequest(params);
      const response = (await this.client.models.generateContent({ model, contents: message, config })) as GeminiResponse;
      this._logOutcome(model, response);
      return response;
    } catch (error) {
      this.logger.error(`Gemini generation failed: ${errorMessage(error)}`);
      throw toPublicError(error, { surface: 'image' });
    }
  }

  /**
   * Generate or edit an image through the Interactions API. Takes the same
   * parameters as {@link generateWithGemini}, and returns an `interactionId`:
   * pass it back as `previousInteractionId` to keep editing that image in a
   * later call, in this process or another. Google stores the conversation
   * (unless `store: false`), so nothing is resent (spec 4.0 D41).
   *
   * Never retried automatically: every attempt is a billed generation (the
   * SDK's Interactions client otherwise retries a 503). Bounded by `timeoutMs`.
   *
   * @returns `{ interactionId, model, status, images, text?, sources?, searchQueries?, searchSuggestions?, raw }`
   * @throws ValidationError before any network call; Error (with
   *   `classification`, `surface: 'image'`, and `interactionId` when the
   *   interaction failed or produced no image) otherwise
   *
   * @example
   * const first = await api.generateWithInteractions({ model: 'gemini-nano-banana-3', prompt: 'A watercolor fox' });
   * const scarf = await api.generateWithInteractions({ model: 'gemini-nano-banana-3', prompt: 'Give it a red scarf', previousInteractionId: first.interactionId });
   */
  async generateWithInteractions(params: ImageInteractionParams): Promise<ImageInteractionResult> {
    this._verifyApiKey();
    const model = params.model ?? DEFAULT_IMAGE_MODEL;
    this._checkParams(model, { ...params, inputImages: params.inputImages ?? [] });
    const request = buildInteractionRequest(model, params);
    this.logger.info(`Interaction with ${model}${params.previousInteractionId ? ` (continuing ${params.previousInteractionId})` : ''}${params.task ? `, task: ${params.task}` : ''}`);

    let interaction: Interaction;
    try {
      interaction = await this.client.interactions.create(request, {
        timeout_ms: params.timeoutMs ?? IMAGE_INTERACTION_TIMEOUT_MS,
        retries: { strategy: 'none' },
      });
    } catch (error) {
      // The SDK's own error, stack included, at debug: in production the
      // caller gets a redacted copy (D13), and a billed failure should still
      // be traceable from the logs.
      this.logger.debug(`Image interaction error (original): ${error instanceof Error && error.stack ? error.stack : errorMessage(error)}`);
      const publicError = toPublicError(error, { surface: 'image' });
      this.logger.error(`Image interaction failed: ${publicError.message}`);
      throw publicError;
    }
    const { images, text, sources, searchQueries, searchSuggestions } = readInteractionOutput(interaction);
    if (interaction.status !== 'completed' || images.length === 0) {
      const detail = interaction.errors?.map((e) => e.message).filter(Boolean).join('; ');
      const error: Error & { interactionId?: string; operationError?: { message?: string } } = new Error(
        interaction.status !== 'completed'
          ? `Image interaction ${interaction.id} ended with status '${interaction.status}'${detail ? `: ${detail}` : ''}`
          : `Image interaction ${interaction.id} completed without an image${text ? `. Model said: ${text}` : ''}`
      );
      error.interactionId = interaction.id;
      // Read as the operation's message, so a refusal naming safety is SAFETY_BLOCKED (as for Omni).
      if (detail || text) error.operationError = { message: error.message };
      throw toPublicError(error, { surface: 'image' });
    }
    this.logger.info(`Image interaction ${interaction.id} completed (images: ${images.length})`);
    return { interactionId: interaction.id, model: interaction.model ?? model, status: interaction.status, images, ...(text && { text }), ...(sources && { sources }), ...(searchQueries && { searchQueries }), ...(searchSuggestions && { searchSuggestions }), raw: interaction };
  }

  /**
   * Start a multi-turn image conversation: each {@link GeminiImageChat.send}
   * sees the earlier turns, so "now make it blue" edits the last image without
   * sending it again. Runs on `generateContent` with the history kept in this
   * process, including the thought signatures the model needs back (spec 4.0
   * D36); nothing is stored by Google.
   *
   * @param options - `model` for every turn (default `DEFAULT_IMAGE_MODEL`)
   * @example
   * const chat = api.startChat({ model: 'gemini-nano-banana-3' });
   * await chat.send({ prompt: 'A watercolor fox', aspectRatio: '1:1' });
   * const edited = await chat.send({ prompt: 'Give the fox a red scarf' });
   */
  startChat(options: GeminiChatOptions = {}): GeminiImageChat {
    this._verifyApiKey();
    const model = options.model ?? DEFAULT_IMAGE_MODEL;
    // Config is passed per message (the SDK uses a message's config in place
    // of the chat's, not merged with it), so the chat itself carries none.
    const chat = this.client.chats.create({ model });
    return new GeminiImageChat(
      model,
      // An earlier model turn WITH an image: what a mask or an upscale can apply to.
      (params) => this._sendChatTurn(chat, model, params, chat.getHistory().some((c) => c.role === 'model' && (c.parts ?? []).some((p) => p.inlineData && !p.thought))),
      () => chat.getHistory()
    );
  }

  /**
   * One chat turn, for {@link GeminiImageChat}. Same validation and errors as
   * {@link generateWithGemini}, with the chat-only rules (`chat: true`).
   */
  private async _sendChatTurn(chat: Chat, model: string, params: GeminiChatSendParams, hasPreviousTurn: boolean): Promise<GeminiResponse> {
    const inputImages = params.inputImages ?? [];
    this._checkParams(model, { ...params, inputImages, chat: true, hasPreviousTurn });
    this.logger.info(`Chat turn with ${model} (input images: ${inputImages.length}${params.task ? `, task: ${params.task}` : ''})`);
    try {
      const { message, config } = buildRequest(params);
      const response = (await chat.sendMessage({ message, config })) as GeminiResponse;
      this._logOutcome(model, response);
      return response;
    } catch (error) {
      this.logger.error(`Gemini chat turn failed: ${errorMessage(error)}`);
      throw toPublicError(error, { surface: 'image' });
    }
  }

  private _logOutcome(model: string, response: GeminiResponse): void {
    const images = finalImageCount(response);
    const parts = response.candidates?.[0]?.content?.parts?.length ?? 0;
    if (images === 0) {
      // Not an error: the caller gets the response and can inspect it (1.x
      // returned it too). A safety or recitation stop lands here.
      this.logger.warn(`${model} returned no image (${noOutputReason(response)})`);
    } else {
      this.logger.info(`Gemini generation successful (parts: ${parts}, images: ${images})`);
    }
  }

  /**
   * Apply spec D3/D5: warn once per unknown model id; throw on shape
   * violations; throw or warn on capability violations per
   * `capabilityValidation`.
   * @private
   */
  private _checkParams(model: string, params: GeminiGenerateParams & { chat?: boolean; hasPreviousTurn?: boolean; previousInteractionId?: string; outputMimeType?: string }): void {
    // "Known" here means a cataloged IMAGE model (isKnownImageModel), not any key
    // of MODEL_CONSTRAINTS, which also holds the video-understanding model
    // (consumer-validate run #8: gemini-3.8-flash passed silently as an image model).
    if (!isKnownImageModel(model) && !this.warnedUnknownModels.has(model)) {
      this.warnedUnknownModels.add(model);
      this.logger.warn(
        Object.prototype.hasOwnProperty.call(MODEL_CONSTRAINTS, model)
          ? `Model '${model}' is cataloged for video understanding, not image generation; sending without capability validation`
          : `Model '${model}' is not in this package's catalog; sending without capability validation`
      );
    }
    const violations = getModelViolations(model, params);
    const shape = violations.filter((v) => v.kind === 'shape');
    if (shape.length > 0) throw new ValidationError(shape);
    if (violations.length === 0) return;
    if (this.capabilityValidation === 'error') throw new ValidationError(violations);
    for (const v of violations) this.logger.warn(`${v.message} (sending anyway: capabilityValidation is 'warn')`);
  }

  /**
   * Set logger level.
   *
   * @param level - Log level (debug, info, warn, error)
   *
   * @example
   * api.setLogLevel('debug');
   */
  setLogLevel(level: string): void {
    this.logger.level = level.toLowerCase();
  }
}

/**
 * A multi-turn image conversation, from {@link GoogleGenAIAPI.startChat}.
 * Turns run one at a time, in the order sent.
 */
export class GeminiImageChat {
  /** The model every turn uses. */
  readonly model: string;

  private readonly sendTurn: (params: GeminiChatSendParams) => Promise<GeminiResponse>;
  private readonly readHistory: () => Content[];

  /** Not for direct use: create a chat with {@link GoogleGenAIAPI.startChat}. */
  constructor(model: string, sendTurn: (params: GeminiChatSendParams) => Promise<GeminiResponse>, readHistory: () => Content[]) {
    this.model = model;
    this.sendTurn = sendTurn;
    this.readHistory = readHistory;
  }

  /**
   * Send the next turn. Takes the parameters of `generateWithGemini` except
   * `model` and `mode`; earlier turns, their images included, are context.
   * `task: 'SVG_LAYERING'` is refused (Google: single turn only). To upscale,
   * pass the images in `inputImages`.
   * @returns The turn's response, as `generateWithGemini` returns it
   * @throws ValidationError before any network call; Error if the turn fails
   *   (a failed turn is not added to the history)
   */
  send(params: GeminiChatSendParams): Promise<GeminiResponse> {
    return this.sendTurn(params);
  }

  /** The conversation so far: user turns and model turns, as Google receives them. */
  getHistory(): Content[] {
    return this.readHistory();
  }
}

/**
 * Extract parts from Gemini response (`candidates[0].content.parts`).
 *
 * Skips interim "thinking" parts (`thought: true`) unless `includeThoughts` is
 * set — gemini-3-pro-image can return draft images there, which 1.x would have
 * handed back as extra output images.
 *
 * @param response - Gemini API response
 * @param options - `{ includeThoughts: true }` to keep thought parts
 * @returns Array of parts with type (text or image)
 *
 * @example
 * const parts = extractGeminiParts(response);
 * // [
 * //   { type: 'text', content: 'Description...' },
 * //   { type: 'image', mimeType: 'image/png', data: 'base64...' }
 * // ]
 */
export function extractGeminiParts(
  response: GeminiResponse,
  { includeThoughts = false }: ExtractGeminiPartsOptions = {}
): GeminiPart[] {
  const parts: GeminiPart[] = [];

  for (const part of response.candidates?.[0]?.content?.parts ?? []) {
    if (part.thought && !includeThoughts) continue;
    if (part.text) {
      parts.push({
        type: 'text',
        content: part.text,
      });
    } else if (part.inlineData?.data) {
      // An inlineData part with no bytes is skipped, not returned as an image
      // with `data: undefined` (callers' Buffer.from(data) would throw).
      parts.push({
        type: 'image',
        mimeType: part.inlineData.mimeType || 'image/png',
        data: part.inlineData.data,
      });
    }
  }

  return parts;
}

// Re-export GoogleGenAIVideoAPI for unified imports
// Allows: import { GoogleGenAIAPI, GoogleGenAIVideoAPI } from 'google-genai-api';
export { GoogleGenAIVideoAPI } from './video-api.js';

// Validation errors, from the root as well as ./config (spec D5)
export { ValidationError } from './errors.js';
export type { Violation, PublicErrorClass, PublicErrorFields, PublicErrorSurface } from './errors.js';

// Every parameter, response and constraint type. 1.x's README said these were
// importable from the root; they were not exported anywhere until 2.0.
export type * from './types/index.js';
