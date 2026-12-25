/**
 * Non-destructive prompt-input box auto-direction controller for AI chat composers
 * (<textarea>, ProseMirror/Quill contenteditable, and Shadow DOM composers).
 * - Never mutates .value, textContent, or child nodes (zero caret/selection breakage).
 * - Respects IME composition (compositionstart / compositionend / isComposing).
 * - Supports opt-in Ctrl+Shift+X manual direction toggle inside focused composers.
 */
(function (root, factory) {
  const detector =
    typeof module === 'object' && module.exports
      ? require('./detector.js')
      : root.ArabicEnglishLtrRtlFixer;
  const api = factory(detector);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.ArabicEnglishLtrRtlFixer = Object.assign(root.ArabicEnglishLtrRtlFixer || {}, api);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (detector) {
  'use strict';

  const NON_TEXT_INPUT_TYPES = new Set([
    'hidden', 'password', 'email', 'url', 'number', 'tel',
    'date', 'time', 'datetime-local', 'month', 'week',
    'color', 'range', 'checkbox', 'radio', 'file', 'submit', 'button', 'reset'
  ]);

  function isElementNode(node) {
    return Boolean(node && node.nodeType === 1);
  }

  function isPromptInputCandidate(el) {
    if (!isElementNode(el)) return false;
    if (el.hasAttribute && el.hasAttribute('data-bidi-ignore')) return false;
    const tag = el.tagName ? el.tagName.toUpperCase() : '';

    if (tag === 'TEXTAREA') return true;
    if (tag === 'INPUT') {
      const type = ((el.getAttribute && el.getAttribute('type')) || 'text').toLowerCase();
      return !NON_TEXT_INPUT_TYPES.has(type);
    }

    if (typeof el.hasAttribute === 'function' && el.hasAttribute('contenteditable')) {
      const val = (el.getAttribute('contenteditable') || '').toLowerCase();
      return val !== 'false';
    }
    if (el.isContentEditable === true) return true;
    return false;
  }

  /**
   * Resolves the outermost editable root for a node (so nested <p> inside ProseMirror
   * updates the outer .ProseMirror composer without breaking ProseMirror internals).
   */
  function findEditableRoot(node) {
    let cur = isElementNode(node) ? node : (node && node.parentElement);
    let outermost = null;
    while (cur) {
      if (isPromptInputCandidate(cur)) {
        outermost = cur;
        const tag = cur.tagName ? cur.tagName.toUpperCase() : '';
        if (tag === 'TEXTAREA' || tag === 'INPUT') {
          return cur;
        }
      }
      cur = cur.parentElement;
    }
    return outermost;
  }

  function extractInputText(el) {
    if (!el) return '';
    const tag = el.tagName ? el.tagName.toUpperCase() : '';
    const raw = tag === 'TEXTAREA' || tag === 'INPUT'
      ? (typeof el.value === 'string' ? el.value : '')
      : (typeof el.textContent === 'string' ? el.textContent : '');
    if (typeof detector.stripRawMarkdownCode === 'function') {
      return detector.stripRawMarkdownCode(raw);
    }
    return raw;
  }

  function createInputFixer(config) {
    const doc = config.document;
    const win = config.window || (doc && doc.defaultView) || null;
    const debounceMs = typeof config.debounceMs === 'number' ? config.debounceMs : 80;

    let autoDirEnabled = config.autoDirEnabled !== false;
    let shortcutEnabled = config.shortcutEnabled !== false;
    let running = false;

    const touchedInputs = new Set();
    const composingElements = new WeakSet();
    const pendingTimers = new Map();

    function preserveOriginalDir(el) {
      if (!el.hasAttribute('data-bidi-input-orig-dir')) {
        const orig = el.hasAttribute('dir') ? el.getAttribute('dir') : '__none__';
        el.setAttribute('data-bidi-input-orig-dir', orig);
      }
      touchedInputs.add(el);
    }

    function applyInputDirection(el, dir) {
      if (!el || (dir !== 'rtl' && dir !== 'ltr')) return;
      preserveOriginalDir(el);
      if (el.getAttribute('dir') !== dir) {
        el.setAttribute('dir', dir);
      }
      el.setAttribute('data-bidi-input-dir', dir);
    }

    function evaluateInput(el) {
      if (!running || !autoDirEnabled || !el || composingElements.has(el)) return;

      const text = extractInputText(el);
      const trimmed = text.trim();

      // Clear manual Ctrl+Shift+X lock once the composer is emptied
      if (trimmed.length === 0) {
        if (el.hasAttribute('data-bidi-input-locked')) {
          el.removeAttribute('data-bidi-input-locked');
        }
        return;
      }

      // Respect manual user lock until cleared or flipped again
      const locked = el.getAttribute('data-bidi-input-locked');
      if (locked === 'rtl' || locked === 'ltr') {
        applyInputDirection(el, locked);
        return;
      }

      const prev = el.getAttribute('data-bidi-input-dir') || null;
      const dir = detector.detectDirection(trimmed, { previousDir: prev });
      if (dir === 'rtl' || dir === 'ltr') {
        applyInputDirection(el, dir);
      }
    }

    function scheduleEvaluate(el) {
      if (!el) return;
      if (debounceMs <= 0) {
        evaluateInput(el);
        return;
      }
      const existing = pendingTimers.get(el);
      if (existing) clearTimeout(existing);
      const timer = setTimeout(() => {
        pendingTimers.delete(el);
        evaluateInput(el);
      }, debounceMs);
      pendingTimers.set(el, timer);
    }

    function resolveEventTarget(evt) {
      if (!evt) return null;
      if (typeof evt.composedPath === 'function') {
        const path = evt.composedPath();
        if (Array.isArray(path) && path.length > 0) {
          for (let i = 0; i < path.length; i++) {
            const candidate = findEditableRoot(path[i]);
            if (candidate) return candidate;
          }
        }
      }
      return findEditableRoot(evt.target);
    }

    function flipInputDirection(el) {
      if (!el) return null;
      const current =
        el.getAttribute('data-bidi-input-dir') ||
        el.getAttribute('dir') ||
        (win && typeof win.getComputedStyle === 'function' ? win.getComputedStyle(el).direction : 'ltr');
      const next = current === 'rtl' ? 'ltr' : 'rtl';
      el.setAttribute('data-bidi-input-locked', next);
      applyInputDirection(el, next);
      return next;
    }

    function onInput(evt) {
      if (!running || !autoDirEnabled) return;
      if (evt && evt.isComposing) return;
      const el = resolveEventTarget(evt);
      if (!el || composingElements.has(el)) return;
      scheduleEvaluate(el);
    }

    function onCompositionStart(evt) {
      const el = resolveEventTarget(evt);
      if (el) composingElements.add(el);
    }

    function onCompositionEnd(evt) {
      const el = resolveEventTarget(evt);
      if (!el) return;
      composingElements.delete(el);
      if (running && autoDirEnabled) {
        scheduleEvaluate(el);
      }
    }

    function onFocusIn(evt) {
      if (!running || !autoDirEnabled) return;
      const el = resolveEventTarget(evt);
      if (el) evaluateInput(el);
    }

    function onKeyDown(evt) {
      if (!running || !shortcutEnabled || !evt) return;
      // Ctrl+Shift+X (or Cmd+Shift+X on macOS) without Alt — safe from Windows Alt+Shift & AltGr
      const isFlipCombo =
        (evt.ctrlKey || evt.metaKey) &&
        evt.shiftKey &&
        !evt.altKey &&
        typeof evt.key === 'string' &&
        evt.key.toLowerCase() === 'x';

      if (!isFlipCombo) return;

      const target = resolveEventTarget(evt);
      if (!target) return;

      if (typeof evt.preventDefault === 'function') evt.preventDefault();
      if (typeof evt.stopPropagation === 'function') evt.stopPropagation();
      flipInputDirection(target);
    }

    function start() {
      if (running || !doc || typeof doc.addEventListener !== 'function') return;
      running = true;
      doc.addEventListener('input', onInput, true);
      doc.addEventListener('compositionstart', onCompositionStart, true);
      doc.addEventListener('compositionend', onCompositionEnd, true);
      doc.addEventListener('focusin', onFocusIn, true);
      doc.addEventListener('keydown', onKeyDown, true);

      // Evaluate any already-populated composers on the page
      if (autoDirEnabled && typeof doc.querySelectorAll === 'function') {
        try {
          const existing = doc.querySelectorAll('textarea, [contenteditable]:not([contenteditable="false"])');
          for (let i = 0; i < existing.length; i++) {
            const rootEl = findEditableRoot(existing[i]);
            if (rootEl) evaluateInput(rootEl);
          }
        } catch (_err) {
          // Ignore selector errors
        }
      }
    }

    function updateOptions(opts) {
      if (!opts) return;
      if (typeof opts.autoDirEnabled === 'boolean') {
        autoDirEnabled = opts.autoDirEnabled;
      }
      if (typeof opts.shortcutEnabled === 'boolean') {
        shortcutEnabled = opts.shortcutEnabled;
      }
      if (!autoDirEnabled && !shortcutEnabled) {
        revertAll();
      } else if (!running) {
        start();
      }
    }

    function revertAll() {
      running = false;
      pendingTimers.forEach((timer) => clearTimeout(timer));
      pendingTimers.clear();

      if (doc && typeof doc.removeEventListener === 'function') {
        doc.removeEventListener('input', onInput, true);
        doc.removeEventListener('compositionstart', onCompositionStart, true);
        doc.removeEventListener('compositionend', onCompositionEnd, true);
        doc.removeEventListener('focusin', onFocusIn, true);
        doc.removeEventListener('keydown', onKeyDown, true);
      }

      touchedInputs.forEach((el) => {
        try {
          const orig = el.getAttribute('data-bidi-input-orig-dir');
          if (orig === '__none__') {
            el.removeAttribute('dir');
          } else if (orig !== null) {
            el.setAttribute('dir', orig);
          }
          el.removeAttribute('data-bidi-input-orig-dir');
          el.removeAttribute('data-bidi-input-dir');
          el.removeAttribute('data-bidi-input-locked');
        } catch (_err) {
          // Ignore detached elements
        }
      });
      touchedInputs.clear();
    }

    return {
      start,
      updateOptions,
      revertAll,
      evaluateInput,
      flipInputDirection
    };
  }

  return {
    isPromptInputCandidate,
    findEditableRoot,
    createInputFixer
  };
});
