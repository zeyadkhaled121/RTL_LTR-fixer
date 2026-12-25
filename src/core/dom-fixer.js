/**
 * Streaming-safe DOM fixer engine for mixed Arabic/English AI responses.
 * - Never inserts wrapper elements or changes DOM node hierarchy (React/Angular/Svelte safe).
 * - Preserves original dir attributes and tracks in-place bidi-symbol TextNode transforms
 *   so revertAll() and manual Ctrl+C copy sanitization restore clean original text cleanly.
 * - Supports global/site/tab Force RTL/LTR modes, per-message [data-bidi-override],
 *   open Shadow DOM with adoptedStyleSheets (+ <style> fallback), and live streaming.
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

  const ATOMIC_BLOCK_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, li, dt, dd, figcaption, summary, td, th';
  const BLOCK_DESCENDANT_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, li, ul, ol, table, blockquote, pre, div';

  const SKIP_PROSE_TAGS = new Set([
    'PRE', 'CODE', 'KBD', 'SAMP', 'VAR',
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'CANVAS',
    'MATH', 'MJX-CONTAINER', 'BUTTON', 'INPUT', 'TEXTAREA',
    'SELECT', 'IFRAME', 'AUDIO', 'VIDEO', 'OBJECT'
  ]);

  const SKIP_PROSE_CLASSES = ['katex', 'katex-display', 'MathJax', 'mermaid'];
  const NESTED_CONTAINER_TAGS = new Set(['UL', 'OL', 'TABLE', 'BLOCKQUOTE', 'PRE']);

  const IGNORED_ANCESTOR_SELECTOR = [
    'pre', 'code', 'kbd', 'samp', 'var',
    'svg', 'canvas', 'math', 'mjx-container',
    '.katex', '.MathJax', '.mermaid',
    'nav', 'footer', 'aside', 'button',
    '[role="toolbar"]', '[role="menu"]',
    '[contenteditable]:not([contenteditable="false"])',
    '[data-bidi-ignore]'
  ].join(', ');

  const STRICT_ISOLATE_SELECTOR = [
    'pre', 'kbd', 'samp', 'var',
    '.katex', '.katex-display', '.MathJax', 'mjx-container', 'math', '.mermaid'
  ].join(', ');

  const MATH_INLINE_SELECTOR = '.katex, .MathJax, mjx-container, math';

  const TEX_FLIP_ARROW_RE = /^\\(?:rightarrow|to|Rightarrow|longrightarrow|Longrightarrow|implies|mapsto|longmapsto|rightrightarrows|hookrightarrow)\s*$/;
  const TEX_KEEP_ARROW_RE = /^\\(?:leftarrow|Leftarrow|longleftarrow|Longleftarrow|leftrightarrow|Leftrightarrow|longleftrightarrow|Longleftrightarrow|iff)\s*$/;
  const GLYPH_FLIP_ARROW_RE = /^[\u2192\u21D2\u27F6\u27F9\u279C\u2794\u279D\u279E\u27A1\u21A6\u21E8]+$/;
  const GLYPH_KEEP_ARROW_RE = /^[\u2190\u21D0\u27F5\u27F8\u21E6\u2194\u21D4\u27F7\u27FA\u21C4\u21C6]+$/;

  const INLINE_PROSE_SELECTOR = 'strong, b, em, i, mark, del, ins, u, s, q, cite, abbr, a';
  const TRAILING_LABEL_COLON_RE = /:\s*$/;
  const URL_LIKE_TEXT_RE = /^(?:https?:\/\/|www\.)\S+$/i;
  const RLM = '\u200F';
  const BIDI_ATTRS = [
    'data-bidi-orig-dir',
    'data-bidi-dir',
    'data-bidi-isolated',
    'data-bidi-rtl-arrow',
    'data-bidi-rtl-list-ltr-item',
    'data-bidi-flip-pad',
    'data-bidi-flip-border'
  ];

  // Kept in full parity with src/content/bidi.css for Shadow DOM roots (e.g. Copilot)
  const SHADOW_BIDI_CSS = [
    '[data-bidi-dir="rtl"] { direction: rtl !important; unicode-bidi: isolate !important; text-align: right !important; text-align: start !important; }',
    '[data-bidi-dir="ltr"] { direction: ltr !important; unicode-bidi: isolate !important; text-align: left !important; text-align: start !important; }',
    'ul[data-bidi-dir="rtl"][data-bidi-flip-pad="true"], ol[data-bidi-dir="rtl"][data-bidi-flip-pad="true"] { padding-left: 0 !important; padding-inline-start: var(--bidi-orig-list-pl, 1.5em) !important; padding-inline-end: 0 !important; }',
    'blockquote[data-bidi-dir="rtl"][data-bidi-flip-border="true"] { border-left-width: 0 !important; border-right-width: var(--bidi-orig-bl-width, 3px) !important; border-right-style: var(--bidi-orig-bl-style, solid) !important; border-right-color: var(--bidi-orig-bl-color, currentColor) !important; padding-left: 0 !important; padding-right: var(--bidi-orig-pl, 1em) !important; }',
    'table[data-bidi-dir="rtl"] { direction: rtl; }',
    'table[data-bidi-dir="ltr"] { direction: ltr; }',
    'th[data-bidi-dir="rtl"], td[data-bidi-dir="rtl"] { direction: rtl; unicode-bidi: isolate; text-align: start !important; }',
    'th[data-bidi-dir="ltr"], td[data-bidi-dir="ltr"] { direction: ltr; unicode-bidi: isolate; text-align: start !important; }',
    '[data-bidi-isolated="ltr"] { direction: ltr !important; unicode-bidi: isolate !important; }',
    'pre[data-bidi-isolated="ltr"] { text-align: left !important; }',
    '[data-bidi-isolated="auto"] { unicode-bidi: isolate !important; }',
    '[data-bidi-rtl-arrow="flip"] { display: inline-block; transform: scaleX(-1); }',
    'li[data-bidi-dir="rtl"][data-bidi-rtl-list-ltr-item="true"] { direction: rtl; text-align: right !important; unicode-bidi: plaintext; }',
    '[data-bidi-dir="rtl"] :is(code, kbd, samp, var, .katex, .katex-display, .MathJax, mjx-container, math) { unicode-bidi: isolate; }',
    '[data-bidi-dir="rtl"] pre { direction: ltr !important; text-align: left !important; unicode-bidi: isolate !important; }',
    ':host([data-bidi-typo="on"]) [data-bidi-dir="rtl"] { letter-spacing: 0 !important; }',
    ':host([data-bidi-typo="on"][data-bidi-font="custom"]) [data-bidi-dir="rtl"] { font-family: var(--bidi-ar-font, inherit); }',
    ':host([data-bidi-typo="on"][data-bidi-lh="custom"]) :is(p, li, blockquote, td, th, dt, dd)[data-bidi-dir="rtl"] { line-height: var(--bidi-ar-lh, inherit); }'
  ].join('\n');

  function hasClassFromList(el, classes) {
    if (!el || !el.classList) return false;
    for (let i = 0; i < classes.length; i++) {
      if (el.classList.contains(classes[i])) return true;
    }
    return false;
  }

  function isElementNode(node) {
    return Boolean(node && node.nodeType === 1);
  }

  function isTextNode(node) {
    return Boolean(node && node.nodeType === 3);
  }

  function isEditableElement(el) {
    if (!isElementNode(el)) return false;
    const tag = el.tagName ? el.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return true;
    if (typeof el.hasAttribute === 'function' && el.hasAttribute('contenteditable')) {
      const val = (el.getAttribute('contenteditable') || '').toLowerCase();
      if (val !== 'false') return true;
    }
    if (el.isContentEditable === true) return true;
    return false;
  }

  function isSkippedElement(el, skipNestedContainers) {
    if (!el || !el.tagName) return false;
    const tag = el.tagName.toUpperCase();
    if (SKIP_PROSE_TAGS.has(tag)) return true;
    if (skipNestedContainers && NESTED_CONTAINER_TAGS.has(tag)) return true;
    if (hasClassFromList(el, SKIP_PROSE_CLASSES)) return true;
    if (typeof el.hasAttribute === 'function' && el.hasAttribute('data-bidi-ignore')) return true;
    if (isEditableElement(el)) return true;
    return false;
  }

  function extractProseText(element, options) {
    if (!element) return '';
    const skipNested = Boolean(options && options.skipNestedContainers);
    const parts = [];

    function walk(node, isRoot) {
      if (!node) return;
      if (isTextNode(node)) {
        const val = node.nodeValue;
        if (val) parts.push(val);
        return;
      }
      if (!isElementNode(node)) return;
      if (!isRoot && isSkippedElement(node, skipNested)) return;

      const children = node.childNodes;
      if (!children) return;
      for (let i = 0; i < children.length; i++) {
        walk(children[i], false);
      }
    }

    walk(element, true);
    const joined = parts.join(' ').replace(/\s+/g, ' ').trim();
    return typeof detector.stripBidiControls === 'function'
      ? detector.stripBidiControls(joined)
      : joined;
  }

  function hasDirectNonWhitespaceText(el) {
    if (!el || !el.childNodes) return false;
    for (let i = 0; i < el.childNodes.length; i++) {
      const child = el.childNodes[i];
      if (isTextNode(child) && child.nodeValue && child.nodeValue.trim().length > 0) {
        return true;
      }
    }
    return false;
  }

  function safeClosest(el, selector) {
    if (!el || typeof el.closest !== 'function' || !selector) return null;
    try {
      return el.closest(selector);
    } catch (_err) {
      return null;
    }
  }

  function safeMatches(el, selector) {
    if (!el || typeof el.matches !== 'function' || !selector) return false;
    try {
      return el.matches(selector);
    } catch (_err) {
      return false;
    }
  }

  function safeQueryAll(rootNode, selector) {
    if (!rootNode || typeof rootNode.querySelectorAll !== 'function' || !selector) return [];
    try {
      return Array.from(rootNode.querySelectorAll(selector));
    } catch (_err) {
      return [];
    }
  }

  function parsePx(value) {
    if (!value || typeof value !== 'string') return 0;
    const n = parseFloat(value);
    return Number.isFinite(n) ? n : 0;
  }

  function createDomFixer(config) {
    const doc = config.document;
    const win = config.window || (doc && doc.defaultView) || null;
    const adapter = config.adapter;
    const MutationObserverCtor =
      config.MutationObserver || (win && win.MutationObserver) || (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
    const debounceMs = typeof config.debounceMs === 'number' ? config.debounceMs : 80;

    const containerSelector =
      adapter && Array.isArray(adapter.containers) && adapter.containers.length > 0
        ? adapter.containers.join(', ')
        : 'main, article, .markdown, .prose';

    const touchedElements = new Set();
    const transformedTextNodes = new Map();
    const proseCache = new WeakMap();
    let observedRoots = new WeakSet();
    const observers = [];
    const shadowStyles = [];
    const adoptedShadowEntries = []; // { shadowRoot, sheet }
    const dirtyNodes = new Set();

    let flushTimer = null;
    let running = false;
    let currentMode = config.mode === 'rtl' || config.mode === 'ltr' ? config.mode : 'auto';
    let flushCounter = 0;

    function preserveOriginalDir(el) {
      if (!el.hasAttribute('data-bidi-orig-dir')) {
        const orig = el.hasAttribute('dir') ? el.getAttribute('dir') : '__none__';
        el.setAttribute('data-bidi-orig-dir', orig);
      }
      touchedElements.add(el);
    }

    function applyBlockDirection(el, dir) {
      if (!el || (dir !== 'rtl' && dir !== 'ltr')) return;
      preserveOriginalDir(el);
      if (el.getAttribute('dir') !== dir) {
        el.setAttribute('dir', dir);
      }
      if (el.getAttribute('data-bidi-dir') !== dir) {
        el.setAttribute('data-bidi-dir', dir);
      }
    }

    function applyIsolation(el, mode) {
      if (!el) return;
      preserveOriginalDir(el);
      if (mode === 'ltr') {
        if (el.getAttribute('dir') !== 'ltr') {
          el.setAttribute('dir', 'ltr');
        }
        el.setAttribute('data-bidi-isolated', 'ltr');
      } else {
        el.setAttribute('data-bidi-isolated', 'auto');
      }
    }

    function isIgnoredElement(el) {
      if (!isElementNode(el)) return true;
      if (isEditableElement(el)) return true;
      return Boolean(safeClosest(el, IGNORED_ANCESTOR_SELECTOR));
    }

    /**
     * Resolves active override mode for an element:
     * Per-message [data-bidi-override] > global/site/tab currentMode > 'auto'.
     */
    function getEffectiveMode(el) {
      const overrideAncestor = safeClosest(el, '[data-bidi-override]');
      if (overrideAncestor) {
        const ov = overrideAncestor.getAttribute('data-bidi-override');
        if (ov === 'rtl' || ov === 'ltr' || ov === 'auto') {
          return ov;
        }
      }
      return currentMode;
    }

    function findInheritedDirection(el) {
      let sib = el.previousElementSibling;
      let steps = 0;
      while (sib && steps < 5) {
        const sibDir = sib.getAttribute && sib.getAttribute('data-bidi-dir');
        if (sibDir === 'rtl' || sibDir === 'ltr') return sibDir;
        sib = sib.previousElementSibling;
        steps++;
      }

      let parent = el.parentElement;
      while (parent) {
        const pDir = parent.getAttribute && parent.getAttribute('data-bidi-dir');
        if (pDir === 'rtl' || pDir === 'ltr') return pDir;
        if (safeMatches(parent, containerSelector)) break;
        parent = parent.parentElement;
      }
      return null;
    }

    function restoreTextNodesIn(scopeEl) {
      if (!scopeEl || transformedTextNodes.size === 0) return;
      function walk(node) {
        if (!node) return;
        if (isTextNode(node)) {
          const entry = transformedTextNodes.get(node);
          if (entry) {
            if (node.nodeValue === entry.transformed) {
              node.nodeValue = entry.original;
            }
            transformedTextNodes.delete(node);
          }
          return;
        }
        if (!isElementNode(node) || !node.childNodes) return;
        for (let i = 0; i < node.childNodes.length; i++) {
          walk(node.childNodes[i]);
        }
      }
      walk(scopeEl);
    }

    function isInsideNestedContainerBelow(el, blockEl) {
      let cur = el.parentElement;
      while (cur && cur !== blockEl) {
        const t = cur.tagName ? cur.tagName.toUpperCase() : '';
        if (NESTED_CONTAINER_TAGS.has(t)) return true;
        cur = cur.parentElement;
      }
      return false;
    }

    function isolateInlineProseSpans(blockEl) {
      if (!blockEl) return;
      const inlines = safeQueryAll(blockEl, INLINE_PROSE_SELECTOR);
      for (let i = 0; i < inlines.length; i++) {
        const el = inlines[i];
        if (isInsideNestedContainerBelow(el, blockEl)) continue;
        if (safeClosest(el, 'pre, code, kbd, samp, var, .katex, .MathJax, mjx-container, math, svg')) {
          continue;
        }
        if (safeQueryAll(el, BLOCK_DESCENDANT_SELECTOR).length > 0) continue;

        if (el.tagName === 'A' && URL_LIKE_TEXT_RE.test((el.textContent || '').trim())) {
          continue;
        }

        const text = extractProseText(el, { skipNestedContainers: true });
        if (!text) continue;

        const dir = detector.detectDirection(text);
        if (dir === 'ltr') {
          applyIsolation(el, 'ltr');
        } else if (dir === 'rtl' && TRAILING_LABEL_COLON_RE.test(text)) {
          applyIsolation(el, 'auto');
        }
      }
    }

    function clearInlineProseIsolationIn(blockEl) {
      if (!blockEl) return;
      const inlines = safeQueryAll(blockEl, INLINE_PROSE_SELECTOR);
      for (let i = 0; i < inlines.length; i++) {
        const el = inlines[i];
        if (isInsideNestedContainerBelow(el, blockEl)) continue;
        if (el.tagName === 'A' && URL_LIKE_TEXT_RE.test((el.textContent || '').trim())) continue;
        if (el.hasAttribute('data-bidi-isolated')) {
          const orig = el.getAttribute('data-bidi-orig-dir');
          if (orig === '__none__') el.removeAttribute('dir');
          else if (orig !== null) el.setAttribute('dir', orig);
          el.removeAttribute('data-bidi-isolated');
        }
      }
    }

    function classifyStandaloneMathArrow(mathEl) {
      if (!mathEl || !isElementNode(mathEl)) return null;
      if (mathEl.classList && mathEl.classList.contains('katex-display')) return null;
      if (safeClosest(mathEl, '.katex-display')) return null;
      if (mathEl.getAttribute && mathEl.getAttribute('display') === 'true') return null;

      const annotations = safeQueryAll(mathEl, 'annotation');
      for (let i = 0; i < annotations.length; i++) {
        const tex = (annotations[i].textContent || '').trim();
        if (!tex) continue;
        if (TEX_FLIP_ARROW_RE.test(tex)) return 'flip';
        if (TEX_KEEP_ARROW_RE.test(tex)) return 'keep';
        return null;
      }

      const htmlParts = safeQueryAll(mathEl, '.katex-html');
      const visibleText = (htmlParts.length > 0 ? htmlParts[0].textContent : mathEl.textContent || '').trim();
      if (!visibleText) return null;
      if (GLYPH_FLIP_ARROW_RE.test(visibleText)) return 'flip';
      if (GLYPH_KEEP_ARROW_RE.test(visibleText)) return 'keep';
      return null;
    }

    /**
     * Safely updates a tracked TextNode while keeping `original` fresh if the host framework
     * overwrote nodeValue during streaming (preventing revertAll() from truncating text).
     */
    function updateTrackedTextNode(textNode, nextValue, isDerivedFromExisting) {
      if (!isTextNode(textNode) || textNode.nodeValue === nextValue) return;
      const existing = transformedTextNodes.get(textNode);
      let original;
      if (existing && (isDerivedFromExisting || textNode.nodeValue === existing.transformed)) {
        original = existing.original;
      } else {
        // Host framework wrote brand new text (e.g., streaming token append): treat current value as fresh original
        original = textNode.nodeValue;
      }

      if (nextValue === original) {
        transformedTextNodes.delete(textNode);
      } else {
        transformedTextNodes.set(textNode, { original, transformed: nextValue });
      }
      textNode.nodeValue = nextValue;
    }

    function getAdjacentSiblingTextNode(el, direction) {
      if (direction === 'prev') {
        if ('previousSibling' in el) {
          return isTextNode(el.previousSibling) ? el.previousSibling : null;
        }
      } else if ('nextSibling' in el) {
        return isTextNode(el.nextSibling) ? el.nextSibling : null;
      }
      if (!el.parentElement || !el.parentElement.childNodes) return null;
      const nodes = el.parentElement.childNodes;
      const idx = nodes.indexOf(el);
      if (idx === -1) return null;
      const target = direction === 'prev' ? nodes[idx - 1] : nodes[idx + 1];
      return isTextNode(target) ? target : null;
    }

    function fixRtlMathArrows(blockEl) {
      if (!blockEl) return;
      const mathNodes = safeQueryAll(blockEl, MATH_INLINE_SELECTOR);
      for (let i = 0; i < mathNodes.length; i++) {
        const mathEl = mathNodes[i];
        if (isInsideNestedContainerBelow(mathEl, blockEl)) continue;
        if (mathEl.tagName === 'MATH' && safeClosest(mathEl.parentElement, '.katex, .MathJax, mjx-container')) {
          continue;
        }

        const kind = classifyStandaloneMathArrow(mathEl);
        if (!kind) continue;

        preserveOriginalDir(mathEl);
        mathEl.setAttribute('data-bidi-rtl-arrow', kind);

        const prevText = getAdjacentSiblingTextNode(mathEl, 'prev');
        if (prevText && prevText.nodeValue && !prevText.nodeValue.endsWith(RLM)) {
          updateTrackedTextNode(prevText, prevText.nodeValue + RLM, true);
        }
        const nextText = getAdjacentSiblingTextNode(mathEl, 'next');
        if (nextText && nextText.nodeValue && !nextText.nodeValue.startsWith(RLM)) {
          updateTrackedTextNode(nextText, RLM + nextText.nodeValue, true);
        }
      }
    }

    function clearRtlMathArrowsIn(blockEl) {
      if (!blockEl) return;
      const arrows = safeQueryAll(blockEl, '[data-bidi-rtl-arrow]');
      for (let i = 0; i < arrows.length; i++) {
        arrows[i].removeAttribute('data-bidi-rtl-arrow');
      }
    }

    function fixRtlTextNodes(blockEl) {
      if (!blockEl || typeof detector.fixRtlProseText !== 'function') return;
      const rootTag = blockEl.tagName ? blockEl.tagName.toUpperCase() : '';
      const skipNested = rootTag === 'LI' || rootTag === 'BLOCKQUOTE';

      function walk(node, isRoot) {
        if (!node) return;
        if (isTextNode(node)) {
          const current = node.nodeValue;
          if (!current) return;

          const prevEntry = transformedTextNodes.get(node);
          if (prevEntry && current === prevEntry.transformed) {
            return;
          }

          const transformed = detector.fixRtlProseText(current);
          if (transformed !== current) {
            updateTrackedTextNode(node, transformed, false);
          } else if (prevEntry) {
            transformedTextNodes.delete(node);
          }
          return;
        }

        if (!isElementNode(node)) return;
        if (!isRoot) {
          if (isSkippedElement(node, skipNested)) return;
          if (node.getAttribute && (
            node.getAttribute('data-bidi-isolated') === 'ltr' ||
            node.getAttribute('dir') === 'ltr'
          )) {
            return;
          }
        }

        const children = node.childNodes;
        if (!children) return;
        for (let i = 0; i < children.length; i++) {
          walk(children[i], false);
        }
      }

      walk(blockEl, true);
    }

    function applyRtlBlockEnhancements(el) {
      isolateInlineProseSpans(el);
      fixRtlTextNodes(el);
      fixRtlMathArrows(el);
    }

    function processAtomicBlock(el) {
      if (!el || isIgnoredElement(el)) return null;

      const tag = el.tagName ? el.tagName.toUpperCase() : '';
      const skipNested = tag === 'LI' || tag === 'BLOCKQUOTE';
      const prose = extractProseText(el, { skipNestedContainers: skipNested });
      const effectiveMode = getEffectiveMode(el);

      const cached = proseCache.get(el);
      if (cached && cached.prose === prose && cached.mode === effectiveMode) {
        if (cached.dir === 'rtl' && !el.hasAttribute('data-bidi-rtl-list-ltr-item')) {
          applyRtlBlockEnhancements(el);
        }
        return cached.dir;
      }

      const previousDir = cached ? cached.dir : (el.getAttribute('data-bidi-dir') || null);
      let ownDir;
      let dir;

      if (effectiveMode === 'rtl' || effectiveMode === 'ltr') {
        ownDir = effectiveMode;
        dir = effectiveMode;
      } else {
        dir = detector.detectDirection(prose, { previousDir });
        ownDir = dir;
        if (dir === 'neutral') {
          dir = findInheritedDirection(el);
        }
      }

      if (dir === 'rtl' || dir === 'ltr') {
        applyBlockDirection(el, dir);
      }

      if (dir === 'rtl') {
        applyRtlBlockEnhancements(el);
      } else if (previousDir === 'rtl' && dir === 'ltr') {
        if (el.hasAttribute('data-bidi-rtl-list-ltr-item')) {
          el.removeAttribute('data-bidi-rtl-list-ltr-item');
        }
        restoreTextNodesIn(el);
        clearRtlMathArrowsIn(el);
        clearInlineProseIsolationIn(el);
      }

      proseCache.set(el, { prose, dir, ownDir, mode: effectiveMode });
      return dir;
    }

    function checkPhysicalListPaddingFlip(listEl, dir) {
      if (dir !== 'rtl') {
        if (listEl.hasAttribute('data-bidi-flip-pad')) {
          listEl.removeAttribute('data-bidi-flip-pad');
        }
        if (listEl.style && typeof listEl.style.removeProperty === 'function') {
          listEl.style.removeProperty('--bidi-orig-list-pl');
        }
        return;
      }
      if (!win || typeof win.getComputedStyle !== 'function') return;
      try {
        const style = win.getComputedStyle(listEl);
        const padLeft = parsePx(style.paddingLeft);
        const padRight = parsePx(style.paddingRight);
        if (padLeft > 8 && padRight <= 2) {
          if (listEl.style && typeof listEl.style.setProperty === 'function') {
            listEl.style.setProperty('--bidi-orig-list-pl', style.paddingLeft);
          }
          listEl.setAttribute('data-bidi-flip-pad', 'true');
        }
      } catch (_err) {
        // Ignore computed style errors on detached elements
      }
    }

    function processList(listEl) {
      if (!listEl || isIgnoredElement(listEl)) return;
      const children = listEl.children || [];
      const liItems = [];
      let rtlCount = 0;
      let ltrCount = 0;
      let itemsWithArabic = 0;

      for (let i = 0; i < children.length; i++) {
        const child = children[i];
        if (!child.tagName || child.tagName.toUpperCase() !== 'LI') continue;
        if (!proseCache.has(child)) {
          processAtomicBlock(child);
        }
        const cachedChild = proseCache.get(child);
        const currentDir = child.getAttribute('data-bidi-dir') || (cachedChild ? cachedChild.dir : null);
        const intrinsicDir = (cachedChild && cachedChild.ownDir && cachedChild.ownDir !== 'neutral')
          ? cachedChild.ownDir
          : currentDir;
        const prose = extractProseText(child, { skipNestedContainers: true });
        const analysis = detector.analyzeText(prose);
        liItems.push({ el: child, dir: currentDir, analysis });
        if (intrinsicDir === 'rtl') rtlCount++;
        else if (intrinsicDir === 'ltr') ltrCount++;
        if (analysis.totalArChars >= 4) itemsWithArabic++;
      }

      const effectiveMode = getEffectiveMode(listEl);
      let listDir;
      if (effectiveMode === 'rtl' || effectiveMode === 'ltr') {
        listDir = effectiveMode;
      } else {
        if (rtlCount === 0 && ltrCount === 0) return;
        const parentLi = safeClosest(listEl.parentElement, 'li');
        const parentIsRtl = Boolean(parentLi && parentLi.getAttribute('data-bidi-dir') === 'rtl');
        const total = rtlCount + ltrCount;
        const isRtlList =
          rtlCount >= ltrCount ||
          (itemsWithArabic > 0 && itemsWithArabic >= Math.ceil(total * 0.5)) ||
          (parentIsRtl && itemsWithArabic > 0);
        listDir = isRtlList ? 'rtl' : 'ltr';
      }

      applyBlockDirection(listEl, listDir);
      checkPhysicalListPaddingFlip(listEl, listDir);

      for (let i = 0; i < liItems.length; i++) {
        const item = liItems[i];
        const hasArabic = item.analysis.totalArChars > 0;
        const prevCache = proseCache.get(item.el);

        if (listDir === 'rtl') {
          if (!item.el.getAttribute('data-bidi-dir') || item.dir === 'ltr') {
            applyBlockDirection(item.el, 'rtl');
            if (hasArabic || effectiveMode === 'rtl') {
              item.el.removeAttribute('data-bidi-rtl-list-ltr-item');
              applyRtlBlockEnhancements(item.el);
            } else {
              item.el.setAttribute('data-bidi-rtl-list-ltr-item', 'true');
            }
            if (prevCache) proseCache.set(item.el, Object.assign({}, prevCache, { dir: 'rtl' }));
          }
        } else {
          // List flipped back to LTR: cleanly restore any previously coerced pure-English <li> items
          if (
            item.el.hasAttribute('data-bidi-rtl-list-ltr-item') ||
            (prevCache && prevCache.ownDir === 'ltr' && item.dir === 'rtl') ||
            effectiveMode === 'ltr'
          ) {
            item.el.removeAttribute('data-bidi-rtl-list-ltr-item');
            applyBlockDirection(item.el, 'ltr');
            restoreTextNodesIn(item.el);
            clearRtlMathArrowsIn(item.el);
            clearInlineProseIsolationIn(item.el);
            if (prevCache) proseCache.set(item.el, Object.assign({}, prevCache, { dir: 'ltr' }));
          }
        }
      }
    }

    function processBlockquote(bqEl) {
      if (!bqEl || isIgnoredElement(bqEl)) return;
      const effectiveMode = getEffectiveMode(bqEl);
      let dir;
      if (effectiveMode === 'rtl' || effectiveMode === 'ltr') {
        dir = effectiveMode;
      } else {
        const prose = extractProseText(bqEl, { skipNestedContainers: true });
        const prev = bqEl.getAttribute('data-bidi-dir') || null;
        dir = detector.detectDirection(prose, { previousDir: prev });
      }
      if (dir !== 'rtl' && dir !== 'ltr') return;

      applyBlockDirection(bqEl, dir);

      if (dir === 'rtl' && win && typeof win.getComputedStyle === 'function') {
        try {
          const style = win.getComputedStyle(bqEl);
          const bl = parsePx(style.borderLeftWidth);
          const br = parsePx(style.borderRightWidth);
          if (bl > 0 && br === 0) {
            if (bqEl.style && typeof bqEl.style.setProperty === 'function') {
              bqEl.style.setProperty('--bidi-orig-bl-width', style.borderLeftWidth);
              bqEl.style.setProperty('--bidi-orig-bl-style', style.borderLeftStyle || 'solid');
              bqEl.style.setProperty('--bidi-orig-bl-color', style.borderLeftColor || 'currentColor');
              if (parsePx(style.paddingLeft) > 0) {
                bqEl.style.setProperty('--bidi-orig-pl', style.paddingLeft);
              }
            }
            bqEl.setAttribute('data-bidi-flip-border', 'true');
          }
        } catch (_err) {
          // Ignore computed style errors
        }
      } else if (dir === 'ltr' && bqEl.hasAttribute('data-bidi-flip-border')) {
        bqEl.removeAttribute('data-bidi-flip-border');
        if (bqEl.style && typeof bqEl.style.removeProperty === 'function') {
          bqEl.style.removeProperty('--bidi-orig-bl-width');
          bqEl.style.removeProperty('--bidi-orig-bl-style');
          bqEl.style.removeProperty('--bidi-orig-bl-color');
          bqEl.style.removeProperty('--bidi-orig-pl');
        }
      }
    }

    function processTable(tableEl) {
      if (!tableEl || isIgnoredElement(tableEl)) return;
      const cells = safeQueryAll(tableEl, 'th, td');
      const effectiveMode = getEffectiveMode(tableEl);
      let rtlScore = 0;
      let ltrScore = 0;

      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        if (!proseCache.has(cell) || proseCache.get(cell).mode !== effectiveMode) {
          processAtomicBlock(cell);
        }
        const cached = proseCache.get(cell);
        const ownDir = cached ? cached.ownDir : null;
        const weight = cell.tagName === 'TH' ? 2 : 1;
        if (ownDir === 'rtl') rtlScore += weight;
        else if (ownDir === 'ltr') ltrScore += weight;
      }

      if (effectiveMode === 'rtl' || effectiveMode === 'ltr') {
        applyBlockDirection(tableEl, effectiveMode);
        return;
      }

      if (rtlScore === 0 && ltrScore === 0) return;
      const tableDir = rtlScore >= ltrScore ? 'rtl' : 'ltr';
      applyBlockDirection(tableEl, tableDir);
    }

    function isolateTechnicalElements(scopeEl) {
      const strictNodes = safeQueryAll(scopeEl, STRICT_ISOLATE_SELECTOR);
      for (let i = 0; i < strictNodes.length; i++) {
        applyIsolation(strictNodes[i], 'ltr');
      }

      const codeNodes = safeQueryAll(scopeEl, 'code');
      for (let i = 0; i < codeNodes.length; i++) {
        const codeEl = codeNodes[i];
        if (safeClosest(codeEl, 'pre')) continue;
        const mode = detector.shouldForceLtrInlineCode(codeEl.textContent || '') ? 'ltr' : 'auto';
        applyIsolation(codeEl, mode);
      }

      const links = safeQueryAll(scopeEl, 'a[href]');
      for (let i = 0; i < links.length; i++) {
        const a = links[i];
        if (safeClosest(a, 'pre, code')) continue;
        const text = (a.textContent || '').trim();
        if (URL_LIKE_TEXT_RE.test(text)) {
          applyIsolation(a, 'ltr');
        }
      }
    }

    function processLeafProseDivs(containerEl) {
      if (hasDirectNonWhitespaceText(containerEl) && safeQueryAll(containerEl, BLOCK_DESCENDANT_SELECTOR).length === 0) {
        processAtomicBlock(containerEl);
        return;
      }

      const divs = safeQueryAll(containerEl, 'div');
      for (let i = 0; i < divs.length; i++) {
        const div = divs[i];
        if (isIgnoredElement(div)) continue;
        if (!hasDirectNonWhitespaceText(div)) continue;
        if (safeQueryAll(div, BLOCK_DESCENDANT_SELECTOR).length > 0) continue;
        processAtomicBlock(div);
      }
    }

    function processContainer(containerEl) {
      if (!isElementNode(containerEl) || isIgnoredElement(containerEl)) return;

      isolateTechnicalElements(containerEl);

      const blocks = safeQueryAll(containerEl, ATOMIC_BLOCK_SELECTOR);
      for (let i = 0; i < blocks.length; i++) {
        processAtomicBlock(blocks[i]);
      }

      processLeafProseDivs(containerEl);

      const lists = safeQueryAll(containerEl, 'ul, ol');
      for (let i = lists.length - 1; i >= 0; i--) {
        processList(lists[i]);
      }

      const blockquotes = safeQueryAll(containerEl, 'blockquote');
      for (let i = blockquotes.length - 1; i >= 0; i--) {
        processBlockquote(blockquotes[i]);
      }

      const tables = safeQueryAll(containerEl, 'table');
      for (let i = tables.length - 1; i >= 0; i--) {
        processTable(tables[i]);
      }
    }

    function injectShadowStyles(shadowRoot) {
      if (!shadowRoot) return;

      // Prefer CSP-safe adoptedStyleSheets (Chrome 73+ & Firefox 127+) with mandatory
      // try/catch fallback to <style> for Firefox Xray compartment restrictions & test mocks.
      if (
        Array.isArray(shadowRoot.adoptedStyleSheets) &&
        win &&
        typeof win.CSSStyleSheet === 'function'
      ) {
        const alreadyAdopted = adoptedShadowEntries.some((e) => e.shadowRoot === shadowRoot);
        if (alreadyAdopted) return;
        try {
          const sheet = new win.CSSStyleSheet();
          if (typeof sheet.replaceSync === 'function') {
            sheet.replaceSync(SHADOW_BIDI_CSS);
            shadowRoot.adoptedStyleSheets = shadowRoot.adoptedStyleSheets.concat([sheet]);
            adoptedShadowEntries.push({ shadowRoot, sheet });
            return;
          }
        } catch (_err) {
          // Fall through to <style> injection fallback
        }
      }

      if (!doc || typeof doc.createElement !== 'function') return;
      if (shadowRoot.querySelector && shadowRoot.querySelector('style[data-bidi-shadow-style="true"]')) {
        return;
      }
      const styleEl = doc.createElement('style');
      styleEl.setAttribute('data-bidi-shadow-style', 'true');
      styleEl.textContent = SHADOW_BIDI_CSS;
      shadowRoot.appendChild(styleEl);
      shadowStyles.push(styleEl);
    }

    function observeRoot(rootNode) {
      if (!MutationObserverCtor || !rootNode || observedRoots.has(rootNode)) return;
      observedRoots.add(rootNode);

      const observer = new MutationObserverCtor((mutations) => {
        if (!running) return;
        for (let i = 0; i < mutations.length; i++) {
          const m = mutations[i];
          if (m.type === 'characterData') {
            if (m.target) {
              const entry = transformedTextNodes.get(m.target);
              if (entry && m.target.nodeValue === entry.transformed) {
                continue;
              }
              if (m.target.parentElement) {
                dirtyNodes.add(m.target.parentElement);
              }
            }
          } else if (m.type === 'childList') {
            if (m.target && isElementNode(m.target)) {
              dirtyNodes.add(m.target);
            }
            if (m.addedNodes) {
              for (let j = 0; j < m.addedNodes.length; j++) {
                const added = m.addedNodes[j];
                if (isElementNode(added)) {
                  dirtyNodes.add(added);
                } else if (isTextNode(added) && added.parentElement) {
                  dirtyNodes.add(added.parentElement);
                }
              }
            }
          }
        }
        scheduleFlush();
      });

      observer.observe(rootNode, {
        childList: true,
        characterData: true,
        subtree: true
      });
      observers.push(observer);
    }

    function scanRoot(rootNode) {
      if (!rootNode) return;
      const containers = safeQueryAll(rootNode, containerSelector);
      for (let i = 0; i < containers.length; i++) {
        // Avoid redundant double-scan when generic selector matches both <main> and inner .markdown
        const c = containers[i];
        if (adapter && adapter.id === 'custom') {
          const innerSpecific = safeQueryAll(c, '.markdown, .markdown-body, .prose, [data-message-author-role]');
          if (innerSpecific.length > 0 && !safeMatches(c, '.markdown, .markdown-body, .prose, [data-message-author-role]')) {
            continue;
          }
        }
        processContainer(c);
      }

      if (adapter && adapter.traverseShadowDom) {
        const allEls = safeQueryAll(rootNode, '*');
        for (let i = 0; i < allEls.length; i++) {
          const sr = allEls[i].shadowRoot;
          if (sr) {
            injectShadowStyles(sr);
            observeRoot(sr);
            scanRoot(sr);
          }
        }
      }
    }

    function pruneDetachedNodes() {
      touchedElements.forEach((el) => {
        if (el.isConnected === false) {
          touchedElements.delete(el);
        }
      });
      transformedTextNodes.forEach((_entry, textNode) => {
        if (textNode.isConnected === false || (textNode.parentElement && textNode.parentElement.isConnected === false)) {
          transformedTextNodes.delete(textNode);
        }
      });
      for (let i = shadowStyles.length - 1; i >= 0; i--) {
        if (shadowStyles[i].isConnected === false) {
          shadowStyles.splice(i, 1);
        }
      }
    }

    function processDirtyNode(node) {
      if (!isElementNode(node)) return;
      if (node.isConnected === false) return;

      // Dynamically mounted shadow roots inside an existing container
      if (adapter && adapter.traverseShadowDom && node.shadowRoot) {
        injectShadowStyles(node.shadowRoot);
        observeRoot(node.shadowRoot);
        scanRoot(node.shadowRoot);
      }

      const container = safeClosest(node, containerSelector);
      if (container) {
        const atomic = safeClosest(node, ATOMIC_BLOCK_SELECTOR);
        const hasNestedBlocks =
          safeMatches(node, 'ul, ol, table, blockquote, pre') ||
          safeQueryAll(node, 'p, li, ul, ol, table, blockquote, pre, h1, h2, h3, h4, h5, h6').length > 0;
        if (atomic && !hasNestedBlocks && !isIgnoredElement(atomic)) {
          processAtomicBlock(atomic);
          isolateTechnicalElements(atomic);

          const parentList = safeClosest(atomic, 'ul, ol');
          if (parentList) processList(parentList);

          const parentBq = safeClosest(atomic, 'blockquote');
          if (parentBq) processBlockquote(parentBq);

          const parentTable = safeClosest(atomic, 'table');
          if (parentTable) processTable(parentTable);
          return;
        }

        processContainer(container);
        return;
      }

      scanRoot(node);
    }

    function flushDirty() {
      flushTimer = null;
      if (!running || dirtyNodes.size === 0) return;

      const batch = Array.from(dirtyNodes);
      dirtyNodes.clear();

      for (let i = 0; i < batch.length; i++) {
        processDirtyNode(batch[i]);
      }

      flushCounter++;
      if (flushCounter % 25 === 0) {
        pruneDetachedNodes();
      }
    }

    function scheduleFlush() {
      if (flushTimer !== null) return;
      if (debounceMs <= 0) {
        flushDirty();
        return;
      }
      flushTimer = setTimeout(flushDirty, debounceMs);
    }

    /**
     * Extracts clean plain text (and optionally sanitized HTML) from a DOM Element
     * without mutating the live DOM — restoring original arrows & removing injected
     * bidi control marks (\u200F, \u2066, \u2069) while keeping genuine ← untouched.
     */
    function extractCleanTextFromElement(el) {
      if (!el) return '';
      const parts = [];

      function walk(node) {
        if (!node) return;
        if (isTextNode(node)) {
          const entry = transformedTextNodes.get(node);
          if (entry && node.nodeValue === entry.transformed) {
            parts.push(entry.original);
          } else if (node.nodeValue) {
            parts.push(node.nodeValue);
          }
          return;
        }
        if (!isElementNode(node)) return;
        const tag = node.tagName ? node.tagName.toUpperCase() : '';
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') return;
        if (node.hasAttribute && node.hasAttribute('data-bidi-ignore')) return;
        // Avoid duplicating KaTeX hidden MathML + visible HTML
        if (node.classList && node.classList.contains('katex-mathml')) return;

        const isBlock = /^(P|DIV|LI|H[1-6]|TR|BLOCKQUOTE|PRE)$/.test(tag);
        const children = node.childNodes || [];
        for (let i = 0; i < children.length; i++) {
          walk(children[i]);
        }
        if (isBlock) parts.push('\n');
      }

      walk(el);
      return parts.join('').replace(/\n{3,}/g, '\n\n').trim();
    }

    /**
     * Sanitizes a live DOM Selection Range for Ctrl+C copy interception.
     * Walks live TextNodes inside the Range (mapping partial start/end offsets cleanly
     * back to each tracked node's original string) and applies them in lockstep to a
     * cloned fragment so both text/plain and text/html are spotless.
     * Returns null if no transformed nodes or injected bidi controls are in the selection.
     */
    function extractCleanSelectionFromRange(range) {
      if (!range || !range.commonAncestorContainer) return null;

      const startContainer = range.startContainer;
      const endContainer = range.endContainer;
      const startOffset = range.startOffset;
      const endOffset = range.endOffset;

      // Single text-node fast path
      if (startContainer === endContainer && isTextNode(startContainer)) {
        const entry = transformedTextNodes.get(startContainer);
        const rawSlice = (startContainer.nodeValue || '').slice(startOffset, endOffset);
        if (!entry || startContainer.nodeValue !== entry.transformed) {
          return null;
        }
        const cleanSlice = detector.mapTransformedSliceToOriginal(
          entry.original,
          entry.transformed,
          startOffset,
          endOffset
        );
        if (cleanSlice === rawSlice) return null;
        return { text: cleanSlice, html: null };
      }

      // Multi-node selection: collect live TextNodes intersecting the Range in document order
      const liveSlices = [];
      let hasAnyTransformed = false;
      let started = false;
      let ended = false;

      function walkLive(node) {
        if (!node || ended) return;

        if (node === startContainer && isElementNode(node)) {
          started = true;
          const children = node.childNodes || [];
          const stopIdx = node === endContainer ? endOffset : children.length;
          for (let i = startOffset; i < stopIdx && !ended; i++) {
            walkLive(children[i]);
          }
          if (node === endContainer) ended = true;
          return;
        }

        if (node === endContainer && isElementNode(node)) {
          const children = node.childNodes || [];
          for (let i = 0; i < endOffset && !ended; i++) {
            walkLive(children[i]);
          }
          ended = true;
          return;
        }

        if (isTextNode(node)) {
          const isStart = node === startContainer;
          const isEnd = node === endContainer;
          if (isStart) started = true;

          if (started) {
            const val = node.nodeValue || '';
            const s = isStart ? startOffset : 0;
            const e = isEnd ? endOffset : val.length;
            if (e > s) {
              const entry = transformedTextNodes.get(node);
              let cleanSlice = val.slice(s, e);
              if (entry && val === entry.transformed) {
                hasAnyTransformed = true;
                cleanSlice = detector.mapTransformedSliceToOriginal(
                  entry.original,
                  entry.transformed,
                  s,
                  e
                );
              }
              liveSlices.push({ rawSlice: val.slice(s, e), cleanSlice });
            }
          }

          if (isEnd) ended = true;
          return;
        }

        if (!isElementNode(node) || !node.childNodes) return;
        for (let i = 0; i < node.childNodes.length && !ended; i++) {
          walkLive(node.childNodes[i]);
        }
      }

      walkLive(range.commonAncestorContainer);
      if (!hasAnyTransformed) return null;

      // Build sanitized HTML fragment if range.cloneContents is available
      let html = null;
      let plainText = liveSlices.map((s) => s.cleanSlice).join('');

      if (typeof range.cloneContents === 'function' && doc && typeof doc.createElement === 'function') {
        try {
          const frag = range.cloneContents();
          const wrapper = doc.createElement('div');
          wrapper.appendChild(frag);

          // Strip data-bidi-* attributes from cloned elements
          const marked = safeQueryAll(wrapper, '[data-bidi-dir], [data-bidi-isolated], [data-bidi-rtl-arrow], [data-bidi-orig-dir]');
          for (let i = 0; i < marked.length; i++) {
            for (let a = 0; a < BIDI_ATTRS.length; a++) {
              marked[i].removeAttribute(BIDI_ATTRS[a]);
            }
          }

          // Replace cloned text nodes in document order matching non-empty live slices
          let sliceIdx = 0;
          function walkClone(node) {
            if (!node) return;
            if (isTextNode(node)) {
              const val = node.nodeValue || '';
              if (val.length > 0 && sliceIdx < liveSlices.length) {
                if (liveSlices[sliceIdx].rawSlice === val) {
                  node.nodeValue = liveSlices[sliceIdx].cleanSlice;
                  sliceIdx++;
                }
              }
              return;
            }
            if (!node.childNodes) return;
            for (let i = 0; i < node.childNodes.length; i++) {
              walkClone(node.childNodes[i]);
            }
          }
          walkClone(wrapper);

          html = wrapper.innerHTML || null;
          // Preserve block line breaks cleanly when innerText isn't available
          plainText = extractCleanTextFromElement(wrapper) || plainText;
        } catch (_err) {
          html = null;
        }
      }

      return { text: plainText, html };
    }

    function setMode(mode) {
      const normalized = mode === 'rtl' || mode === 'ltr' ? mode : 'auto';
      if (normalized === currentMode) return;
      currentMode = normalized;
      if (running) {
        rescan();
      }
    }

    function getMode() {
      return currentMode;
    }

    function setMessageOverride(messageEl, mode) {
      if (!isElementNode(messageEl)) return;
      if (mode === 'rtl' || mode === 'ltr') {
        messageEl.setAttribute('data-bidi-override', mode);
      } else {
        messageEl.removeAttribute('data-bidi-override');
      }
      if (running) {
        processContainer(messageEl);
      }
    }

    function start() {
      if (running) return;
      running = true;
      const rootNode = doc.body || doc.documentElement;
      if (rootNode) {
        scanRoot(rootNode);
        observeRoot(rootNode);
      }
    }

    function rescan() {
      if (!running) return;
      const rootNode = doc.body || doc.documentElement;
      if (rootNode) {
        scanRoot(rootNode);
      }
    }

    function revertAll() {
      running = false;
      if (flushTimer !== null) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      dirtyNodes.clear();

      for (let i = 0; i < observers.length; i++) {
        try {
          observers[i].disconnect();
        } catch (_err) {
          // Ignore disconnect errors
        }
      }
      observers.length = 0;
      observedRoots = new WeakSet();

      transformedTextNodes.forEach((entry, textNode) => {
        try {
          if (textNode.nodeValue === entry.transformed) {
            textNode.nodeValue = entry.original;
          }
        } catch (_err) {
          // Ignore detached text nodes
        }
      });
      transformedTextNodes.clear();

      touchedElements.forEach((el) => {
        try {
          const orig = el.getAttribute('data-bidi-orig-dir');
          if (orig === '__none__') {
            el.removeAttribute('dir');
          } else if (orig !== null) {
            el.setAttribute('dir', orig);
          }
          for (let a = 0; a < BIDI_ATTRS.length; a++) {
            el.removeAttribute(BIDI_ATTRS[a]);
          }
          el.removeAttribute('data-bidi-override');
          if (el.style && typeof el.style.removeProperty === 'function') {
            el.style.removeProperty('--bidi-orig-bl-width');
            el.style.removeProperty('--bidi-orig-bl-style');
            el.style.removeProperty('--bidi-orig-bl-color');
            el.style.removeProperty('--bidi-orig-pl');
            el.style.removeProperty('--bidi-orig-list-pl');
          }
          proseCache.delete(el);
        } catch (_err) {
          // Ignore errors on detached nodes
        }
      });
      touchedElements.clear();

      for (let i = 0; i < shadowStyles.length; i++) {
        try {
          shadowStyles[i].remove();
        } catch (_err) {
          // Ignore removal errors
        }
      }
      shadowStyles.length = 0;

      for (let i = 0; i < adoptedShadowEntries.length; i++) {
        try {
          const { shadowRoot, sheet } = adoptedShadowEntries[i];
          if (Array.isArray(shadowRoot.adoptedStyleSheets)) {
            shadowRoot.adoptedStyleSheets = shadowRoot.adoptedStyleSheets.filter((s) => s !== sheet);
          }
        } catch (_err) {
          // Ignore removal errors
        }
      }
      adoptedShadowEntries.length = 0;
    }

    function getStats() {
      let rtlCount = 0;
      let ltrCount = 0;
      let isolatedCount = 0;

      touchedElements.forEach((el) => {
        if (el.isConnected === false) return;
        const d = el.getAttribute('data-bidi-dir');
        if (d === 'rtl') rtlCount++;
        else if (d === 'ltr') ltrCount++;
        if (el.hasAttribute('data-bidi-isolated')) isolatedCount++;
      });

      return { rtlCount, ltrCount, isolatedCount, running, mode: currentMode };
    }

    return {
      start,
      rescan,
      revertAll,
      flushNow: flushDirty,
      getStats,
      setMode,
      getMode,
      setMessageOverride,
      extractCleanTextFromElement,
      extractCleanSelectionFromRange,
      processContainer,
      processAtomicBlock,
      _getTransformedTextNodesCount: () => transformedTextNodes.size
    };
  }

  return {
    extractProseText,
    isEditableElement,
    createDomFixer,
    SHADOW_BIDI_CSS
  };
});
