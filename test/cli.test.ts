/**
 * CLI subprocess tests (spec D8). The CLI had no tests in 1.x.
 *
 * Each test spawns the built CLI with the fetch-replay preload, a throwaway
 * HOME and working directory (so no real ~/.google-genai/.env or ./.env is
 * read), a fake API key, and an output directory it inspects afterwards.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(root, 'dist/cli.js');
const PRELOAD = path.join(root, 'test/helpers/fetch-replay.mjs');

// 1x1 transparent PNG
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const imageResponse = (parts: unknown[], finishReason = 'STOP') => ({
  json: { candidates: [{ content: { role: 'model', parts }, finishReason }] },
});

let dir: string;
let out: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'genai-cli-'));
  out = path.join(dir, 'out');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

interface Run {
  status: number | null;
  stdout: string;
  stderr: string;
  requests: Array<{ url: string; method: string; body: string | null }>;
}

function cli(args: string[], fixtures: unknown[] = []): Run {
  const fixtureFile = path.join(dir, 'fixtures.json');
  const log = path.join(dir, 'wire.log');
  writeFileSync(fixtureFile, JSON.stringify(fixtures));
  writeFileSync(log, '');
  const r = spawnSync(process.execPath, ['--import', PRELOAD, CLI, ...args, '--output-dir', out, '--log-level', 'error'], {
    cwd: dir,
    env: {
      PATH: process.env.PATH,
      HOME: dir,
      GOOGLE_GENAI_API_KEY: 'AIzaSyTest1234567890123456789012345678',
      WIRE_FIXTURE: fixtureFile,
      WIRE_LOG: log,
    },
    encoding: 'utf8',
    timeout: 30000,
  });
  const requests = readFileSync(log, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, requests };
}

function files(sub: string): string[] {
  const d = path.join(out, sub);
  return existsSync(d) ? readdirSync(d).sort() : [];
}

describe('CLI — help', () => {
  // `-h, --help` is a plain option, which replaces commander's own handling; 1.x
  // fell through to the "no mode selected" branch and exited 1.
  it.each([['--help'], ['-h']])('%s prints usage and exits 0', (flag) => {
    const r = cli([flag]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('Usage:');
    expect(r.requests).toHaveLength(0);
  });

  it('no mode selected is an error that says so (exit 1)', () => {
    const r = cli(['--prompt', 'x']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('Error: no mode selected');
  });

  it('a mode without --prompt is an error that says so (exit 1)', () => {
    const r = cli(['--gemini']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('Error: --prompt is required');
    expect(r.requests).toHaveLength(0);
  });
});

describe('CLI — validation exits (no network)', () => {
  it('rejects --image-size a model does not take, before any request', () => {
    const r = cli(['--model', 'gemini-3.1-flash-lite-image', '--prompt', 'x', '--image-size', '2K']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("Invalid imageSize '2K'");
    expect(r.requests).toHaveLength(0);
  });

  it('rejects a lowercase size as malformed', () => {
    const r = cli(['--gemini', '--prompt', 'x', '--image-size', '2k']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('uppercase K');
    expect(r.requests).toHaveLength(0);
  });

  it('rejects an unknown --capability-validation value', () => {
    const r = cli(['--gemini', '--prompt', 'x', '--capability-validation', 'maybe']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("--capability-validation must be 'error' or 'warn'");
  });

  it('rejects --gemini-3-pro combined with a different --model', () => {
    const r = cli(['--gemini-3-pro', '--model', 'gemini-3.1-flash-image', '--prompt', 'x']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('cannot be combined with --model');
  });

  it('rejects the removed --imagen flag', () => {
    const r = cli(['--imagen', '--prompt', 'x']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("unknown option '--imagen'");
  });

  it('Omni: rejects a resolution the model does not list, before any request', () => {
    const r = cli(['--omni', '--prompt', 'x', '--omni-resolution', '8k']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("Invalid resolution '8k'");
    expect(r.requests).toHaveLength(0);
  });

  it('Omni: rejects a duration outside 3-15 s, before any request', () => {
    const r = cli(['--omni', '--prompt', 'x', '--omni-duration', '20']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('Must be 3-15 seconds');
    expect(r.requests).toHaveLength(0);
  });

  it.each([
    [['--veo', '--prompt', 'x']],
    [['--veo', '--veo-duration', '8', '--prompt', 'x']],
    [['--veo-model=veo-3.1-generate-preview', '--prompt', 'x']],
  ])('a 2.x Veo command line %j exits 1 with the migration message, not "unknown option"', (args) => {
    const r = cli(args);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('removed in 3.0');
    expect(r.stderr).toContain('--omni');
    expect(r.stderr).not.toContain('unknown option');
    expect(r.requests).toHaveLength(0);
  });
});

describe('CLI — image generation', () => {
  it('--gemini: default model, no aspect ratio sent unless given, image and metadata written', () => {
    const r = cli(['--gemini', '--prompt', 'a red apple'], [imageResponse([{ inlineData: { mimeType: 'image/png', data: PNG } }])]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.requests).toHaveLength(1);
    expect(r.requests[0].url).toContain('/models/gemini-nano-banana-2.1:generateContent');
    const body = JSON.parse(r.requests[0].body!);
    expect(body.generationConfig).toEqual({ responseModalities: ['TEXT', 'IMAGE'] });

    const written = files('gemini-nano-banana-2.1');
    const png = written.filter((f) => f.endsWith('.png'));
    const json = written.filter((f) => f.endsWith('.json'));
    expect(png).toHaveLength(1);
    expect(json).toHaveLength(1);
    const metadata = JSON.parse(readFileSync(path.join(out, 'gemini-nano-banana-2.1', json[0]), 'utf8'));
    // 1.x regenerated filenames here, so they never matched the saved files
    expect(metadata.outputs).toEqual([{ type: 'image', filename: png[0] }]);
    expect(metadata.finishReason).toBe('STOP');
  });

  it('a JPEG from the model is saved as .jpg, and the metadata shares its stem', () => {
    const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]).toString('base64');
    const r = cli(['--gemini', '--prompt', 'a red apple'], [imageResponse([{ inlineData: { mimeType: 'image/jpeg', data: JPEG } }])]);
    expect(r.status, r.stderr).toBe(0);
    const written = files('gemini-nano-banana-2.1');
    const jpg = written.filter((f) => f.endsWith('.jpg'));
    expect(jpg).toHaveLength(1);
    expect(written.filter((f) => f.endsWith('.png'))).toEqual([]);
    expect(written).toContain(jpg[0].replace(/\.jpg$/, '.json'));
  });

  it('a batch that fails part-way says how many prompts completed', () => {
    const rejected = { status: 400, json: { error: { code: 400, message: 'bad prompt', status: 'INVALID_ARGUMENT' } } };
    const r = cli(
      ['--gemini', '--prompt', 'first', '--prompt', 'second', '--prompt', 'third'],
      [imageResponse([{ inlineData: { mimeType: 'image/png', data: PNG } }]), rejected]
    );
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('Completed 1 of 3 prompts before this failure');
    expect(r.stderr).toContain('Prompt 2 failed');
    expect(files('gemini-nano-banana-2.1').filter((f) => f.endsWith('.png'))).toHaveLength(1);
  });

  it('--model, --aspect-ratio, --image-size and repeated --input-image all reach the wire', () => {
    const a = path.join(dir, 'a.png');
    const b = path.join(dir, 'b.png');
    writeFileSync(a, Buffer.from(PNG, 'base64'));
    writeFileSync(b, Buffer.from(PNG, 'base64'));
    const r = cli(
      ['--model', 'gemini-3-pro-image', '--prompt', 'combine', '--aspect-ratio', '4:5', '--image-size', '2K', '-i', a, '-i', b],
      [imageResponse([{ inlineData: { mimeType: 'image/png', data: PNG } }])]
    );
    expect(r.status, r.stderr).toBe(0);
    expect(r.requests[0].url).toContain('/models/gemini-3-pro-image:generateContent');
    const body = JSON.parse(r.requests[0].body!);
    expect(body.generationConfig.imageConfig).toEqual({ aspectRatio: '4:5', imageSize: '2K' });
    expect(body.contents[0].parts).toHaveLength(3); // prompt + 2 images
  });

  it('thought images are not saved; two final images get _1/_2 names', () => {
    const r = cli(
      ['--gemini-3-pro', '--prompt', 'variations'],
      [
        imageResponse([
          { thought: true, inlineData: { mimeType: 'image/png', data: PNG } },
          { inlineData: { mimeType: 'image/png', data: PNG } },
          { inlineData: { mimeType: 'image/png', data: PNG } },
        ]),
      ]
    );
    expect(r.status, r.stderr).toBe(0);
    const png = files('gemini-3-pro-image').filter((f) => f.endsWith('.png'));
    expect(png).toHaveLength(2);
    expect(png.some((f) => f.endsWith('_1.png'))).toBe(true);
    expect(png.some((f) => f.endsWith('_2.png'))).toBe(true);
    // Where 1.x's metadata bug always showed: it listed unsuffixed names
    const [json] = files('gemini-3-pro-image').filter((f) => f.endsWith('.json'));
    const metadata = JSON.parse(readFileSync(path.join(out, 'gemini-3-pro-image', json), 'utf8'));
    expect(metadata.outputs.map((o: { filename: string }) => o.filename).sort()).toEqual(png);
  });

  it('no image returned → exit 1, naming the finishReason; metadata still written', () => {
    const r = cli(['--gemini', '--prompt', 'x'], [imageResponse([], 'IMAGE_SAFETY')]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('returned no image (finishReason: IMAGE_SAFETY)');
    expect(files('gemini-nano-banana-2.1').filter((f) => f.endsWith('.json'))).toHaveLength(1);
  });

  it("--capability-validation warn sends a value the table rejects", () => {
    const r = cli(
      ['--model', 'gemini-3-pro-image', '--prompt', 'x', '--aspect-ratio', '1:8', '--capability-validation', 'warn'],
      [imageResponse([{ inlineData: { mimeType: 'image/png', data: PNG } }])]
    );
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.requests[0].body!).generationConfig.imageConfig).toEqual({ aspectRatio: '1:8' });
  });

  it('an unknown --model id is sent (spec D3)', () => {
    const r = cli(['--model', 'gemini-9-imaginary', '--prompt', 'x'], [imageResponse([{ inlineData: { mimeType: 'image/png', data: PNG } }])]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.requests[0].url).toContain('/models/gemini-9-imaginary:generateContent');
  });

  it('a vendor 400 exits 1 with the vendor message', () => {
    const r = cli(
      ['--gemini', '--prompt', 'x'],
      [{ status: 400, json: { error: { code: 400, status: 'INVALID_ARGUMENT', message: 'Prompt was rejected upstream' } } }]
    );
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('Prompt was rejected upstream');
  });
});

describe('CLI — 4.0 image features', () => {
  const NB3 = 'gemini-nano-banana-3';
  const pngFile = () => {
    const f = path.join(dir, 'in.png');
    writeFileSync(f, Buffer.from(PNG, 'base64'));
    return f;
  };

  it('--task UPSCALE with no --prompt: one request, images only, IMAGE modality', () => {
    const input = pngFile();
    const r = cli(['--model', NB3, '--task', 'UPSCALE', '--image-size', '4K', '--input-image', input],
      [imageResponse([{ inlineData: { mimeType: 'image/png', data: PNG } }])]);
    expect(r.status, r.stderr).toBe(0);
    const body = JSON.parse(r.requests[0].body!);
    expect(body.contents[0].parts.map((p: object) => Object.keys(p))).toEqual([['inlineData']]);
    expect(body.generationConfig).toEqual({ responseModalities: ['IMAGE'], imageConfig: { imageSize: '4K', task: 'UPSCALE' } });
    expect(files(NB3).filter((f) => f.endsWith('.png'))).toHaveLength(1);
  });

  it('--task UPSCALE with --prompt on Nano Banana 3 exits 1 before any request (the client\'s capability rule)', () => {
    const r = cli(['--model', NB3, '--task', 'upscale', '--prompt', 'x', '--input-image', pngFile()]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('Omit prompt');
    expect(r.requests).toHaveLength(0);
  });

  it('--task UPSCALE with --prompt under --capability-validation warn is sent, as the library does (run #1, CGC-1)', () => {
    const r = cli(['--model', NB3, '--task', 'UPSCALE', '--prompt', 'x', '--input-image', pngFile(), '--capability-validation', 'warn'],
      [imageResponse([{ inlineData: { mimeType: 'image/png', data: PNG } }])]);
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.requests[0].body!).contents[0].parts[0]).toEqual({ text: 'x' });
  });

  it('a capability message names the model that has the feature', () => {
    const r = cli(['--gemini', '--prompt', 'x', '--background', 'TRANSPARENT']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('supported by: gemini-nano-banana-3');
    expect(r.requests).toHaveLength(0);
  });

  it('SVG_LAYERING: the SVG is saved as .svg beside its .png preview', () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64');
    const r = cli(['--model', NB3, '--task', 'SVG_LAYERING', '--prompt', 'poster'],
      [imageResponse([{ inlineData: { mimeType: 'image/svg+xml', data: svg } }, { inlineData: { mimeType: 'image/png', data: PNG } }])]);
    expect(r.status, r.stderr).toBe(0);
    const written = files(NB3);
    expect(written.filter((f) => f.endsWith('_1.svg'))).toHaveLength(1);
    expect(written.filter((f) => f.endsWith('_2.png'))).toHaveLength(1);
    const svgFile = written.find((f) => f.endsWith('.svg'))!;
    expect(readFileSync(path.join(out, NB3, svgFile), 'utf8')).toContain('<svg');
  });

  it('--background, --thinking-level, --search and --mask reach the wire', () => {
    const input = pngFile();
    const r = cli(['--model', NB3, '--prompt', 'x', '--background', 'TRANSPARENT', '--thinking-level', 'HIGH',
      '--search', 'web', '--search', 'image', '--input-image', input, '--mask', input],
      [imageResponse([{ inlineData: { mimeType: 'image/png', data: PNG } }])]);
    expect(r.status, r.stderr).toBe(0);
    const body = JSON.parse(r.requests[0].body!);
    expect(body.generationConfig.imageConfig).toEqual({ background: 'TRANSPARENT' });
    expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'HIGH' });
    expect(body.tools).toEqual([{ googleSearch: { searchTypes: { webSearch: {}, imageSearch: {} } } }]);
    expect(body.contents[0].parts.map((p: { imageMetadata?: { referenceType: string } }) => p.imageMetadata?.referenceType)).toEqual([undefined, 'BASE_IMAGE', 'MASK']);
  });

  it('grounding sources are printed and written to the metadata', () => {
    const grounded = { json: { candidates: [{
      content: { role: 'model', parts: [{ inlineData: { mimeType: 'image/png', data: PNG } }] }, finishReason: 'STOP',
      groundingMetadata: { imageSearchQueries: ['timareta butterfly'], groundingChunks: [{ image: { sourceUri: 'https://example.org/butterflies', imageUri: 'https://example.org/b.jpg' } }, { web: { uri: 'https://example.org/page', title: 'Page' } }] },
    }] } };
    const r = cli(['--gemini', '--search', 'image', '--prompt', 'butterfly'], [grounded]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('Source: https://example.org/butterflies');
    expect(r.stdout).toContain('Source: https://example.org/page');
    const json = files('gemini-nano-banana-2.1').find((f) => f.endsWith('.json'))!;
    const metadata = JSON.parse(readFileSync(path.join(out, 'gemini-nano-banana-2.1', json), 'utf8'));
    expect(metadata.grounding.imageSearchQueries).toEqual(['timareta butterfly']);
  });

  it('--chat: each prompt is a turn; turn 2 carries turn 1, and the input image goes with turn 1 only', () => {
    const input = pngFile();
    const r = cli(['--gemini', '--chat', '--prompt', 'a fox', '--prompt', 'add a scarf', '--input-image', input], [
      imageResponse([{ inlineData: { mimeType: 'image/png', data: PNG }, thoughtSignature: 'S1' }]),
      imageResponse([{ inlineData: { mimeType: 'image/png', data: PNG }, thoughtSignature: 'S2' }]),
    ]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.requests).toHaveLength(2);
    const [first, second] = r.requests.map((q) => JSON.parse(q.body!));
    expect(first.contents).toHaveLength(1);
    expect(first.contents[0].parts).toHaveLength(2); // text + image
    expect(second.contents.map((c: { role: string }) => c.role)).toEqual(['user', 'model', 'user']);
    expect(second.contents[1].parts[0].thoughtSignature).toBe('S1');
    expect(second.contents[2].parts).toEqual([{ text: 'add a scarf' }]);
  });

  it('--chat outside image mode exits 1', () => {
    const r = cli(['--omni', '--chat', '--prompt', 'x']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('--chat is for image mode');
  });
});

describe('CLI — image interactions (spec 4.0 D41)', () => {
  const done = (id: string) => ({ json: { id, status: 'completed', model: 'gemini-nano-banana-2.1', steps: [{ type: 'model_output', content: [{ type: 'image', mime_type: 'image/png', data: PNG }] }] } });

  it('--interactions: POST /v1beta/interactions, the id printed and written to the metadata', () => {
    const r = cli(['--gemini', '--interactions', '--prompt', 'a fox'], [done('v1_one')]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.requests[0].url).toContain('/v1beta/interactions');
    expect(r.stdout).toContain('--image-previous v1_one');
    const json = files('gemini-nano-banana-2.1').find((f) => f.endsWith('.json'))!;
    expect(JSON.parse(readFileSync(path.join(out, 'gemini-nano-banana-2.1', json), 'utf8')).interaction_id).toBe('v1_one');
  });

  it('--image-previous sends previous_interaction_id (and implies --interactions)', () => {
    const r = cli(['--gemini', '--image-previous', 'v1_prev', '--prompt', 'make it blue'], [done('v1_two')]);
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.requests[0].body!).previous_interaction_id).toBe('v1_prev');
  });

  it('--chat --interactions: each prompt continues the previous prompt\'s interaction', () => {
    const r = cli(['--gemini', '--interactions', '--chat', '--prompt', 'a fox', '--prompt', 'add a scarf'], [done('v1_a'), done('v1_b')]);
    expect(r.status, r.stderr).toBe(0);
    const [first, second] = r.requests.map((q) => JSON.parse(q.body!));
    expect(first.previous_interaction_id).toBeUndefined();
    expect(second.previous_interaction_id).toBe('v1_a');
    expect(second.input).toBe('add a scarf');
  });

  it('--chat --interactions --task SVG_LAYERING with two prompts exits 1 before turn 1 is billed (code-audit run #2)', () => {
    const r = cli(['--model', 'gemini-nano-banana-3', '--interactions', '--chat', '--task', 'SVG_LAYERING', '--prompt', 'a', '--prompt', 'b']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('single-turn only');
    expect(r.requests).toHaveLength(0);
  });

  it('SVG_LAYERING with --chat (one prompt) or --image-previous exits 1 before any request, on every path (consumer-validate run #3)', () => {
    for (const extra of [['--chat'], ['--interactions', '--chat'], ['--image-previous', 'v1_prev']]) {
      const r = cli(['--model', 'gemini-nano-banana-3', '--task', 'SVG_LAYERING', '--prompt', 'a', ...extra]);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('single-turn only');
      expect(r.requests).toHaveLength(0);
    }
  });

  it('a missing --mask file names --mask, and a CLI error prints no stack trace (consumer-validate run #3)', () => {
    const r = cli(['--model', 'gemini-nano-banana-3', '--prompt', 'x', '--mask', path.join(dir, 'nope.png')]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('--mask');
    expect(r.stderr).not.toMatch(/\n\s+at /);
    expect(r.requests).toHaveLength(0);
  });

  it('an empty --image-previous is refused by the client, not silently sent through generateContent (code-audit run #2)', () => {
    const r = cli(['--gemini', '--image-previous', '', '--prompt', 'x']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('previousInteractionId must be a non-empty string');
    expect(r.requests).toHaveLength(0);
  });

  it('an interaction with no image: exit 1 and its id printed', () => {
    const none = { json: { id: 'v1_empty', status: 'completed', model: 'gemini-nano-banana-2.1', steps: [{ type: 'model_output', content: [{ type: 'text', text: 'no' }] }] } };
    const r = cli(['--gemini', '--interactions', '--prompt', 'x'], [none]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('Interaction: v1_empty');
  });

  it('--image-mime without --interactions exits 1 before any request', () => {
    const r = cli(['--gemini', '--prompt', 'x', '--image-mime', 'image/png']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('--image-mime needs --interactions');
    expect(r.requests).toHaveLength(0);
  });
});

describe('CLI — flags checked before any upload (consumer-validate run #1)', () => {
  // The input files do not exist. Reaching the upload would fail with
  // "not found"; these must fail on the flag first, with no request.
  it('--video-fps 30 is refused before the video is read or uploaded', () => {
    const r = cli(['--video', '--input-video', path.join(dir, 'missing.mp4'), '--prompt', 'x', '--video-fps', '30']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('fps must be a number in (0, 24]');
    expect(r.requests).toHaveLength(0);
  });

  it('four --omni-ref-video are refused before any upload', () => {
    const refs = ['a', 'b', 'c', 'd'].flatMap((n) => ['--omni-ref-video', path.join(dir, `${n}.mp4`)]);
    const r = cli(['--omni', '--prompt', 'x', ...refs]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('Maximum 3 reference videos');
    expect(r.stdout).not.toContain('Uploading');
    expect(r.requests).toHaveLength(0);
  });

  it('two --omni-ref-video at --omni-duration 12 are refused before any upload', () => {
    const r = cli(['--omni', '--prompt', 'x', '--omni-duration', '12', '--omni-ref-video', path.join(dir, 'a.mp4'), '--omni-ref-video', path.join(dir, 'b.mp4')]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('at most 1 reference video');
    expect(r.requests).toHaveLength(0);
  });
});

describe('CLI — Omni generation', () => {
  const interaction = (video: Record<string, unknown>, id = 'v1_cli1') => ({
    json: { id, status: 'completed', model: 'gemini-omni-1.2-flash', object: 'interaction', steps: [{ type: 'model_output', content: [{ type: 'video', mime_type: 'video/mp4', ...video }] }] },
  });
  const MP4 = Buffer.from('fake-mp4-bytes').toString('base64');
  const dirOf = 'omni/gemini-omni-1.2-flash';

  it('text-to-video: one interaction, the video and metadata written, the interaction id printed', () => {
    const r = cli(['--omni', '--prompt', 'waves at dusk', '--omni-resolution', '1080p', '--omni-duration', '8', '--omni-aspect-ratio', '9:16'], [interaction({ data: MP4 })]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.requests).toHaveLength(1);
    expect(r.requests[0].url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
    expect(JSON.parse(r.requests[0].body!)).toEqual({
      model: 'gemini-omni-1.2-flash',
      input: 'waves at dusk',
      response_format: { type: 'video', aspect_ratio: '9:16', resolution: '1080p', duration: '8s' },
    });
    expect(r.stdout).toContain('--omni-previous v1_cli1');

    const written = files(dirOf);
    const mp4 = written.filter((f) => f.endsWith('.mp4'));
    const json = written.filter((f) => f.endsWith('.json'));
    expect(mp4).toHaveLength(1);
    expect(json).toEqual([mp4[0].replace(/\.mp4$/, '.json')]);
    expect(readFileSync(path.join(out, dirOf, mp4[0]), 'utf8')).toBe('fake-mp4-bytes');
    const metadata = JSON.parse(readFileSync(path.join(out, dirOf, json[0]), 'utf8'));
    expect(metadata).toMatchObject({ interaction_id: 'v1_cli1', model: 'gemini-omni-1.2-flash', parameters: { prompt: 'waves at dusk', resolution: '1080p', durationSeconds: '8' } });
  });

  it('--omni-image (repeated) and --omni-previous reach the wire, images in order before the text', () => {
    const a = path.join(dir, 'first.png');
    const b = path.join(dir, 'last.png');
    writeFileSync(a, Buffer.from(PNG, 'base64'));
    writeFileSync(b, Buffer.from(PNG, 'base64'));
    const r = cli(['--omni', '--prompt', 'first frame to last frame', '--omni-image', a, '--omni-image', b, '--omni-previous', 'v1_prev'], [interaction({ data: MP4 })]);
    expect(r.status, r.stderr).toBe(0);
    const body = JSON.parse(r.requests[0].body!);
    expect(body.input).toEqual([
      { type: 'image', data: PNG, mime_type: 'image/png' },
      { type: 'image', data: PNG, mime_type: 'image/png' },
      { type: 'text', text: 'first frame to last frame' },
    ]);
    expect(body.previous_interaction_id).toBe('v1_prev');
  });

  it('--omni-delivery uri: waits for the file to be ACTIVE, then downloads it', () => {
    const uri = 'https://generativelanguage.googleapis.com/v1beta/files/abc123:download?alt=media';
    const r = cli(
      ['--omni', '--prompt', 'x', '--omni-delivery', 'uri'],
      [interaction({ uri }), { json: { name: 'files/abc123', state: 'ACTIVE' } }, { base64: MP4, contentType: 'video/mp4' }]
    );
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.requests[0].body!).response_format).toEqual({ type: 'video', delivery: 'uri' });
    expect(r.requests[1].url).toContain('/files/abc123');
    expect(r.requests[2].url).toContain('files/abc123:download');
    const mp4 = files(dirOf).filter((f) => f.endsWith('.mp4'));
    expect(readFileSync(path.join(out, dirOf, mp4[0]), 'utf8')).toBe('fake-mp4-bytes');
  });

  it('a vendor 402 exits 1 with the billing message', () => {
    const r = cli(['--omni', '--prompt', 'x'], [
      { status: 402, json: [{ error: { code: 402, message: 'Your prepayment credits are depleted.', status: 'RESOURCE_EXHAUSTED' } }] },
    ]);
    expect(r.status).toBe(1);
    expect(r.requests).toHaveLength(1); // not retried
    expect(r.stderr).toContain('Your prepayment credits are depleted.');
    expect(r.stderr).not.toContain('httpMeta');
  });
});
