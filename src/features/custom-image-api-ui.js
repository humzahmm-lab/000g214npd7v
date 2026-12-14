// Settings-panel wiring for the Custom Image API portrait source.
import {
    CUSTOM_IMAGE_PRESETS,
    MAX_REFERENCE_IMAGES,
    presetToSettings,
    generateWithCustomImageApi,
    fileToScaledDataUrl,
    padForPreciseReference,
} from './custom-image-api.js';

const SAMPLE_PROMPT = '1girl, solo, portrait, upper body, smiling, long hair, looking at viewer, simple background, anime style';

function esc(text) {
    return String(text ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Pushes current settings into the panel fields (also used after a settings reload). */
export function syncCustomImageApiUi(s) {
    $('#rpg_tracker_custom_image_preset').val(s.customImagePreset || 'novelai');
    $('#rpg_tracker_custom_image_url').val(s.customImageUrl || '');
    $('#rpg_tracker_custom_image_key').val(s.customImageKey || '');
    $('#rpg_tracker_custom_image_model').val(s.customImageModel || '');
    $('#rpg_tracker_custom_image_width').val(s.customImageWidth ?? 832);
    $('#rpg_tracker_custom_image_height').val(s.customImageHeight ?? 1216);
    $('#rpg_tracker_custom_image_negative').val(s.customImageNegative || '');
    $('#rpg_tracker_custom_image_proxy').prop('checked', !!s.customImageUseProxy);
    $('#rpg_tracker_custom_image_auth_header').val(s.customImageAuthHeader ?? 'Authorization');
    $('#rpg_tracker_custom_image_auth_prefix').val(s.customImageAuthPrefix ?? 'Bearer ');
    $('#rpg_tracker_custom_image_body').val(s.customImageBody || '');
    $('#rpg_tracker_custom_image_response_path').val(s.customImageResponsePath || '');
    $('#rpg_tracker_horde_nsfw').prop('checked', !!s.hordeAllowNsfw);
    const preset = CUSTOM_IMAGE_PRESETS[s.customImagePreset] || CUSTOM_IMAGE_PRESETS.custom;
    $('#rpg_tracker_custom_image_model_list').html(preset.modelSuggestions.map(m => `<option value="${esc(m)}"></option>`).join(''));
    $('#rpg_tracker_custom_image_refs_block').toggle((s.customImagePreset || 'novelai') === 'novelai');
    renderRefs(s);
}

function renderRefs(s) {
    const host = $('#rpg_tracker_custom_image_refs');
    if (!host.length) return;
    const refs = Array.isArray(s.customImageRefs) ? s.customImageRefs : [];
    host.html(refs.map((r, i) => `
        <div data-ref-index="${i}" style="display:flex;align-items:center;gap:6px;padding:4px;border:1px solid rgba(255,255,255,0.12);border-radius:6px;">
            <img src="${esc(r.dataUrl)}" style="width:44px;height:44px;object-fit:cover;border-radius:4px;flex:none;" />
            <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:3px;">
                <select class="text_pole rt-ci-ref-mode" style="font-size:0.78em;padding:1px 4px;height:22px;">
                    <option value="vibe" ${r.mode === 'vibe' ? 'selected' : ''}>Vibe (style)</option>
                    <option value="precise" ${r.mode === 'precise' ? 'selected' : ''}>Precise (character + style)</option>
                </select>
                <label style="font-size:0.72em;opacity:0.75;display:flex;align-items:center;gap:4px;">Strength
                    <input type="number" class="text_pole rt-ci-ref-strength" min="0" max="1" step="0.05" value="${Number(r.strength ?? (r.mode === 'precise' ? 1 : 0.6))}" style="font-size:0.9em;width:60px;padding:1px 4px;height:20px;" />
                </label>
                ${r.mode === 'vibe' ? `<label style="font-size:0.72em;opacity:0.75;display:flex;align-items:center;gap:4px;" title="How much of the picture's content (faces, outfit, pose) the vibe copies. 1 = everything (NovelAI's default); around 0.5 = mostly the art style. Changing it re-encodes the image once (a couple of Anlas).">Info extracted
                    <input type="number" class="text_pole rt-ci-ref-info" min="0.01" max="1" step="0.05" value="${Number(r.info ?? 1)}" style="font-size:0.9em;width:60px;padding:1px 4px;height:20px;" />
                </label>` : ''}
            </div>
            <button class="menu_button interactable rt-ci-ref-remove" title="Remove" style="flex:none;padding:4px 8px;"><i class="fa-solid fa-trash"></i></button>
        </div>`).join(''));
    $('#rpg_tracker_custom_image_ref_add').prop('disabled', refs.length >= MAX_REFERENCE_IMAGES);
}

/**
 * Binds the Custom Image API panel and the Horde NSFW checkbox.
 * @param {object} settings Live settings object
 * @param {() => void} saveSettings
 * @param {() => void} [onSourceToggle] Called after anything that should re-evaluate group visibility
 */
export function initCustomImageApiUi(settings, saveSettings) {
    const bindText = (id, key, transform = v => v) => {
        $(id).off('change.rtci').on('change.rtci', function () {
            settings[key] = transform(String($(this).val()));
            saveSettings();
        });
    };
    const clampSize = v => Math.max(64, Math.min(4096, Math.round(Number(v) / 64) * 64 || 832));

    $('#rpg_tracker_horde_nsfw').off('change.rtci').on('change.rtci', function () {
        settings.hordeAllowNsfw = !!$(this).prop('checked');
        saveSettings();
    });

    $('#rpg_tracker_custom_image_preset').off('change.rtci').on('change.rtci', function () {
        Object.assign(settings, presetToSettings(String($(this).val())));
        saveSettings();
        syncCustomImageApiUi(settings);
    });
    bindText('#rpg_tracker_custom_image_url', 'customImageUrl', v => v.trim());
    bindText('#rpg_tracker_custom_image_key', 'customImageKey', v => v.trim());
    bindText('#rpg_tracker_custom_image_model', 'customImageModel', v => v.trim());
    bindText('#rpg_tracker_custom_image_negative', 'customImageNegative');
    bindText('#rpg_tracker_custom_image_auth_header', 'customImageAuthHeader', v => v.trim());
    bindText('#rpg_tracker_custom_image_auth_prefix', 'customImageAuthPrefix');
    bindText('#rpg_tracker_custom_image_response_path', 'customImageResponsePath', v => v.trim());
    $('#rpg_tracker_custom_image_width').off('change.rtci').on('change.rtci', function () {
        settings.customImageWidth = clampSize($(this).val());
        $(this).val(settings.customImageWidth);
        saveSettings();
    });
    $('#rpg_tracker_custom_image_height').off('change.rtci').on('change.rtci', function () {
        settings.customImageHeight = clampSize($(this).val());
        $(this).val(settings.customImageHeight);
        saveSettings();
    });
    $('#rpg_tracker_custom_image_proxy').off('change.rtci').on('change.rtci', function () {
        settings.customImageUseProxy = !!$(this).prop('checked');
        saveSettings();
    });
    $('#rpg_tracker_custom_image_body').off('change.rtci').on('change.rtci', function () {
        const text = String($(this).val());
        try {
            JSON.parse(text);
        } catch (err) {
            toastr['warning'](`Request template isn't valid JSON yet: ${err.message}`, 'Custom Image API');
        }
        settings.customImageBody = text;
        saveSettings();
    });

    // Reference images
    $('#rpg_tracker_custom_image_ref_add').off('click.rtci').on('click.rtci', (e) => {
        e.preventDefault();
        $('#rpg_tracker_custom_image_ref_file').trigger('click');
    });
    $('#rpg_tracker_custom_image_ref_file').off('change.rtci').on('change.rtci', async function () {
        const files = Array.from(/** @type {HTMLInputElement} */ (this).files || []);
        this.value = '';
        if (!Array.isArray(settings.customImageRefs)) settings.customImageRefs = [];
        for (const file of files) {
            if (settings.customImageRefs.length >= MAX_REFERENCE_IMAGES) {
                toastr['info'](`Up to ${MAX_REFERENCE_IMAGES} reference images.`, 'Custom Image API');
                break;
            }
            try {
                const { dataUrl } = await fileToScaledDataUrl(file);
                settings.customImageRefs.push({
                    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                    name: file.name,
                    dataUrl,
                    mode: 'vibe',
                    strength: 0.6,
                    info: 1,
                });
            } catch (err) {
                toastr['error'](`Couldn't read ${file.name}: ${err.message}`, 'Custom Image API');
            }
        }
        saveSettings();
        renderRefs(settings);
    });
    $('#rpg_tracker_custom_image_refs')
        .off('.rtci')
        .on('change.rtci', '.rt-ci-ref-mode', async function () {
            const i = Number($(this).closest('[data-ref-index]').data('ref-index'));
            const ref = settings.customImageRefs?.[i];
            if (!ref) return;
            ref.mode = String($(this).val()) === 'precise' ? 'precise' : 'vibe';
            ref.strength = ref.mode === 'precise' ? 1 : 0.6;
            if (ref.mode === 'precise' && !ref.paddedDataUrl) {
                try { ref.paddedDataUrl = await padForPreciseReference(ref.dataUrl); } catch { /* sent unpadded */ }
            }
            saveSettings();
            renderRefs(settings);
        })
        .on('change.rtci', '.rt-ci-ref-strength', function () {
            const i = Number($(this).closest('[data-ref-index]').data('ref-index'));
            const ref = settings.customImageRefs?.[i];
            if (!ref) return;
            ref.strength = Math.max(0, Math.min(1, Number($(this).val()) || 0));
            saveSettings();
        })
        .on('change.rtci', '.rt-ci-ref-info', function () {
            const i = Number($(this).closest('[data-ref-index]').data('ref-index'));
            const ref = settings.customImageRefs?.[i];
            if (!ref) return;
            ref.info = Math.max(0.01, Math.min(1, Number($(this).val()) || 1));
            $(this).val(ref.info);
            saveSettings();
        })
        .on('click.rtci', '.rt-ci-ref-remove', function (e) {
            e.preventDefault();
            const i = Number($(this).closest('[data-ref-index]').data('ref-index'));
            settings.customImageRefs.splice(i, 1);
            saveSettings();
            renderRefs(settings);
        });

    // Test button
    $('#rpg_tracker_custom_image_test').off('click.rtci').on('click.rtci', async function (e) {
        e.preventDefault();
        const out = $('#rpg_tracker_custom_image_test_result');
        const btn = $(this);
        btn.prop('disabled', true);
        out.show().html('<i class="fa-solid fa-spinner fa-spin"></i> Generating a test image…');
        try {
            const dataUrl = await generateWithCustomImageApi(settings, SAMPLE_PROMPT, { onSettingsChanged: () => saveSettings() });
            out.html(`<div style="color:#7ee2a8;margin-bottom:4px;">✓ It works.</div><img src="${esc(dataUrl)}" style="max-width:100%;max-height:260px;border-radius:6px;" />`);
        } catch (err) {
            console.error('[RPG Tracker] Custom Image API test failed', err);
            out.html(`<div style="color:#ff6b6b;text-align:left;white-space:pre-wrap;word-break:break-word;">⚠ ${esc(err.message)}</div>`);
        } finally {
            btn.prop('disabled', false);
        }
    });

    syncCustomImageApiUi(settings);
}
