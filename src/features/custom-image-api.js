// ─────────────────────────────────────────────────────────────────────────
// Custom Image API — a configurable portrait/location image source.
//
// Calls any HTTP image API from a user-supplied endpoint, key, JSON request
// template and response path. Optional routing through the host's CORS proxy
// (`/proxy/<url>`, available in SillyTavern when enableCorsProxy is on and
// built into TauriTavern) lets it reach services that refuse direct browser
// calls, such as NovelAI.
//
// The pure helpers (template filling, response-path lookup, zip extraction,
// NovelAI reference sizing) are exported for unit tests; the network and DOM
// helpers only run in the browser.
// ─────────────────────────────────────────────────────────────────────────

export const CUSTOM_IMAGE_PRESETS = {
    novelai: {
        label: 'NovelAI',
        url: 'https://image.novelai.net/ai/generate-image',
        authHeader: 'Authorization',
        authPrefix: 'Bearer ',
        model: 'nai-diffusion-4-5-full',
        modelSuggestions: ['nai-diffusion-4-5-full', 'nai-diffusion-4-5-curated', 'nai-diffusion-4-full', 'nai-diffusion-4-curated-preview', 'nai-diffusion-3'],
        useProxy: true,
        width: 832,
        height: 1216,
        responsePath: '',
        negative: 'lowres, bad anatomy, bad hands, text, error, missing fingers, extra digits, cropped, worst quality, low quality, jpeg artifacts, signature, watermark, username, blurry',
        body: JSON.stringify({
            input: '{{prompt}}',
            model: '{{model}}',
            action: 'generate',
            parameters: {
                params_version: 3,
                prefer_brownian: true,
                legacy: false,
                legacy_v3_extend: false,
                add_original_image: false,
                deliberate_euler_ancestral_bug: false,
                dynamic_thresholding: false,
                controlnet_strength: 1,
                cfg_rescale: 0,
                sm: false,
                sm_dyn: false,
                use_coords: false,
                characterPrompts: [],
                width: '{{width}}',
                height: '{{height}}',
                scale: 5,
                sampler: 'k_euler_ancestral',
                steps: 28,
                n_samples: 1,
                ucPreset: 0,
                qualityToggle: true,
                noise_schedule: 'karras',
                seed: '{{seed}}',
                negative_prompt: '{{negative}}',
                v4_prompt: { caption: { base_caption: '{{prompt}}', char_captions: [] }, use_coords: false, use_order: true },
                v4_negative_prompt: { caption: { base_caption: '{{negative}}', char_captions: [] }, legacy_uc: false },
                reference_image_multiple: '{{vibeImages}}',
                reference_information_extracted_multiple: '{{vibeInfo}}',
                reference_strength_multiple: '{{vibeStrengths}}',
                director_reference_images: '{{preciseImages}}',
                director_reference_descriptions: '{{preciseDescriptions}}',
                director_reference_information_extracted: '{{preciseInfo}}',
                director_reference_strength_values: '{{preciseStrengths}}',
                director_reference_secondary_strength_values: '{{preciseSecondary}}',
            },
        }, null, 2),
    },
    openai: {
        label: 'OpenAI-compatible',
        url: 'https://api.openai.com/v1/images/generations',
        authHeader: 'Authorization',
        authPrefix: 'Bearer ',
        model: '',
        modelSuggestions: [],
        useProxy: false,
        width: 1024,
        height: 1536,
        responsePath: 'data.0.b64_json',
        negative: '',
        body: JSON.stringify({
            model: '{{model}}',
            prompt: '{{prompt}}',
            n: 1,
            size: '{{width}}x{{height}}',
            response_format: 'b64_json',
        }, null, 2),
    },
    custom: {
        label: 'Custom',
        url: '',
        authHeader: 'Authorization',
        authPrefix: 'Bearer ',
        model: '',
        modelSuggestions: [],
        useProxy: false,
        width: 832,
        height: 1216,
        responsePath: '',
        negative: '',
        body: JSON.stringify({ prompt: '{{prompt}}', width: '{{width}}', height: '{{height}}' }, null, 2),
    },
};

export const MAX_REFERENCE_IMAGES = 4;

/** Settings keys owned by this feature, with their defaults (NovelAI preset). */
export function getCustomImageDefaults() {
    const p = CUSTOM_IMAGE_PRESETS.novelai;
    return {
        customImagePreset: 'novelai',
        customImageUrl: p.url,
        customImageKey: '',
        customImageAuthHeader: p.authHeader,
        customImageAuthPrefix: p.authPrefix,
        customImageModel: p.model,
        customImageWidth: p.width,
        customImageHeight: p.height,
        customImageNegative: p.negative,
        customImageUseProxy: p.useProxy,
        customImageBody: p.body,
        customImageResponsePath: p.responsePath,
        /** @type {{id:string, name:string, dataUrl:string, mode:'vibe'|'precise', strength:number, info:number, encoded?:{model:string, info:number, b64:string}}[]} */
        customImageRefs: [],
    };
}

/** Values a preset writes into settings when selected. Never touches the key or references. */
export function presetToSettings(presetId) {
    const p = CUSTOM_IMAGE_PRESETS[presetId] || CUSTOM_IMAGE_PRESETS.custom;
    return {
        customImagePreset: presetId in CUSTOM_IMAGE_PRESETS ? presetId : 'custom',
        customImageUrl: p.url,
        customImageAuthHeader: p.authHeader,
        customImageAuthPrefix: p.authPrefix,
        customImageModel: p.model,
        customImageWidth: p.width,
        customImageHeight: p.height,
        customImageNegative: p.negative,
        customImageUseProxy: p.useProxy,
        customImageBody: p.body,
        customImageResponsePath: p.responsePath,
    };
}

/**
 * Replaces {{name}} placeholders throughout a parsed JSON template.
 * A string that is exactly "{{name}}" becomes the raw variable (number, array, object);
 * placeholders inside longer strings are replaced with the variable's text.
 * Unknown placeholders are left as-is.
 * @param {string} templateText JSON text
 * @param {Record<string, any>} vars
 * @returns {any}
 */
export function fillTemplate(templateText, vars) {
    let parsed;
    try {
        parsed = JSON.parse(String(templateText || ''));
    } catch (err) {
        throw new Error(`Request template is not valid JSON: ${err.message}`);
    }
    const exact = /^\{\{(\w+)\}\}$/;
    const inline = /\{\{(\w+)\}\}/g;
    const walk = (node) => {
        if (typeof node === 'string') {
            const m = node.match(exact);
            if (m && Object.prototype.hasOwnProperty.call(vars, m[1])) return vars[m[1]];
            return node.replace(inline, (whole, name) => (
                Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name] ?? '') : whole
            ));
        }
        if (Array.isArray(node)) return node.map(walk);
        if (node && typeof node === 'object') {
            const out = {};
            for (const [k, v] of Object.entries(node)) out[k] = walk(v);
            return out;
        }
        return node;
    };
    return walk(parsed);
}

/**
 * Looks up a dot path such as "data.0.b64_json" or "images[0]" in a JSON value.
 * @param {any} obj
 * @param {string} path
 */
export function getByPath(obj, path) {
    const parts = String(path || '').replace(/\[(\d+)\]/g, '.$1').split('.').map(p => p.trim()).filter(Boolean);
    let cur = obj;
    for (const part of parts) {
        if (cur == null) return undefined;
        cur = cur[part];
    }
    return cur;
}

/** Common places image APIs put their result, tried when no response path is set. */
const AUTO_PATHS = [
    'data.0.b64_json', 'data.0.url', 'images.0', 'image', 'images.0.url', 'images.0.b64_json',
    'output.0', 'output', 'artifacts.0.base64', 'result.image', 'url', 'b64_json',
];

/** Turns a found value (base64, data URL or http URL) into a data URL or URL string. */
export function normalizeImageValue(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    const v = value.trim();
    if (v.startsWith('data:image/')) return v;
    if (/^https?:\/\//i.test(v)) return v;
    if (/^[A-Za-z0-9+/=\r\n]+$/.test(v) && v.length > 100) {
        const mime = v.startsWith('iVBOR') ? 'image/png' : v.startsWith('/9j/') ? 'image/jpeg' : v.startsWith('UklGR') ? 'image/webp' : 'image/png';
        return `data:${mime};base64,${v.replace(/\s+/g, '')}`;
    }
    return null;
}

/**
 * Finds the image in a JSON response.
 * @param {any} json
 * @param {string} [path]
 * @returns {string|null} data URL or http URL
 */
export function findImageInJson(json, path) {
    if (path) return normalizeImageValue(getByPath(json, path));
    for (const p of AUTO_PATHS) {
        const found = normalizeImageValue(getByPath(json, p));
        if (found) return found;
    }
    return null;
}

/** True if the bytes start with a ZIP local-file header ("PK\x03\x04"). */
export function isZip(bytes) {
    return bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/**
 * Extracts the first file from a ZIP archive (stored or deflated), as NovelAI returns.
 * Reads sizes from the central directory so data-descriptor archives work too.
 * @param {Uint8Array} bytes
 * @returns {Promise<{name:string, data:Uint8Array}>}
 */
export async function unzipFirstFile(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
        if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    let method; let compSize; let nameLen; let extraLen; let localOffset; let name;
    if (eocd >= 0) {
        const cdOffset = view.getUint32(eocd + 16, true);
        if (view.getUint32(cdOffset, true) !== 0x02014b50) throw new Error('Corrupt ZIP central directory');
        method = view.getUint16(cdOffset + 10, true);
        compSize = view.getUint32(cdOffset + 20, true);
        const cdNameLen = view.getUint16(cdOffset + 28, true);
        localOffset = view.getUint32(cdOffset + 42, true);
        name = new TextDecoder().decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + cdNameLen));
    } else {
        localOffset = 0;
        method = view.getUint16(8, true);
        compSize = view.getUint32(18, true);
    }
    if (view.getUint32(localOffset, true) !== 0x04034b50) throw new Error('Corrupt ZIP local header');
    nameLen = view.getUint16(localOffset + 26, true);
    extraLen = view.getUint16(localOffset + 28, true);
    if (!name) name = new TextDecoder().decode(bytes.subarray(localOffset + 30, localOffset + 30 + nameLen));
    const start = localOffset + 30 + nameLen + extraLen;
    const raw = bytes.subarray(start, start + compSize);
    if (method === 0) return { name, data: raw.slice() };
    if (method !== 8) throw new Error(`Unsupported ZIP compression method ${method}`);
    if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot unzip images (no DecompressionStream)');
    const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const data = new Uint8Array(await new Response(stream).arrayBuffer());
    return { name, data };
}

export function bytesToBase64(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    return btoa(bin);
}

export function mimeFromName(name, bytes) {
    const n = String(name || '').toLowerCase();
    if (n.endsWith('.png') || (bytes && bytes[0] === 0x89 && bytes[1] === 0x50)) return 'image/png';
    if (n.endsWith('.webp') || (bytes && bytes[8] === 0x57 && bytes[9] === 0x45)) return 'image/webp';
    if (n.endsWith('.jpg') || n.endsWith('.jpeg') || (bytes && bytes[0] === 0xff && bytes[1] === 0xd8)) return 'image/jpeg';
    return 'image/png';
}

/** NovelAI Precise Reference expects one of these canvas sizes; pick by aspect ratio. */
export function preciseReferenceCanvas(width, height) {
    const ratio = width / Math.max(1, height);
    if (ratio < 0.8) return { w: 1024, h: 1536 };
    if (ratio > 1.25) return { w: 1536, h: 1024 };
    return { w: 1472, h: 1472 };
}

/** Strips the "data:...;base64," prefix. */
export function dataUrlToBase64(dataUrl) {
    const s = String(dataUrl || '');
    const i = s.indexOf(',');
    return i >= 0 ? s.slice(i + 1) : s;
}

/**
 * Builds the reference-image template variables from the stored references.
 * Vibes must already carry their encoded vibe (see encodeNovelAiVibe).
 * @param {any[]} refs
 * @param {string} model
 */
export function buildReferenceVars(refs, model) {
    const list = Array.isArray(refs) ? refs.slice(0, MAX_REFERENCE_IMAGES) : [];
    const vibes = list.filter(r => r.mode === 'vibe');
    const precise = list.filter(r => r.mode === 'precise');
    return {
        vibeImages: vibes.map(r => (r.encoded && r.encoded.model === model ? r.encoded.b64 : dataUrlToBase64(r.dataUrl))),
        vibeInfo: vibes.map(r => Number(r.info ?? 1)),
        vibeStrengths: vibes.map(r => Number(r.strength ?? 0.6)),
        preciseImages: precise.map(r => dataUrlToBase64(r.paddedDataUrl || r.dataUrl)),
        preciseDescriptions: precise.map(() => ({ caption: { base_caption: 'character&style', char_captions: [] }, legacy_uc: false })),
        preciseInfo: precise.map(() => 1),
        preciseStrengths: precise.map(r => Number(r.strength ?? 1)),
        preciseSecondary: precise.map(() => 0),
    };
}

/** Wraps a target URL for the host CORS proxy. */
export function proxied(url, useProxy) {
    return useProxy ? `/proxy/${encodeURIComponent(url)}` : url;
}

// ── Browser-only helpers ────────────────────────────────────────────────

function hostHeaders(useProxy) {
    if (!useProxy) return {};
    try {
        const ctx = globalThis.SillyTavern?.getContext?.();
        const h = ctx?.getRequestHeaders?.() || {};
        const out = { ...h };
        delete out['Content-Type'];
        delete out['content-type'];
        return out;
    } catch {
        return {};
    }
}

function authHeaders(s) {
    const key = String(s.customImageKey || '').trim();
    const header = String(s.customImageAuthHeader || '').trim();
    if (!key || !header) return {};
    return { [header]: `${s.customImageAuthPrefix ?? ''}${key}` };
}

async function blobToDataUrl(blob) {
    return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Failed to read image')));
        reader.onerror = () => reject(new Error('FileReader error while converting image'));
        reader.readAsDataURL(blob);
    });
}

function proxyHint(status, useProxy) {
    if (!useProxy) return '';
    if (status === 404) return ' (the host\'s CORS proxy is missing or disabled — in SillyTavern set enableCorsProxy: true in config.yaml)';
    if (status === 403) return ' (blocked by the host\'s CORS proxy)';
    return '';
}

/**
 * Turns an HTTP response from the image API into a data URL.
 * @param {Response} resp
 * @param {string} responsePath
 * @param {boolean} useProxy
 * @param {AbortSignal} [signal]
 */
export async function responseToImage(resp, responsePath, useProxy, signal) {
    const type = (resp.headers.get('content-type') || '').toLowerCase();
    const bytes = new Uint8Array(await resp.arrayBuffer());
    if (isZip(bytes) || type.includes('zip')) {
        const file = await unzipFirstFile(bytes);
        return `data:${mimeFromName(file.name, file.data)};base64,${bytesToBase64(file.data)}`;
    }
    if (type.startsWith('image/')) {
        return `data:${type.split(';')[0]};base64,${bytesToBase64(bytes)}`;
    }
    const text = new TextDecoder().decode(bytes);
    let json;
    try {
        json = JSON.parse(text);
    } catch {
        // Some APIs stream server-sent events; take the last data: line holding JSON.
        const lines = text.split('\n').filter(l => l.startsWith('data:'));
        for (let i = lines.length - 1; i >= 0 && !json; i--) {
            try { json = JSON.parse(lines[i].slice(5).trim()); } catch { /* keep looking */ }
        }
        if (!json) {
            if (/^\s*<(!doctype|html)/i.test(text) && useProxy) {
                throw new Error('The request went to the app instead of the image service: this host has no /proxy route. On TauriTavern, update to v2.5.0 or newer; on SillyTavern, set enableCorsProxy: true in config.yaml.');
            }
            throw new Error(`Response was not an image, zip or JSON: ${text.slice(0, 200)}`);
        }
    }
    const found = findImageInJson(json, responsePath);
    if (!found) throw new Error(`No image found in the response${responsePath ? ` at "${responsePath}"` : ''}: ${text.slice(0, 200)}`);
    if (found.startsWith('data:')) return found;
    const imgResp = await fetch(proxied(found, useProxy), { headers: hostHeaders(useProxy), signal });
    if (!imgResp.ok) throw new Error(`Downloading the generated image failed (${imgResp.status})`);
    return await blobToDataUrl(await imgResp.blob());
}

/**
 * Encodes one image as a NovelAI vibe (costs a little Anlas once; cached on the reference).
 * @returns {Promise<string>} base64 vibe
 */
export async function encodeNovelAiVibe(s, ref, signal) {
    const useProxy = !!s.customImageUseProxy;
    const url = 'https://image.novelai.net/ai/encode-vibe';
    const resp = await fetch(proxied(url, useProxy), {
        method: 'POST',
        headers: { ...hostHeaders(useProxy), ...authHeaders(s), 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: dataUrlToBase64(ref.dataUrl), information_extracted: Number(ref.info ?? 1), model: s.customImageModel }),
        signal,
    });
    if (!resp.ok) {
        const t = await resp.text().catch(() => '');
        throw new Error(`NovelAI vibe encoding ${resp.status}${proxyHint(resp.status, useProxy)}: ${t.slice(0, 200)}`);
    }
    return bytesToBase64(new Uint8Array(await resp.arrayBuffer()));
}

/** NovelAI fields older saved templates may lack; added only when missing. */
const NOVELAI_SAFE_PARAMS = {
    prefer_brownian: true,
    legacy: false,
    legacy_v3_extend: false,
    add_original_image: false,
    deliberate_euler_ancestral_bug: false,
    dynamic_thresholding: false,
    controlnet_strength: 1,
    cfg_rescale: 0,
    sm: false,
    sm_dyn: false,
    use_coords: false,
    characterPrompts: [],
};

/**
 * Makes a filled NovelAI body safe to send: drops empty reference arrays
 * (NovelAI answers 500 to some of them) and fills in fields it expects.
 * Mutates and returns the body.
 */
export function tidyNovelAiBody(body) {
    const p = body && typeof body === 'object' ? body.parameters : null;
    if (!p || typeof p !== 'object') return body;
    for (const key of Object.keys(p)) {
        if ((key.startsWith('reference_') || key.startsWith('director_reference_')) && Array.isArray(p[key]) && p[key].length === 0) {
            delete p[key];
        }
    }
    // V4/V4.5 take pre-encoded vibes; the information-extracted list must not
    // accompany them (NovelAI answers 500), and strengths over 1 in total are scaled down.
    if (/^nai-diffusion-4/.test(String(body.model || '')) && Array.isArray(p.reference_image_multiple)) {
        delete p.reference_information_extracted_multiple;
        const st = p.reference_strength_multiple;
        if (Array.isArray(st)) {
            const total = st.reduce((a, v) => a + Math.abs(Number(v) || 0), 0);
            if (total > 1) p.reference_strength_multiple = st.map(v => Number(v) / total);
        }
    }
    for (const [key, value] of Object.entries(NOVELAI_SAFE_PARAMS)) {
        if (!(key in p)) p[key] = Array.isArray(value) ? [] : value;
    }
    return body;
}

/** An AbortSignal that fires when `outer` aborts or after `ms`. */
function withTimeout(outer, ms) {
    const ctl = new AbortController();
    let timedOut = false;
    const onAbort = () => ctl.abort(outer?.reason);
    if (outer) {
        if (outer.aborted) ctl.abort(outer.reason);
        else outer.addEventListener('abort', onAbort, { once: true });
    }
    const timer = setTimeout(() => { timedOut = true; ctl.abort(); }, ms);
    return {
        signal: ctl.signal,
        timedOut: () => timedOut,
        clear: () => { clearTimeout(timer); outer?.removeEventListener?.('abort', onAbort); },
    };
}

/**
 * Generates one image with the configured Custom Image API.
 * @param {object} s Live settings
 * @param {string} prompt
 * @param {{ signal?: AbortSignal, onSettingsChanged?: () => void }} [opts]
 * @returns {Promise<string>} data URL
 */
export async function generateWithCustomImageApi(s, prompt, opts = {}) {
    const signal = opts.signal;
    const url = String(s.customImageUrl || '').trim();
    if (!url) throw new Error('Custom Image API: set an endpoint URL first');
    const useProxy = !!s.customImageUseProxy;
    const model = String(s.customImageModel || '').trim();

    // NovelAI vibes need encoding once per model; cache the result on the reference.
    const refs = Array.isArray(s.customImageRefs) ? s.customImageRefs : [];
    if (s.customImagePreset === 'novelai') {
        if (/diffusion-5/.test(model) && refs.some(r => r.mode === 'vibe')) {
            throw new Error('NovelAI V5 does not support Vibe Transfer yet. Set the model to nai-diffusion-4-5-full, or switch the references to Precise.');
        }
        let changed = false;
        for (const ref of refs.filter(r => r.mode === 'vibe')) {
            if (!ref.encoded || ref.encoded.model !== model || ref.encoded.info !== Number(ref.info ?? 1)) {
                ref.encoded = { model, info: Number(ref.info ?? 1), b64: await encodeNovelAiVibe(s, ref, signal) };
                changed = true;
            }
        }
        if (changed) opts.onSettingsChanged?.();
    }

    const vars = {
        prompt,
        negative: String(s.customImageNegative || ''),
        model,
        width: Number(s.customImageWidth) || 832,
        height: Number(s.customImageHeight) || 1216,
        seed: Math.floor(Math.random() * 4294967295),
        key: String(s.customImageKey || ''),
        ...buildReferenceVars(refs, model),
    };
    const body = fillTemplate(s.customImageBody, vars);
    if (s.customImagePreset === 'novelai') tidyNovelAiBody(body);

    const timeout = withTimeout(signal, 120000);
    let resp;
    try {
        resp = await fetch(proxied(url, useProxy), {
            method: 'POST',
            headers: { ...hostHeaders(useProxy), ...authHeaders(s), 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: timeout.signal,
        });
    } catch (err) {
        if (timeout.timedOut()) throw new Error('Custom Image API: no reply after 2 minutes. The service may be busy; try again.');
        throw err;
    } finally {
        timeout.clear();
    }
    if (!resp.ok) {
        const t = await resp.text().catch(() => '');
        throw new Error(`Custom Image API ${resp.status}${proxyHint(resp.status, useProxy)}: ${t.slice(0, 300)}`);
    }
    return await responseToImage(resp, String(s.customImageResponsePath || '').trim(), useProxy, signal);
}

/** Reads a File into a data URL, downscaled so its longest side is at most maxSide. */
export async function fileToScaledDataUrl(file, maxSide = 1536) {
    const src = await blobToDataUrl(file);
    const img = await loadImage(src);
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    canvas.getContext('2d').drawImage(img, 0, 0, w, h);
    return { dataUrl: canvas.toDataURL('image/png'), width: w, height: h };
}

/** Letterboxes an image onto NovelAI's Precise Reference canvas size. */
export async function padForPreciseReference(dataUrl) {
    const img = await loadImage(dataUrl);
    const { w, h } = preciseReferenceCanvas(img.naturalWidth, img.naturalHeight);
    const scale = Math.min(w / img.naturalWidth, h / img.naturalHeight);
    const dw = Math.round(img.naturalWidth * scale);
    const dh = Math.round(img.naturalHeight * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const g = canvas.getContext('2d');
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    g.drawImage(img, Math.round((w - dw) / 2), Math.round((h - dh) / 2), dw, dh);
    return canvas.toDataURL('image/png');
}

function loadImage(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Could not load that image'));
        img.src = src;
    });
}
