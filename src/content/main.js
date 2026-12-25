/**
 * Content script entrypoint for Arabic English LTR RTL fixer.
 * Coordinates DomFixer, InputFixer, live-Range Clean Copy sanitization,
 * CSP-safe Arabic typography presets, direction overrides, and SPA route updates.
 */
(function () {
  'use strict';

  if (globalThis.__ARABIC_ENGLISH_LTR_RTL_FIXER_ACTIVE__) {
    return;
  }
  globalThis.__ARABIC_ENGLISH_LTR_RTL_FIXER_ACTIVE__ = true;

  const ns = globalThis.ArabicEnglishLtrRtlFixer;
  if (!ns) return;

  const {
    ext,
    getSettings,
    resolveSiteStatus,
    createDomFixer,
    createInputFixer,
    isEditableElement
  } = ns;

  const FONT_STACKS = Object.freeze({
    'modern-sans': '"IBM Plex Sans Arabic", "Cairo", "SF Pro Arabic", "Segoe UI", "Noto Sans Arabic", "Geeza Pro", "Dubai", "Tahoma", sans-serif',
    'naskh': '"Noto Naskh Arabic", "Geeza Pro", "Amiri", "Traditional Arabic", "Tahoma", serif',
    'system-ui': 'system-ui, -apple-system, "Segoe UI", "Geeza Pro", "Tahoma", sans-serif'
  });

  // Frame gating: skip tiny/hidden subframes (trackers, icons, ads) when running with all_frames
  function isEligibleFrame() {
    try {
      if (window.top === window.self) return true;
      if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') return false;
      if (window.innerWidth > 0 && window.innerWidth < 120) return false;
      if (window.innerHeight > 0 && window.innerHeight < 80) return false;
      return true;
    } catch (_err) {
      return true;
    }
  }

  if (!isEligibleFrame()) return;

  let currentSettings = null;
  let currentStatus = null;
  let tabSessionMode = 'auto';
  let fixer = null;
  let inputFixer = null;
  let lastPathname = window.location.pathname;
  let copyListenerAttached = false;

  function resolveEffectiveMode(settings) {
    if (tabSessionMode === 'rtl' || tabSessionMode === 'ltr') {
      return tabSessionMode;
    }
    const host = window.location.hostname.toLowerCase();
    const siteMode = settings && settings.siteModes && settings.siteModes[host];
    if (siteMode === 'rtl' || siteMode === 'ltr') {
      return siteMode;
    }
    return 'auto';
  }

  function applyTypographySettings(settings, active) {
    const html = document.documentElement;
    if (!html) return;

    if (!active || !settings || !settings.typographyEnabled) {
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

    const fontStack = FONT_STACKS[settings.fontPreset];
    if (fontStack) {
      html.setAttribute('data-bidi-font', 'custom');
      html.style.setProperty('--bidi-ar-font', fontStack);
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

  function getDeepActiveElement() {
    let active = document.activeElement;
    while (active && active.shadowRoot && active.shadowRoot.activeElement) {
      active = active.shadowRoot.activeElement;
    }
    return active;
  }

  function onCopy(evt) {
    if (!fixer || !currentSettings || currentSettings.cleanCopy === false) return;
    if (!evt || !evt.clipboardData) return;

    // Never interfere with copy inside <input>, <textarea>, or contenteditable editors
    const active = getDeepActiveElement();
    if (isEditableElement(active) || isEditableElement(evt.target)) return;

    const sel = window.getSelection ? window.getSelection() : null;
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;

    const range = sel.getRangeAt(0);
    const cleaned = fixer.extractCleanSelectionFromRange(range);
    if (!cleaned) return;

    evt.clipboardData.setData('text/plain', cleaned.text);
    if (cleaned.html) {
      evt.clipboardData.setData('text/html', cleaned.html);
    }
    evt.preventDefault();
  }

  function updateCopyListener(enabled) {
    if (enabled && !copyListenerAttached) {
      document.addEventListener('copy', onCopy, true);
      copyListenerAttached = true;
    } else if (!enabled && copyListenerAttached) {
      document.removeEventListener('copy', onCopy, true);
      copyListenerAttached = false;
    }
  }

  function stopAll() {
    updateCopyListener(false);
    applyTypographySettings(null, false);

    if (inputFixer) {
      inputFixer.revertAll();
      inputFixer = null;
    }
    if (fixer) {
      fixer.revertAll();
      fixer = null;
    }
  }

  function applySettings(settings) {
    currentSettings = settings;
    const status = resolveSiteStatus(window.location, settings);
    currentStatus = status;

    if (!status.isEnabled || !status.adapter) {
      stopAll();
      return;
    }

    const effectiveMode = resolveEffectiveMode(settings);
    applyTypographySettings(settings, true);
    updateCopyListener(settings.cleanCopy !== false);

    if (fixer) {
      fixer.setMode(effectiveMode);
      fixer.rescan();
    } else {
      fixer = createDomFixer({
        document,
        window,
        adapter: status.adapter,
        mode: effectiveMode,
        debounceMs: 80
      });
      fixer.start();
    }

    // Prompt-input auto-direction & Ctrl+Shift+X shortcut
    const wantInput = settings.promptAutoDir !== false || settings.inputFlipShortcut !== false;
    if (wantInput && typeof createInputFixer === 'function') {
      if (!inputFixer) {
        inputFixer = createInputFixer({
          document,
          window,
          autoDirEnabled: settings.promptAutoDir !== false,
          shortcutEnabled: settings.inputFlipShortcut !== false,
          debounceMs: 80
        });
        inputFixer.start();
      } else {
        inputFixer.updateOptions({
          autoDirEnabled: settings.promptAutoDir !== false,
          shortcutEnabled: settings.inputFlipShortcut !== false
        });
      }
    } else if (inputFixer) {
      inputFixer.revertAll();
      inputFixer = null;
    }
  }

  async function init() {
    const settings = await getSettings();
    // Apply immediately so heavy SPAs (like ChatGPT) don't wait for background wakeup
    applySettings(settings);

    // Post-hydration safety rescan for late-mounted React conversation threads
    setTimeout(() => {
      if (fixer) fixer.rescan();
    }, 700);

    if (ext && ext.runtime && typeof ext.runtime.sendMessage === 'function') {
      try {
        const resp = await ext.runtime.sendMessage({ type: 'GET_TAB_MODE' });
        if (resp && resp.ok && (resp.mode === 'rtl' || resp.mode === 'ltr') && resp.mode !== tabSessionMode) {
          tabSessionMode = resp.mode;
          if (currentSettings) {
            applySettings(currentSettings);
          }
        }
      } catch (_err) {
        // Ignore if background is waking
      }
    }
  }

  if (ext && ext.storage && ext.storage.onChanged) {
    ext.storage.onChanged.addListener(async () => {
      const settings = await getSettings();
      applySettings(settings);
    });
  }

  window.addEventListener('popstate', () => {
    if (window.location.pathname !== lastPathname) {
      lastPathname = window.location.pathname;
      if (currentSettings) {
        applySettings(currentSettings);
      }
    }
  });

  if (ext && ext.runtime && ext.runtime.onMessage) {
    ext.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || typeof message !== 'object') return false;

      if (message.type === 'GET_PAGE_STATUS') {
        const stats = fixer
          ? fixer.getStats()
          : { rtlCount: 0, ltrCount: 0, isolatedCount: 0, running: false, mode: 'auto' };
        sendResponse({
          ok: true,
          hostname: window.location.hostname.toLowerCase(),
          pathname: window.location.pathname,
          status: currentStatus,
          tabMode: tabSessionMode,
          effectiveMode: resolveEffectiveMode(currentSettings),
          stats
        });
        return false;
      }

      if (message.type === 'RESCAN') {
        getSettings()
          .then((settings) => {
            applySettings(settings);
            const stats = fixer
              ? fixer.getStats()
              : { rtlCount: 0, ltrCount: 0, isolatedCount: 0, running: false, mode: 'auto' };
            sendResponse({ ok: true, status: currentStatus, tabMode: tabSessionMode, stats });
          })
          .catch(() => sendResponse({ ok: false }));
        return true;
      }

      if (message.type === 'TAB_MODE_UPDATED') {
        tabSessionMode = message.mode === 'rtl' || message.mode === 'ltr' ? message.mode : 'auto';
        if (currentSettings) {
          applySettings(currentSettings);
        }
        sendResponse({ ok: true, mode: tabSessionMode });
        return false;
      }

      if (message.type === 'ROUTE_CHANGED') {
        if (window.location.pathname !== lastPathname) {
          lastPathname = window.location.pathname;
        }
        if (currentSettings) {
          applySettings(currentSettings);
        }
        sendResponse({ ok: true });
        return false;
      }

      return false;
    });
  }

  init();
})();
