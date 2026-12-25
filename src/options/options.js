/**
 * Options page controller for Arabic English LTR RTL fixer v2.
 * Powers the live Typography Studio preview, behavior defaults, bilingual EN/AR UI,
 * site override manager, and JSON backup import/export.
 */
(function () {
  'use strict';

  const ns = globalThis.ArabicEnglishLtrRtlFixer;
  if (!ns) return;

  const {
    ext,
    DEFAULT_SETTINGS,
    sanitizeSettings,
    getSettings,
    saveSettings,
    extractHostname,
    t,
    applyI18nToDocument
  } = ns;

  const FONT_STACKS = Object.freeze({
    'modern-sans': '"IBM Plex Sans Arabic", "Cairo", "SF Pro Arabic", "Segoe UI", "Noto Sans Arabic", "Geeza Pro", "Dubai", "Tahoma", sans-serif',
    'naskh': '"Noto Naskh Arabic", "Geeza Pro", "Amiri", "Traditional Arabic", "Tahoma", serif',
    'system-ui': 'system-ui, -apple-system, "Segoe UI", "Geeza Pro", "Tahoma", sans-serif'
  });

  const els = {
    saveToast: document.getElementById('saveToast'),
    uiLangSelect: document.getElementById('uiLangSelect'),
    typographyEnabled: document.getElementById('typographyEnabled'),
    typoControls: document.getElementById('typoControls'),
    fontPresetSelect: document.getElementById('fontPresetSelect'),
    lineHeightSelect: document.getElementById('lineHeightSelect'),
    fontScaleSelect: document.getElementById('fontScaleSelect'),
    cleanCopyToggle: document.getElementById('cleanCopyToggle'),
    promptAutoDirToggle: document.getElementById('promptAutoDirToggle'),
    inputShortcutToggle: document.getElementById('inputShortcutToggle'),
    emptyModesNote: document.getElementById('emptyModesNote'),
    siteModesList: document.getElementById('siteModesList'),
    emptyCustomNote: document.getElementById('emptyCustomNote'),
    customOriginsList: document.getElementById('customOriginsList'),
    exportBtn: document.getElementById('exportBtn'),
    importBtn: document.getElementById('importBtn'),
    importFileInput: document.getElementById('importFileInput'),
    resetBtn: document.getElementById('resetBtn')
  };

  let currentSettings = sanitizeSettings(DEFAULT_SETTINGS);
  let toastTimer = null;

  function showToast(msg) {
    els.saveToast.textContent = msg || t('optSaved', currentSettings.uiLang);
    els.saveToast.classList.add('visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.saveToast.classList.remove('visible');
    }, 1800);
  }

  function applyPreviewTypography(settings) {
    const html = document.documentElement;
    if (!settings.typographyEnabled) {
      html.removeAttribute('data-bidi-typo');
      html.removeAttribute('data-bidi-font');
      html.removeAttribute('data-bidi-lh');
      html.removeAttribute('data-bidi-scale');
      html.style.removeProperty('--bidi-ar-font');
      html.style.removeProperty('--bidi-ar-lh');
      html.style.removeProperty('--bidi-ar-scale');
      return;
    }

    html.setAttribute('data-bidi-typo', 'on');
    const stack = FONT_STACKS[settings.fontPreset];
    if (stack) {
      html.setAttribute('data-bidi-font', 'custom');
      html.style.setProperty('--bidi-ar-font', stack);
    } else {
      html.removeAttribute('data-bidi-font');
      html.style.removeProperty('--bidi-ar-font');
    }

    if (settings.arabicLineHeight && settings.arabicLineHeight !== 'default') {
      html.setAttribute('data-bidi-lh', 'custom');
      html.style.setProperty('--bidi-ar-lh', String(settings.arabicLineHeight));
    } else {
      html.removeAttribute('data-bidi-lh');
      html.style.removeProperty('--bidi-ar-lh');
    }

    const scale = Number(settings.arabicFontScale);
    if (Number.isFinite(scale) && scale > 1) {
      html.setAttribute('data-bidi-scale', 'custom');
      html.style.setProperty('--bidi-ar-scale', String(scale));
    } else {
      html.removeAttribute('data-bidi-scale');
      html.style.removeProperty('--bidi-ar-scale');
    }
  }

  function renderLists(settings) {
    // Per-site direction overrides
    const hosts = Object.keys(settings.siteModes || {});
    els.siteModesList.innerHTML = '';
    els.emptyModesNote.classList.toggle('hidden', hosts.length > 0);
    els.siteModesList.classList.toggle('hidden', hosts.length === 0);

    hosts.forEach((host) => {
      const li = document.createElement('li');
      li.className = 'item-row';

      const meta = document.createElement('div');
      meta.className = 'item-meta';
      const span = document.createElement('span');
      span.textContent = host;
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = settings.siteModes[host];
      meta.appendChild(span);
      meta.appendChild(badge);

      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'remove-btn';
      rm.textContent = '×';
      rm.setAttribute('aria-label', t('removeSiteTitle', settings.uiLang, { host }));
      rm.addEventListener('click', async () => {
        await updateAndRender((cur) => {
          const nextModes = Object.assign({}, cur.siteModes);
          delete nextModes[host];
          return { siteModes: nextModes };
        });
      });

      li.appendChild(meta);
      li.appendChild(rm);
      els.siteModesList.appendChild(li);
    });

    // Custom sites
    const origins = settings.customOrigins || [];
    els.customOriginsList.innerHTML = '';
    els.emptyCustomNote.classList.toggle('hidden', origins.length > 0);
    els.customOriginsList.classList.toggle('hidden', origins.length === 0);

    origins.forEach((origin) => {
      const host = extractHostname(origin) || origin;
      const li = document.createElement('li');
      li.className = 'item-row';

      const span = document.createElement('span');
      span.textContent = host + ' (' + origin + ')';

      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'remove-btn';
      rm.textContent = '×';
      rm.setAttribute('aria-label', t('removeSiteTitle', settings.uiLang, { host }));
      rm.addEventListener('click', async () => {
        await updateAndRender((cur) => ({
          customOrigins: cur.customOrigins.filter((o) => o !== origin)
        }));
        if (ext && ext.permissions && typeof ext.permissions.remove === 'function') {
          try {
            await ext.permissions.remove({ origins: [origin] });
          } catch (_err) {
            // Ignore
          }
        }
      });

      li.appendChild(span);
      li.appendChild(rm);
      els.customOriginsList.appendChild(li);
    });
  }

  function render(settings) {
    currentSettings = settings;
    applyI18nToDocument(document, settings.uiLang);
    applyPreviewTypography(settings);

    els.uiLangSelect.value = settings.uiLang;
    els.typographyEnabled.checked = settings.typographyEnabled;
    els.typoControls.classList.toggle('disabled', !settings.typographyEnabled);
    els.fontPresetSelect.value = settings.fontPreset;
    els.lineHeightSelect.value = settings.arabicLineHeight;
    els.fontScaleSelect.value = String(settings.arabicFontScale);

    els.cleanCopyToggle.checked = settings.cleanCopy;
    els.promptAutoDirToggle.checked = settings.promptAutoDir;
    els.inputShortcutToggle.checked = settings.inputFlipShortcut;

    renderLists(settings);
  }

  async function updateAndRender(patchOrUpdater, toastMsg) {
    const next = await saveSettings(patchOrUpdater);
    render(next);
    showToast(toastMsg);
  }

  els.uiLangSelect.addEventListener('change', () => {
    updateAndRender({ uiLang: els.uiLangSelect.value });
  });

  els.typographyEnabled.addEventListener('change', () => {
    updateAndRender({ typographyEnabled: els.typographyEnabled.checked });
  });

  els.fontPresetSelect.addEventListener('change', () => {
    updateAndRender({ fontPreset: els.fontPresetSelect.value });
  });

  els.lineHeightSelect.addEventListener('change', () => {
    updateAndRender({ arabicLineHeight: els.lineHeightSelect.value });
  });

  els.fontScaleSelect.addEventListener('change', () => {
    updateAndRender({ arabicFontScale: Number(els.fontScaleSelect.value) });
  });

  els.cleanCopyToggle.addEventListener('change', () => {
    updateAndRender({ cleanCopy: els.cleanCopyToggle.checked });
  });

  els.promptAutoDirToggle.addEventListener('change', () => {
    updateAndRender({ promptAutoDir: els.promptAutoDirToggle.checked });
  });

  els.inputShortcutToggle.addEventListener('change', () => {
    updateAndRender({ inputFlipShortcut: els.inputShortcutToggle.checked });
  });

  els.exportBtn.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(currentSettings, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'arabic-english-ltr-rtl-fixer-settings.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 500);
  });

  els.importBtn.addEventListener('click', () => {
    els.importFileInput.click();
  });

  els.importFileInput.addEventListener('change', async () => {
    const file = els.importFileInput.files && els.importFileInput.files[0];
    if (!file) return;
    try {
      const rawText = await file.text();
      const parsed = JSON.parse(rawText);
      // Do not blindly overwrite granted customOrigins without browser permissions
      const sanitized = sanitizeSettings(Object.assign({}, parsed, {
        customOrigins: currentSettings.customOrigins
      }));
      await updateAndRender(sanitized, t('optImportOk', sanitized.uiLang));
    } catch (_err) {
      showToast(t('optImportErr', currentSettings.uiLang));
    } finally {
      els.importFileInput.value = '';
    }
  });

  els.resetBtn.addEventListener('click', async () => {
    await updateAndRender(
      Object.assign({}, DEFAULT_SETTINGS, { customOrigins: currentSettings.customOrigins }),
      t('optResetDone', DEFAULT_SETTINGS.uiLang)
    );
  });

  async function init() {
    const settings = await getSettings();
    render(settings);
  }

  init();
})();
