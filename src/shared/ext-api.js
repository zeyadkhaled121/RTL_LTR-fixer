/**
 * Cross-browser WebExtension API & serialized storage helpers
 * (Chrome/Edge/Brave MV3 121+ & Firefox 128+).
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.ArabicEnglishLtrRtlFixer = Object.assign(root.ArabicEnglishLtrRtlFixer || {}, api);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const ext = typeof root.browser !== 'undefined' ? root.browser : root.chrome;

  const VALID_MODES = new Set(['auto', 'rtl', 'ltr']);
  const VALID_FONT_PRESETS = new Set(['site', 'modern-sans', 'naskh', 'system-ui']);
  const VALID_LINE_HEIGHTS = new Set(['default', '1.7', '1.75', '1.85']);
  const VALID_SCALES = new Set([1, 1.06, 1.12]);
  const VALID_UI_LANGS = new Set(['auto', 'en', 'ar']);

  const DEFAULT_SETTINGS = Object.freeze({
    enabled: true,
    disabledHosts: [],
    customOrigins: [],
    siteModes: {},
    cleanCopy: true,
    promptAutoDir: true,
    inputFlipShortcut: true,
    typographyEnabled: false,
    fontPreset: 'modern-sans',
    arabicLineHeight: '1.75',
    arabicFontScale: 1.06,
    uiLang: 'auto',
    onboardingDismissed: false
  });

  const CUSTOM_SCRIPT_ID = 'arabic-english-ltr-rtl-fixer-custom-sites';
  const SESSION_TAB_MODES_KEY = 'arabicEnglishBidiTabModes';

  const CONTENT_CSS_FILES = Object.freeze([
    'src/content/bidi.css'
  ]);

  const CONTENT_JS_FILES = Object.freeze([
    'src/shared/ext-api.js',
    'src/shared/i18n.js',
    'src/core/detector.js',
    'src/core/site-registry.js',
    'src/core/dom-fixer.js',
    'src/core/input-fixer.js',
    'src/content/main.js'
  ]);

  // Sticky fallback flag prevents split-brain sync/local reads once sync fails
  let preferLocalStorage = false;
  let memoryFallbackSettings = null;
  let writeQueue = Promise.resolve();

  function getActiveStorageApi() {
    const api = typeof root.browser !== 'undefined' ? root.browser : root.chrome;
    if (!api || !api.storage) return null;
    if (preferLocalStorage && api.storage.local) {
      return { area: api.storage.local, isSync: false, local: api.storage.local };
    }
    if (api.storage.sync) {
      return { area: api.storage.sync, isSync: true, local: api.storage.local || null };
    }
    if (api.storage.local) {
      return { area: api.storage.local, isSync: false, local: api.storage.local };
    }
    return null;
  }

  function sanitizeSiteModes(rawModes) {
    const out = {};
    if (!rawModes || typeof rawModes !== 'object' || Array.isArray(rawModes)) {
      return out;
    }
    const keys = Object.keys(rawModes);
    for (let i = 0; i < keys.length; i++) {
      const host = String(keys[i]).trim().toLowerCase();
      const val = rawModes[keys[i]];
      if (host && VALID_MODES.has(val) && val !== 'auto') {
        out[host] = val;
      }
    }
    return out;
  }

  function sanitizeSettings(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const scaleNum = Number(src.arabicFontScale);
    return {
      enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_SETTINGS.enabled,
      disabledHosts: Array.isArray(src.disabledHosts)
        ? Array.from(new Set(src.disabledHosts.filter((h) => typeof h === 'string' && h.length > 0).map((h) => h.toLowerCase())))
        : [],
      customOrigins: Array.isArray(src.customOrigins)
        ? Array.from(new Set(src.customOrigins.filter((o) => typeof o === 'string' && o.length > 0)))
        : [],
      siteModes: sanitizeSiteModes(src.siteModes),
      cleanCopy: typeof src.cleanCopy === 'boolean' ? src.cleanCopy : DEFAULT_SETTINGS.cleanCopy,
      promptAutoDir: typeof src.promptAutoDir === 'boolean' ? src.promptAutoDir : DEFAULT_SETTINGS.promptAutoDir,
      inputFlipShortcut: typeof src.inputFlipShortcut === 'boolean' ? src.inputFlipShortcut : DEFAULT_SETTINGS.inputFlipShortcut,
      typographyEnabled: typeof src.typographyEnabled === 'boolean' ? src.typographyEnabled : DEFAULT_SETTINGS.typographyEnabled,
      fontPreset: VALID_FONT_PRESETS.has(src.fontPreset) ? src.fontPreset : DEFAULT_SETTINGS.fontPreset,
      arabicLineHeight: VALID_LINE_HEIGHTS.has(String(src.arabicLineHeight)) ? String(src.arabicLineHeight) : DEFAULT_SETTINGS.arabicLineHeight,
      arabicFontScale: VALID_SCALES.has(scaleNum) ? scaleNum : DEFAULT_SETTINGS.arabicFontScale,
      uiLang: VALID_UI_LANGS.has(src.uiLang) ? src.uiLang : DEFAULT_SETTINGS.uiLang,
      onboardingDismissed: typeof src.onboardingDismissed === 'boolean' ? src.onboardingDismissed : DEFAULT_SETTINGS.onboardingDismissed
    };
  }

  async function readSettingsDirect() {
    const store = getActiveStorageApi();
    if (!store) return sanitizeSettings(memoryFallbackSettings || DEFAULT_SETTINGS);
    try {
      const data = await store.area.get(DEFAULT_SETTINGS);
      return sanitizeSettings(data);
    } catch (_err) {
      if (store.isSync && store.local) {
        preferLocalStorage = true;
        try {
          const fallback = await store.local.get(DEFAULT_SETTINGS);
          return sanitizeSettings(fallback);
        } catch (_err2) {
          return sanitizeSettings(DEFAULT_SETTINGS);
        }
      }
      return sanitizeSettings(DEFAULT_SETTINGS);
    }
  }

  async function getSettings() {
    // Wait for any in-flight save to avoid reading stale pre-write state
    try {
      await writeQueue;
    } catch (_err) {
      // Ignore prior failed write
    }
    return readSettingsDirect();
  }

  /**
   * Serialized settings update (accepts a partial object or updater function).
   * Prevents concurrent read-modify-write races across popup + permissions.onAdded.
   */
  function saveSettings(partialOrUpdater) {
    const task = writeQueue.then(async () => {
      const current = await readSettingsDirect();
      const patch =
        typeof partialOrUpdater === 'function'
          ? partialOrUpdater(current)
          : partialOrUpdater;
      const next = sanitizeSettings(Object.assign({}, current, patch || {}));
      const store = getActiveStorageApi();
      if (!store) {
        memoryFallbackSettings = next;
        return next;
      }
      try {
        await store.area.set(next);
      } catch (_err) {
        if (store.isSync && store.local) {
          preferLocalStorage = true;
          await store.local.set(next);
        }
      }
      return next;
    });
    writeQueue = task.catch(() => {});
    return task;
  }

  function resetStorageStateForTests() {
    preferLocalStorage = false;
    memoryFallbackSettings = null;
    writeQueue = Promise.resolve();
  }

  /**
   * Builds a WebExtension-compliant origin match pattern (no port number, per MV3 spec).
   * Example: "http://localhost:3000/chat" -> "http://localhost/*"
   * Returns null for non-http(s) URLs.
   */
  function toOriginMatchPattern(urlString) {
    if (!urlString || typeof urlString !== 'string') return null;
    try {
      const parsed = new URL(urlString);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return null;
      }
      if (!parsed.hostname) return null;
      return parsed.protocol + '//' + parsed.hostname + '/*';
    } catch (_err) {
      return null;
    }
  }

  function extractHostname(urlOrPattern) {
    if (!urlOrPattern || typeof urlOrPattern !== 'string') return null;
    try {
      const cleaned = urlOrPattern.endsWith('/*')
        ? urlOrPattern.slice(0, -1)
        : urlOrPattern;
      return new URL(cleaned).hostname.toLowerCase();
    } catch (_err) {
      return null;
    }
  }

  function isValidMode(mode) {
    return VALID_MODES.has(mode);
  }

  return {
    ext,
    DEFAULT_SETTINGS,
    CUSTOM_SCRIPT_ID,
    SESSION_TAB_MODES_KEY,
    CONTENT_CSS_FILES,
    CONTENT_JS_FILES,
    sanitizeSettings,
    getSettings,
    saveSettings,
    resetStorageStateForTests,
    toOriginMatchPattern,
    extractHostname,
    isValidMode
  };
});
