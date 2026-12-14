import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    CUSTOM_IMAGE_PRESETS,
    buildReferenceVars,
    fillTemplate,
    findImageInJson,
    generateWithCustomImageApi,
    getByPath,
    getCustomImageDefaults,
    isZip,
    preciseReferenceCanvas,
    presetToSettings,
    proxied,
    responseToImage,
    tidyNovelAiBody,
    unzipFirstFile,
} from '../src/features/custom-image-api.js';
import { buildDefaultSettings } from '../src/state/defaults.js';

const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const ZIP_STORED = 'UEsDBBQAAAAAAHt9iV3Dhu3F0gAAANIAAAALAAAAaW1hZ2VfMC5wbmeJUE5HDQoaCgAAAA1JSERSAAAAAQAAAAEIBgAAAB8VxIkAAAANSURBVHjaY2T4z1APAAOGAYBaNH1rAAAAAElFTkSuQmCCiVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggolQTkcNChoKAAAADUlIRFIAAAABAAAAAQgGAAAAHxXEiQAAAA1JREFUeNpjZPjPUA8AA4YBgFo0fWsAAAAASUVORK5CYIJQSwECFAMUAAAAAAB7fYldw4btxdIAAADSAAAACwAAAAAAAAAAAAAAgAEAAAAAaW1hZ2VfMC5wbmdQSwUGAAAAAAEAAQA5AAAA+wAAAAAA';
const ZIP_DEFLATED = 'UEsDBBQAAAAIAHt9iV3Dhu3FRwAAANIAAAALAAAAaW1hZ2VfMC5wbmfrDPBz5+WS4mJgYOD19HAJYmBgYARhDjYGBgZ50SOdYAkXx5CKW8kpP84H8DMwtzE2RJnUZjMwMDB4uvq5rHNKaOocRKYAAFBLAQIUAxQAAAAIAHt9iV3Dhu3FRwAAANIAAAALAAAAAAAAAAAAAACAAQAAAABpbWFnZV8wLnBuZ1BLBQYAAAAAAQABADkAAABwAAAAAAA=';
const b64ToBytes = (b64) => Uint8Array.from(Buffer.from(b64, 'base64'));
const LONG_B64 = PNG_B64.repeat(3);

afterEach(() => { vi.unstubAllGlobals(); });

describe('Custom Image API: templates and lookups', () => {
    it('fills exact placeholders with raw values and inline ones with text', () => {
        const body = fillTemplate('{"w":"{{width}}","p":"a {{prompt}} b","arr":"{{refs}}","keep":"{{unknown}}"}',
            { width: 832, prompt: 'girl "quoted"', refs: [1, 2] });
        expect(body).toEqual({ w: 832, p: 'a girl "quoted" b', arr: [1, 2], keep: '{{unknown}}' });
    });

    it('rejects an invalid JSON template with a readable error', () => {
        expect(() => fillTemplate('{oops', {})).toThrow(/not valid JSON/);
    });

    it('resolves dot and bracket paths', () => {
        const json = { data: [{ b64_json: 'x' }], images: ['y'] };
        expect(getByPath(json, 'data.0.b64_json')).toBe('x');
        expect(getByPath(json, 'images[0]')).toBe('y');
        expect(getByPath(json, 'nope.0')).toBeUndefined();
    });

    it('auto-detects an image in common JSON shapes', () => {
        expect(findImageInJson({ data: [{ b64_json: LONG_B64 }] })).toMatch(/^data:image\/png;base64,/);
        expect(findImageInJson({ data: [{ url: 'https://x/y.png' }] })).toBe('https://x/y.png');
        expect(findImageInJson({ images: [`data:image/webp;base64,${LONG_B64}`] })).toMatch(/^data:image\/webp/);
        expect(findImageInJson({ nothing: true })).toBeNull();
    });

    it('builds every preset body into valid JSON with the default variables', () => {
        for (const id of Object.keys(CUSTOM_IMAGE_PRESETS)) {
            const preset = CUSTOM_IMAGE_PRESETS[id];
            const body = fillTemplate(preset.body, { prompt: 'p', negative: 'n', model: 'm', width: 832, height: 1216, seed: 1, key: 'k', ...buildReferenceVars([], 'm') });
            expect(JSON.stringify(body)).not.toContain('{{prompt}}');
        }
        const nai = fillTemplate(CUSTOM_IMAGE_PRESETS.novelai.body, { prompt: 'p', negative: 'n', model: 'm', width: 832, height: 1216, seed: 7, ...buildReferenceVars([], 'm') });
        expect(nai.parameters.width).toBe(832);
        expect(nai.parameters.v4_prompt.caption.base_caption).toBe('p');
        expect(nai.parameters.reference_image_multiple).toEqual([]);
        expect(nai.parameters.director_reference_images).toEqual([]);
    });

    it('splits references into vibe and precise arrays, using cached vibe encodings', () => {
        const refs = [
            { mode: 'vibe', dataUrl: 'data:image/png;base64,AAA', strength: 0.5, info: 1, encoded: { model: 'm', info: 1, b64: 'VIBE' } },
            { mode: 'precise', dataUrl: 'data:image/png;base64,BBB', paddedDataUrl: 'data:image/png;base64,PAD', strength: 0.9 },
        ];
        const v = buildReferenceVars(refs, 'm');
        expect(v.vibeImages).toEqual(['VIBE']);
        expect(v.vibeStrengths).toEqual([0.5]);
        expect(v.preciseImages).toEqual(['PAD']);
        expect(v.preciseStrengths).toEqual([0.9]);
        expect(v.preciseDescriptions).toHaveLength(1);
    });

    it('picks NovelAI precise-reference canvases by aspect', () => {
        expect(preciseReferenceCanvas(800, 1200)).toEqual({ w: 1024, h: 1536 });
        expect(preciseReferenceCanvas(1200, 800)).toEqual({ w: 1536, h: 1024 });
        expect(preciseReferenceCanvas(1000, 1000)).toEqual({ w: 1472, h: 1472 });
    });

    it('wraps URLs for the CORS proxy only when asked', () => {
        expect(proxied('https://a.b/c?d=1', false)).toBe('https://a.b/c?d=1');
        expect(proxied('https://a.b/c', true)).toBe('/proxy/https%3A%2F%2Fa.b%2Fc');
    });

    it('presets never overwrite the key or references, and defaults reach the factory settings', () => {
        const p = presetToSettings('openai');
        expect(p).not.toHaveProperty('customImageKey');
        expect(p).not.toHaveProperty('customImageRefs');
        expect(p.customImageResponsePath).toBe('data.0.b64_json');
        const defaults = buildDefaultSettings();
        for (const key of Object.keys(getCustomImageDefaults())) expect(defaults).toHaveProperty(key);
        expect(defaults.hordeAllowNsfw).toBe(false);
    });
});

describe('Custom Image API: zip and response handling', () => {
    it('extracts stored and deflated zips (NovelAI returns a zip)', async () => {
        for (const zip of [ZIP_STORED, ZIP_DEFLATED]) {
            const bytes = b64ToBytes(zip);
            expect(isZip(bytes)).toBe(true);
            const file = await unzipFirstFile(bytes);
            expect(file.name).toBe('image_0.png');
            expect(Buffer.from(file.data).toString('base64')).toBe(Buffer.from(b64ToBytes(PNG_B64).length ? Buffer.concat([b64ToBytes(PNG_B64), b64ToBytes(PNG_B64), b64ToBytes(PNG_B64)]) : []).toString('base64'));
        }
    });

    it('turns zip, raw image and JSON responses into data URLs', async () => {
        const zipResp = new Response(b64ToBytes(ZIP_DEFLATED), { headers: { 'content-type': 'application/x-zip-compressed' } });
        expect(await responseToImage(zipResp, '', false)).toMatch(/^data:image\/png;base64,iVBOR/);
        const imgResp = new Response(b64ToBytes(PNG_B64), { headers: { 'content-type': 'image/png' } });
        expect(await responseToImage(imgResp, '', false)).toBe(`data:image/png;base64,${PNG_B64}`);
        const jsonResp = new Response(JSON.stringify({ data: [{ b64_json: LONG_B64 }] }), { headers: { 'content-type': 'application/json' } });
        expect(await responseToImage(jsonResp, 'data.0.b64_json', false)).toMatch(/^data:image\/png;base64,/);
    });

    it('reports a missing image clearly', async () => {
        const resp = new Response(JSON.stringify({ error: 'nope' }), { headers: { 'content-type': 'application/json' } });
        await expect(responseToImage(resp, 'data.0.b64_json', false)).rejects.toThrow(/No image found/);
    });
});

describe('Custom Image API: end-to-end request (mocked network)', () => {
    it('sends a NovelAI request through the proxy with auth, encodes vibes once, and decodes the zip', async () => {
        const calls = [];
        vi.stubGlobal('fetch', vi.fn(async (url, init) => {
            calls.push({ url, init });
            if (String(url).includes('encode-vibe')) return new Response(new Uint8Array([1, 2, 3]));
            return new Response(b64ToBytes(ZIP_DEFLATED), { headers: { 'content-type': 'application/x-zip-compressed' } });
        }));
        const s = {
            ...getCustomImageDefaults(),
            customImageKey: 'pst-test',
            customImageRefs: [{ id: 'a', mode: 'vibe', dataUrl: 'data:image/png;base64,AAA', strength: 0.6, info: 1 }],
        };
        let saved = 0;
        const out = await generateWithCustomImageApi(s, 'blonde lifeguard', { onSettingsChanged: () => { saved++; } });
        expect(out).toMatch(/^data:image\/png;base64,/);
        expect(calls).toHaveLength(2);
        expect(calls[0].url).toBe('/proxy/' + encodeURIComponent('https://image.novelai.net/ai/encode-vibe'));
        expect(calls[1].url).toBe('/proxy/' + encodeURIComponent('https://image.novelai.net/ai/generate-image'));
        expect(calls[1].init.headers.Authorization).toBe('Bearer pst-test');
        const body = JSON.parse(calls[1].init.body);
        expect(body.input).toBe('blonde lifeguard');
        expect(body.parameters.reference_image_multiple).toEqual(['AQID']);
        expect(saved).toBe(1);

        // Second run reuses the cached vibe encoding.
        calls.length = 0;
        await generateWithCustomImageApi(s, 'again');
        expect(calls).toHaveLength(1);
    });

    it('explains a missing proxy on 404', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response('Not Found', { status: 404 })));
        const s = { ...getCustomImageDefaults(), customImageKey: 'k' };
        await expect(generateWithCustomImageApi(s, 'x')).rejects.toThrow(/CORS proxy is missing or disabled/);
    });

    it('requires an endpoint', async () => {
        await expect(generateWithCustomImageApi({ ...getCustomImageDefaults(), customImageUrl: '' }, 'x')).rejects.toThrow(/endpoint URL/);
    });
});

describe('Custom Image API: NovelAI body tidying', () => {
    it('drops empty reference arrays, keeps filled ones, and adds missing safe fields', () => {
        const body = { parameters: {
            reference_image_multiple: ['v1'], reference_strength_multiple: [0.4],
            director_reference_images: [], director_reference_strength_values: [], legacy: true,
        } };
        tidyNovelAiBody(body);
        expect(body.parameters.reference_image_multiple).toEqual(['v1']);
        expect('director_reference_images' in body.parameters).toBe(false);
        expect('director_reference_strength_values' in body.parameters).toBe(false);
        expect(body.parameters.characterPrompts).toEqual([]);
        expect(body.parameters.legacy).toBe(true);
    });

    it('sends no empty director arrays from the default NovelAI preset', async () => {
        let sent;
        vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
            sent = JSON.parse(init.body);
            return new Response(b64ToBytes(ZIP_STORED), { status: 200, headers: { 'content-type': 'application/x-zip-compressed' } });
        }));
        const s = { ...getCustomImageDefaults(), customImageKey: 'k', customImageUseProxy: false, customImageRefs: [] };
        await generateWithCustomImageApi(s, 'a knight');
        const keys = Object.keys(sent.parameters);
        expect(keys.some(k => k.startsWith('director_reference_'))).toBe(false);
        expect(keys.some(k => k.startsWith('reference_'))).toBe(false);
        expect(sent.parameters.characterPrompts).toEqual([]);
    });

    it('explains an HTML reply from a host without a proxy route', async () => {
        const resp = new Response('<!DOCTYPE html><html><head><title>TauriTavern</title></head></html>', { status: 200, headers: { 'content-type': 'text/html' } });
        await expect(responseToImage(resp, '', true)).rejects.toThrow(/no \/proxy route/);
    });
});

describe('Custom Image API: NovelAI vibes', () => {
    it('encodes V4.5 vibes, then sends them without the information-extracted list', async () => {
        const calls = [];
        vi.stubGlobal('fetch', vi.fn(async (url, init) => {
            calls.push({ url, body: JSON.parse(init.body) });
            if (String(url).includes('encode-vibe')) return new Response(new Uint8Array([1, 2, 3]));
            return new Response(b64ToBytes(ZIP_STORED), { status: 200, headers: { 'content-type': 'application/zip' } });
        }));
        const s = { ...getCustomImageDefaults(), customImageKey: 'k', customImageUseProxy: false,
            customImageRefs: [
                { mode: 'vibe', dataUrl: 'data:image/png;base64,AAA', strength: 0.45, info: 1 },
                { mode: 'vibe', dataUrl: 'data:image/png;base64,BBB', strength: 0.3, info: 1 },
            ] };
        await generateWithCustomImageApi(s, 'a knight');
        expect(calls.map(c => c.url.split('/').pop())).toEqual(['encode-vibe', 'encode-vibe', 'generate-image']);
        const p = calls[2].body.parameters;
        expect(p.reference_image_multiple).toEqual(['AQID', 'AQID']);
        expect(p.reference_strength_multiple).toEqual([0.45, 0.3]);
        expect('reference_information_extracted_multiple' in p).toBe(false);
    });

    it('scales vibe strengths down when they add up to more than 1', () => {
        const body = { model: 'nai-diffusion-4-5-full', parameters: {
            reference_image_multiple: ['a', 'b'], reference_strength_multiple: [0.8, 0.8], reference_information_extracted_multiple: [1, 1] } };
        tidyNovelAiBody(body);
        expect(body.parameters.reference_strength_multiple).toEqual([0.5, 0.5]);
    });
});

describe('Custom Image API: NovelAI V5', () => {
    it('explains that V5 has no Vibe Transfer before sending anything', async () => {
        const f = vi.fn();
        vi.stubGlobal('fetch', f);
        const s = { ...getCustomImageDefaults(), customImageKey: 'k', customImageModel: 'nai-diffusion-5-full',
            customImageRefs: [{ mode: 'vibe', dataUrl: 'data:image/png;base64,AAA', strength: 0.4, info: 1 }] };
        await expect(generateWithCustomImageApi(s, 'x')).rejects.toThrow(/V5 does not support Vibe Transfer/);
        expect(f).not.toHaveBeenCalled();
    });
});

describe('Custom Image API: vibe information extracted', () => {
    it('encodes with the chosen info value and re-encodes when it changes', async () => {
        const encodes = [];
        vi.stubGlobal('fetch', vi.fn(async (url, init) => {
            if (String(url).includes('encode-vibe')) {
                encodes.push(JSON.parse(init.body).information_extracted);
                return new Response(new Uint8Array([1, 2, 3]));
            }
            return new Response(b64ToBytes(ZIP_STORED), { status: 200, headers: { 'content-type': 'application/zip' } });
        }));
        const ref = { mode: 'vibe', dataUrl: 'data:image/png;base64,AAA', strength: 0.4, info: 0.5 };
        const s = { ...getCustomImageDefaults(), customImageKey: 'k', customImageUseProxy: false, customImageRefs: [ref] };
        await generateWithCustomImageApi(s, 'a');
        await generateWithCustomImageApi(s, 'b');
        ref.info = 0.8;
        await generateWithCustomImageApi(s, 'c');
        expect(encodes).toEqual([0.5, 0.8]);
    });
});
