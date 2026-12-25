'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { extractProseText, createDomFixer } = require('../src/core/dom-fixer.js');

/**
 * Lightweight, zero-dependency DOM mock supporting selector matching, attributes,
 * parent/sibling links, text nodes, and simulated MutationObserver callbacks.
 */
class MockTextNode {
  constructor(value) {
    this.nodeType = 3;
    this.nodeValue = value;
    this.parentElement = null;
  }
}

class MockClassList {
  constructor(el) {
    this._el = el;
    this._set = new Set();
  }
  add(...names) {
    names.forEach((n) => n && this._set.add(n));
  }
  contains(name) {
    return this._set.has(name);
  }
}

class MockStyle {
  constructor() {
    this._props = new Map();
  }
  setProperty(name, val) {
    this._props.set(name, String(val));
  }
  getPropertyValue(name) {
    return this._props.get(name) || '';
  }
  removeProperty(name) {
    this._props.delete(name);
  }
}

class MockElement {
  constructor(tagName, attrs = {}, children = []) {
    this.nodeType = 1;
    this.tagName = tagName.toUpperCase();
    this.attributes = new Map();
    this.classList = new MockClassList(this);
    this.style = new MockStyle();
    this.childNodes = [];
    this.parentElement = null;
    this.isConnected = true;
    this.shadowRoot = null;
    this._computedStyle = null;

    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') {
        String(v)
          .split(/\s+/)
          .filter(Boolean)
          .forEach((c) => this.classList.add(c));
      }
      this.attributes.set(k, String(v));
    }

    for (const ch of children) {
      this.appendChild(ch);
    }
  }

  appendChild(child) {
    const node = typeof child === 'string' ? new MockTextNode(child) : child;
    node.parentElement = this;
    this.childNodes.push(node);
    return node;
  }

  get children() {
    return this.childNodes.filter((n) => n.nodeType === 1);
  }

  get previousElementSibling() {
    if (!this.parentElement) return null;
    const sibs = this.parentElement.children;
    const idx = sibs.indexOf(this);
    return idx > 0 ? sibs[idx - 1] : null;
  }

  get previousSibling() {
    if (!this.parentElement) return null;
    const nodes = this.parentElement.childNodes;
    const idx = nodes.indexOf(this);
    return idx > 0 ? nodes[idx - 1] : null;
  }

  get nextSibling() {
    if (!this.parentElement) return null;
    const nodes = this.parentElement.childNodes;
    const idx = nodes.indexOf(this);
    return idx !== -1 && idx + 1 < nodes.length ? nodes[idx + 1] : null;
  }

  remove() {
    if (!this.parentElement) return;
    const idx = this.parentElement.childNodes.indexOf(this);
    if (idx !== -1) this.parentElement.childNodes.splice(idx, 1);
    this.parentElement = null;
    this.isConnected = false;
  }

  get textContent() {
    return this.childNodes
      .map((n) => (n.nodeType === 3 ? n.nodeValue : n.textContent))
      .join('');
  }

  set textContent(val) {
    this.childNodes = [];
    if (val) this.appendChild(String(val));
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  setAttribute(name, val) {
    this.attributes.set(name, String(val));
  }

  hasAttribute(name) {
    return this.attributes.has(name);
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  matches(selectorList) {
    return selectorList
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .some((sel) => matchSimpleSelector(this, sel));
  }

  closest(selectorList) {
    let cur = this;
    while (cur) {
      if (cur.matches(selectorList)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelectorAll(selectorList) {
    const results = [];
    const walk = (node) => {
      for (const ch of node.children) {
        if (ch.matches(selectorList)) results.push(ch);
        walk(ch);
      }
    };
    walk(this);
    return results;
  }
}

function matchSimpleSelector(el, sel) {
  // Supports tag, .class, [attr], [attr="val"], [attr*="val"], :not([attr="val"]), and simple combinations
  if (sel === '*') return true;
  if (sel.includes(' ')) {
    const parts = sel.split(/\s+/);
    const last = parts[parts.length - 1];
    if (!matchSimpleSelector(el, last)) return false;
    const ancestorSel = parts.slice(0, -1).join(' ');
    return Boolean(el.parentElement && el.parentElement.closest(ancestorSel));
  }

  let rest = sel;
  const tagMatch = rest.match(/^[a-zA-Z0-9-]+/);
  if (tagMatch) {
    if (el.tagName !== tagMatch[0].toUpperCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }

  while (rest.length > 0) {
    if (rest[0] === '.') {
      const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
      if (!m || !el.classList.contains(m[1])) return false;
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '[') {
      const m = rest.match(/^\[([a-zA-Z0-9_-]+)(?:(\*?=)"([^"]*)")?\]/);
      if (!m) return false;
      const [, attr, op, val] = m;
      if (!el.hasAttribute(attr)) return false;
      const actual = el.getAttribute(attr);
      if (op === '=' && actual !== val) return false;
      if (op === '*=' && !actual.includes(val)) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith(':not(')) {
      const endParen = rest.indexOf(')');
      if (endParen === -1) return false;
      const inner = rest.slice(5, endParen);
      if (matchSimpleSelector(el, inner)) return false;
      rest = rest.slice(endParen + 1);
    } else {
      return false;
    }
  }
  return true;
}

class FakeMutationObserver {
  constructor(cb) {
    this.cb = cb;
    this.disconnected = false;
    FakeMutationObserver.instances.push(this);
  }
  observe(target, opts) {
    this.target = target;
    this.opts = opts;
  }
  disconnect() {
    this.disconnected = true;
  }
  trigger(records) {
    if (!this.disconnected) this.cb(records);
  }
}
FakeMutationObserver.instances = [];

function h(tag, attrs, children) {
  return new MockElement(tag, attrs, children);
}

function makeDoc(bodyChildren) {
  const body = h('body', {}, bodyChildren);
  return {
    body,
    documentElement: body,
    createElement: (tag) => h(tag)
  };
}

test('extractProseText excludes inline code, math, and nested lists/code blocks', () => {
  const li = h('li', {}, [
    h('p', {}, [
      'لتثبيت الحزمة شغّل ',
      h('code', {}, ['npm install @typescript-eslint/parser @typescript-eslint/eslint-plugin']),
      ' الآن.'
    ]),
    h('span', { class: 'katex' }, ['E = mc^2 + x_0']),
    h('pre', {}, [h('code', {}, ['const veryLongEnglishCodeBlock = true;'])]),
    h('ul', {}, [h('li', {}, ['Nested English sub item should not pollute outer li'])])
  ]);

  const prose = extractProseText(li, { skipNestedContainers: true });
  assert.equal(prose, 'لتثبيت الحزمة شغّل الآن.');
});

test('dom-fixer sets RTL on mixed Arabic paragraphs and isolates code, math, and raw URLs', () => {
  FakeMutationObserver.instances = [];
  const inlineCode = h('code', {}, ['npm install --save-dev @types/node']);
  const arabicCode = h('code', {}, ['مرحبا']);
  const mathSpan = h('span', { class: 'katex' }, ['f(x) = x^2']);
  const rawLink = h('a', { href: 'https://example.com/docs' }, ['https://example.com/docs']);
  const pArabic = h('p', {}, [
    'قم بتشغيل ',
    inlineCode,
    ' مع ',
    arabicCode,
    ' والمعادلة ',
    mathSpan,
    ' وراجع ',
    rawLink
  ]);
  const preBlock = h('pre', {}, [h('code', {}, ['function greet() { return "hello"; }'])]);
  const pEnglish = h('p', {}, ['The Arabic word مرحبا means hello in English.']);
  const pNeutral = h('p', {}, ['✅ 2026']);

  const msg = h('div', { class: 'markdown' }, [pArabic, pNeutral, preBlock, pEnglish]);
  const doc = makeDoc([msg]);

  const fixer = createDomFixer({
    document: doc,
    adapter: { containers: ['.markdown'] },
    MutationObserver: FakeMutationObserver,
    debounceMs: 0
  });

  fixer.start();

  assert.equal(pArabic.getAttribute('dir'), 'rtl');
  assert.equal(pArabic.getAttribute('data-bidi-dir'), 'rtl');
  assert.equal(pNeutral.getAttribute('dir'), 'rtl'); // inherited from previous sibling
  assert.equal(pEnglish.getAttribute('dir'), 'ltr');

  assert.equal(inlineCode.getAttribute('dir'), 'ltr');
  assert.equal(inlineCode.getAttribute('data-bidi-isolated'), 'ltr');

  // Pure Arabic inline code should not be forced LTR, only isolated
  assert.equal(arabicCode.getAttribute('data-bidi-isolated'), 'auto');
  assert.equal(arabicCode.getAttribute('dir'), null);

  assert.equal(preBlock.getAttribute('dir'), 'ltr');
  assert.equal(preBlock.getAttribute('data-bidi-isolated'), 'ltr');

  assert.equal(mathSpan.getAttribute('dir'), 'ltr');
  assert.equal(mathSpan.getAttribute('data-bidi-isolated'), 'ltr');

  assert.equal(rawLink.getAttribute('dir'), 'ltr');
  assert.equal(rawLink.getAttribute('data-bidi-isolated'), 'ltr');

  const stats = fixer.getStats();
  assert.equal(stats.rtlCount, 2);
  assert.equal(stats.ltrCount, 1);
  assert.ok(stats.isolatedCount >= 5);
});

test('dom-fixer handles list cohesion, table cohesion, and ChatGPT leaf div bubbles', () => {
  FakeMutationObserver.instances = [];
  const li1 = h('li', {}, [h('strong', {}, ['API Key']), ': المفتاح السري للمصادقة.']);
  const li2 = h('li', {}, [h('strong', {}, ['Docker']), ': تشغيل الحاوية في الخلفية.']);
  const ul = h('ul', {}, [li1, li2]);

  const th1 = h('th', {}, ['الأمر']);
  const th2 = h('th', {}, ['الوصف']);
  const td1 = h('td', {}, ['git commit -m "fix"']);
  const td2 = h('td', {}, ['حفظ التغييرات في المستودع']);
  const table = h('table', {}, [
    h('thead', {}, [h('tr', {}, [th1, th2])]),
    h('tbody', {}, [h('tr', {}, [td1, td2])])
  ]);

  const userBubble = h('div', { 'data-message-author-role': 'user' }, [
    h('div', { class: 'whitespace-pre-wrap' }, ['React هو مكتبة رائعة، كيف أبدأ؟'])
  ]);

  const doc = makeDoc([
    h('div', { class: 'markdown' }, [ul, table]),
    userBubble
  ]);

  const fixer = createDomFixer({
    document: doc,
    adapter: { containers: ['[data-message-author-role]', '.markdown'] },
    MutationObserver: FakeMutationObserver,
    debounceMs: 0
  });

  fixer.start();

  assert.equal(ul.getAttribute('dir'), 'rtl');
  assert.equal(li1.getAttribute('dir'), 'rtl');
  assert.equal(li2.getAttribute('dir'), 'rtl');

  assert.equal(table.getAttribute('dir'), 'rtl');
  assert.equal(th1.getAttribute('dir'), 'rtl');
  assert.equal(th2.getAttribute('dir'), 'rtl');
  assert.equal(td1.getAttribute('dir'), 'ltr'); // English command cell stays LTR!
  assert.equal(td2.getAttribute('dir'), 'rtl');

  assert.equal(userBubble.children[0].getAttribute('dir'), 'rtl');
});

test('dom-fixer handles live streaming updates and clean revert/restart cycle', () => {
  FakeMutationObserver.instances = [];
  const streamingP = h('p', { dir: 'auto' }, ['React']);
  const container = h('div', { class: 'markdown' }, [streamingP]);
  const doc = makeDoc([container]);

  const fixer = createDomFixer({
    document: doc,
    adapter: { containers: ['.markdown'] },
    MutationObserver: FakeMutationObserver,
    debounceMs: 0
  });

  fixer.start();
  assert.equal(streamingP.getAttribute('dir'), 'ltr');
  assert.equal(streamingP.getAttribute('data-bidi-orig-dir'), 'auto');

  // Simulate AI streaming Arabic tokens into the same <p>
  streamingP.childNodes[0].nodeValue = 'React هو مكتبة JavaScript لبناء واجهات المستخدم.';
  const activeObserver = FakeMutationObserver.instances[0];
  activeObserver.trigger([{ type: 'characterData', target: streamingP.childNodes[0] }]);

  assert.equal(streamingP.getAttribute('dir'), 'rtl');
  assert.equal(streamingP.getAttribute('data-bidi-dir'), 'rtl');

  // Revert must restore original dir="auto" and strip all data-bidi-* attributes
  fixer.revertAll();
  assert.equal(activeObserver.disconnected, true);
  assert.equal(streamingP.getAttribute('dir'), 'auto');
  assert.equal(streamingP.getAttribute('data-bidi-dir'), null);
  assert.equal(streamingP.getAttribute('data-bidi-orig-dir'), null);

  // Restarting after revert must re-attach a fresh observer and fix again
  fixer.start();
  assert.equal(FakeMutationObserver.instances.length, 2);
  assert.equal(streamingP.getAttribute('dir'), 'rtl');
});

test('dom-fixer fixes RTL arrows, isolates English inline quotes/bolds, skips code arrows, and reverts cleanly', () => {
  FakeMutationObserver.instances = [];
  const RLM = '\u200F';

  const labelStrong = h('strong', {}, ['فخ الـ Subset:']);
  const engQuoteEm = h('em', {}, ['"Every Machine Learning algorithm is a Deep Learning algorithm"']);
  const falseStrong = h('strong', {}, ['FALSE!']);
  const colonLabelStrong = h('strong', {}, ['API Key:']);

  const liTrap = h('li', {}, [
    labelStrong,
    ' لو سألك ',
    engQuoteEm,
    ' → ',
    falseStrong,
    ' العكس هو الصح: كل DL هو ML، وكل ML هو AI.'
  ]);
  const liSpam = h('li', {}, [
    'موديل Decision Tree أو SVM بيصنف إيميلات Spam → ML (وبالتالي هو AI، لكن مش DL).'
  ]);
  const liColon = h('li', {}, [colonLabelStrong, ' المفتاح السري للمصادقة.']);
  const preArrow = h('pre', {}, [h('code', {}, ['const fn = (x) => x -> y;'])]);
  const inlineCodeArrow = h('code', {}, ['a -> b']);
  const pWithCodeArrow = h('p', {}, ['العملية ', inlineCodeArrow, ' → النتيجة النهائية']);

  const doc = makeDoc([
    h('div', { class: 'markdown' }, [
      h('ul', {}, [liTrap, liSpam, liColon]),
      preArrow,
      pWithCodeArrow
    ])
  ]);

  const fixer = createDomFixer({
    document: doc,
    adapter: { containers: ['.markdown'] },
    MutationObserver: FakeMutationObserver,
    debounceMs: 0
  });

  fixer.start();

  // Directions & inline isolations
  assert.equal(liTrap.getAttribute('dir'), 'rtl');
  assert.equal(engQuoteEm.getAttribute('dir'), 'ltr');
  assert.equal(engQuoteEm.getAttribute('data-bidi-isolated'), 'ltr');
  assert.equal(falseStrong.getAttribute('dir'), 'ltr');
  assert.equal(falseStrong.getAttribute('data-bidi-isolated'), 'ltr');

  // Pure-English bold label ending with colon (e.g. "Von Neumann / Princeton Machine:", "API Key:")
  // isolates as LTR so internal slashes, ampersands, and parentheses never reverse
  assert.equal(colonLabelStrong.getAttribute('data-bidi-isolated'), 'ltr');
  assert.equal(colonLabelStrong.getAttribute('dir'), 'ltr');

  // Arrows in RTL prose nodes are mirrored + RLM-isolated
  assert.equal(liTrap.childNodes[3].nodeValue, ` ${RLM}←${RLM} `);
  assert.ok(liSpam.childNodes[0].nodeValue.includes(`Spam ${RLM}←${RLM} ML`));
  assert.equal(pWithCodeArrow.childNodes[2].nodeValue, ` ${RLM}←${RLM} النتيجة النهائية`);

  // Code block & inline code arrows are NEVER mutated!
  assert.equal(preArrow.childNodes[0].childNodes[0].nodeValue, 'const fn = (x) => x -> y;');
  assert.equal(inlineCodeArrow.childNodes[0].nodeValue, 'a -> b');

  // Revert restores EVERY text node back to its exact original string!
  fixer.revertAll();
  assert.equal(liTrap.childNodes[3].nodeValue, ' → ');
  assert.equal(
    liSpam.childNodes[0].nodeValue,
    'موديل Decision Tree أو SVM بيصنف إيميلات Spam → ML (وبالتالي هو AI، لكن مش DL).'
  );
  assert.equal(engQuoteEm.getAttribute('dir'), null);
  assert.equal(falseStrong.getAttribute('dir'), null);
});

test('dom-fixer flips standalone KaTeX flow arrows in RTL, unifies RTL lists, and keeps math tables RTL', () => {
  FakeMutationObserver.instances = [];
  const RLM = '\u200F';

  // Helper building realistic KaTeX DOM structure (<span class="katex"> with <annotation> + .katex-html)
  function katexSpan(tex, visibleGlyph) {
    return h('span', { class: 'katex' }, [
      h('span', { class: 'katex-mathml' }, [
        h('math', {}, [
          h('semantics', {}, [
            h('annotation', { encoding: 'application/x-tex' }, [tex])
          ])
        ])
      ]),
      h('span', { class: 'katex-html' }, [visibleGlyph])
    ]);
  }

  const arrowRight = katexSpan('\\rightarrow', '→');
  const arrowBi = katexSpan('\\longleftrightarrow', '↔');
  const fullFormula = katexSpan('z \\ge 0 \\implies +1', 'z ≥ 0 ⇒ +1');

  const liSpamKatex = h('li', {}, [
    'موديل ',
    h('strong', {}, ['Decision Tree']),
    ' أو ',
    h('strong', {}, ['SVM']),
    ' بيصنف إيميلات Spam ',
    arrowRight,
    ' ',
    h('strong', {}, ['ML']),
    ' (وبالتالي هو AI، لكن مش DL).'
  ]);

  const liDendrites = h('li', {}, [
    h('strong', {}, ['Dendrites']),
    ' (الشجيرات العصبية) ',
    arrowBi,
    ' الـ ',
    h('strong', {}, ['Inputs']),
    ' (',
    fullFormula,
    ').'
  ]);

  // Mixed Timeline list with 1 pure-English item among Arabic items
  const li1958 = h('li', {}, [h('strong', {}, ['1958:']), ' Perceptron (ظهور أول نموذج عصبي).']);
  const li1969 = h('li', {}, [h('strong', {}, ['1969:']), ' Perceptrons book — انتقاد الـ Perceptron (Perceptron criticized).']);
  const li1998Strong = h('strong', {}, ['Convolution Neural Networks (CNNs)']);
  const li1998 = h('li', {}, [h('strong', {}, ['1998:']), ' ', li1998Strong, ' for Handwritten Recognition (Yann LeCun).']);
  const timelineUl = h('ul', {}, [li1958, li1969, li1998]);

  // Pure English Quiz MCQ list (must stay 100% LTR)
  const qA = h('li', {}, [h('strong', {}, ['A)']), ' Every Deep Learning algorithm is also a Machine Learning algorithm.']);
  const qB = h('li', {}, [h('strong', {}, ['B)']), ' Artificial Intelligence includes logic and rules.']);
  const quizUl = h('ul', {}, [qA, qB]);

  // Master Formula Cheat Sheet table: 3 Arabic headers, Col 1 English, Col 2 KaTeX math, Col 3 Arabic
  const formulaTable = h('table', {}, [
    h('thead', {}, [
      h('tr', {}, [
        h('th', {}, ['المفهوم / القاعدة']),
        h('th', {}, ['الصيغة الرياضية / العلاقة']),
        h('th', {}, ['إمتى وإزاي نستخدمها؟'])
      ])
    ]),
    h('tbody', {}, [
      h('tr', {}, [
        h('td', {}, [h('strong', {}, ['AI / ML / DL Hierarchy'])]),
        h('td', {}, [katexSpan('\\text{DL} \\subset \\text{ML} \\subset \\text{AI}', 'DL ⊂ ML ⊂ AI')]),
        h('td', {}, ['للتمييز النظري في أسئلة الـ True/False والـ MCQs.'])
      ]),
      h('tr', {}, [
        h('td', {}, [h('strong', {}, ['Perceptron Output (Standard)'])]),
        h('td', {}, [katexSpan('y = \\text{sign}(w x + b)', 'y = sign(wx + b)')]),
        h('td', {}, ['لحساب الـ output بتاع الـ Perceptron لما الـ bias معطى منفصل.'])
      ]),
      h('tr', {}, [
        h('td', {}, [h('strong', {}, ['Zero-Index Bias Trick'])]),
        h('td', {}, [katexSpan('x_0 = 1, w_0 = b', 'x0 = 1, w0 = b')]),
        h('td', {}, ['لدمج الـ bias جوه الـ summation وتبسيط الحسابات.'])
      ])
    ])
  ]);

  const doc = makeDoc([
    h('div', { class: 'markdown' }, [
      h('ul', {}, [liSpamKatex, liDendrites]),
      timelineUl,
      formulaTable,
      quizUl
    ])
  ]);

  const fixer = createDomFixer({
    document: doc,
    adapter: { containers: ['.markdown'] },
    MutationObserver: FakeMutationObserver,
    debounceMs: 0
  });

  fixer.start();

  // Standalone KaTeX right arrow gets flipped + adjacent text anchored with RLM
  assert.equal(arrowRight.getAttribute('data-bidi-rtl-arrow'), 'flip');
  assert.equal(liSpamKatex.childNodes[4].nodeValue.endsWith(RLM), true);
  assert.equal(liSpamKatex.childNodes[6].nodeValue.startsWith(RLM), true);

  // Bidirectional KaTeX arrow gets 'keep' (NOT flipped) + adjacent RLM anchors
  assert.equal(arrowBi.getAttribute('data-bidi-rtl-arrow'), 'keep');
  assert.equal(liDendrites.childNodes[1].nodeValue.endsWith(RLM), true);

  // Real equation containing \implies is NOT treated as a standalone flow arrow
  assert.equal(fullFormula.getAttribute('data-bidi-rtl-arrow'), null);

  // Timeline list unified as RTL; pure-English 1998 bullet uses plaintext LTR mode on right bullet
  assert.equal(timelineUl.getAttribute('dir'), 'rtl');
  assert.equal(li1958.getAttribute('dir'), 'rtl');
  assert.equal(li1969.getAttribute('dir'), 'rtl');
  assert.equal(li1998.getAttribute('dir'), 'rtl');
  assert.equal(li1998.getAttribute('data-bidi-rtl-list-ltr-item'), 'true');
  assert.equal(li1998Strong.getAttribute('data-bidi-isolated'), null);

  // Pure English Quiz list remains 100% LTR
  assert.equal(quizUl.getAttribute('dir'), 'ltr');
  assert.equal(qA.getAttribute('dir'), 'ltr');
  assert.equal(qB.getAttribute('dir'), 'ltr');

  // Master Formula Cheat Sheet table stays RTL (not outvoted by neutral math cells!)
  assert.equal(formulaTable.getAttribute('dir'), 'rtl');

  // Clean revert removes data-bidi-rtl-arrow and restores sibling text nodes
  fixer.revertAll();
  assert.equal(arrowRight.getAttribute('data-bidi-rtl-arrow'), null);
  assert.equal(liSpamKatex.childNodes[4].nodeValue, ' بيصنف إيميلات Spam ');
  assert.equal(liSpamKatex.childNodes[6].nodeValue, ' ');
});

test('dom-fixer Phase 1+2 fixes: fresh streaming original snapshot, list LTR reversal, clean copy, overrides, editable guard, Shadow DOM adoptedStyleSheets', () => {
  FakeMutationObserver.instances = [];

  // 1. Streaming overwrite must NOT truncate text on revertAll()
  const pStream = h('p', {}, ['بيصنف إيميلات Spam → ML']);
  const plainEditable = h('div', { contenteditable: 'plaintext-only' }, [
    h('p', {}, ['نص داخل محرر قابل للتعديل لا يجب لمسه'])
  ]);
  const bareEditable = h('div', { contenteditable: '' }, [
    h('p', {}, ['نص داخل محرر آخر'])
  ]);

  // 2. List that starts RTL and tips back to LTR during streaming
  const liAr = h('li', {}, ['ملاحظة عربية أولى']);
  const liEn1 = h('li', {}, ['First English item']);
  const dynamicUl = h('ul', {}, [liAr, liEn1]);
  dynamicUl._computedStyle = { paddingLeft: '28px', paddingRight: '0px' };

  const bq = h('blockquote', {}, [h('p', {}, ['ملاحظة مهمة جداً في الاقتباس'])]);
  bq._computedStyle = {
    borderLeftWidth: '4px',
    borderLeftStyle: 'solid',
    borderLeftColor: 'rgb(56, 189, 248)',
    borderRightWidth: '0px',
    paddingLeft: '16px'
  };

  // 3. Shadow DOM host with adoptedStyleSheets (real ShadowRoot wraps child container elements)
  const shadowP = h('p', {}, ['React هو مكتبة رائعة داخل Shadow DOM']);
  const shadowContainer = h('div', { class: 'markdown' }, [shadowP]);
  const shadowRoot = h('div', {}, [shadowContainer]);
  shadowRoot.adoptedStyleSheets = [];
  const shadowHost = h('div', {}, []);
  shadowHost.shadowRoot = shadowRoot;

  // 4. Per-message override & Force RTL preserving code block LTR
  const preInForced = h('pre', {}, [h('code', {}, ['const x = 1;'])]);
  const pEnglishInMsg = h('p', {}, ['Hello world from English message.']);
  const msgOverrideBox = h('div', { class: 'markdown' }, [pEnglishInMsg, preInForced]);

  const doc = makeDoc([
    h('div', { class: 'markdown' }, [pStream, dynamicUl, bq, plainEditable, bareEditable]),
    shadowHost,
    msgOverrideBox
  ]);

  class FakeCSSStyleSheet {
    replaceSync(css) {
      this.cssText = css;
    }
  }

  const fakeWin = {
    CSSStyleSheet: FakeCSSStyleSheet,
    getComputedStyle: (el) => el._computedStyle || {}
  };

  const fixer = createDomFixer({
    document: doc,
    window: fakeWin,
    adapter: { containers: ['.markdown'], traverseShadowDom: true },
    MutationObserver: FakeMutationObserver,
    debounceMs: 0
  });

  fixer.start();

  // Streaming overwrite test
  const fullStreamed = 'بيصنف إيميلات Spam → ML (وبالتالي هو AI، لكن مش DL).';
  pStream.childNodes[0].nodeValue = fullStreamed;
  FakeMutationObserver.instances[0].trigger([{ type: 'characterData', target: pStream.childNodes[0] }]);
  assert.ok(pStream.childNodes[0].nodeValue.includes('\u200F←\u200F'));

  // Clean copy extraction restores original → without mutating live DOM
  assert.equal(fixer.extractCleanTextFromElement(pStream), fullStreamed);
  const singleNodeRange = {
    commonAncestorContainer: pStream.childNodes[0],
    startContainer: pStream.childNodes[0],
    endContainer: pStream.childNodes[0],
    startOffset: 0,
    endOffset: pStream.childNodes[0].nodeValue.length
  };
  const rangeRes = fixer.extractCleanSelectionFromRange(singleNodeRange);
  assert.equal(rangeRes.text, fullStreamed);

  // Contenteditable plaintext-only and bare contenteditable were NOT touched
  assert.equal(plainEditable.children[0].getAttribute('dir'), null);
  assert.equal(bareEditable.children[0].getAttribute('dir'), null);

  // Physical padding & border CSS vars captured
  assert.equal(dynamicUl.getAttribute('data-bidi-flip-pad'), 'true');
  assert.equal(dynamicUl.style.getPropertyValue('--bidi-orig-list-pl'), '28px');
  assert.equal(bq.getAttribute('data-bidi-flip-border'), 'true');
  assert.equal(bq.style.getPropertyValue('--bidi-orig-bl-color'), 'rgb(56, 189, 248)');

  // Shadow DOM adoptedStyleSheets used and shadow paragraph fixed
  assert.equal(shadowRoot.adoptedStyleSheets.length, 1);
  assert.equal(shadowP.getAttribute('dir'), 'rtl');

  // Dynamic list tips from RTL (1 ar, 1 en) -> LTR (1 ar, 3 en): liEn1 must flip cleanly back to ltr!
  assert.equal(liEn1.getAttribute('dir'), 'rtl');
  assert.equal(liEn1.getAttribute('data-bidi-rtl-list-ltr-item'), 'true');
  const liEn2 = h('li', {}, ['Second English item']);
  const liEn3 = h('li', {}, ['Third English item']);
  dynamicUl.appendChild(liEn2);
  dynamicUl.appendChild(liEn3);
  FakeMutationObserver.instances[0].trigger([{ type: 'childList', target: dynamicUl, addedNodes: [liEn2, liEn3] }]);
  assert.equal(dynamicUl.getAttribute('dir'), 'ltr');
  assert.equal(liEn1.getAttribute('dir'), 'ltr');
  assert.equal(liEn1.getAttribute('data-bidi-rtl-list-ltr-item'), null);

  // Global Force RTL & per-message override keep <pre> LTR!
  fixer.setMode('rtl');
  assert.equal(pEnglishInMsg.getAttribute('dir'), 'rtl');
  assert.equal(preInForced.getAttribute('dir'), 'ltr');
  assert.equal(preInForced.getAttribute('data-bidi-isolated'), 'ltr');

  // Per-message LTR override wins over global Force RTL!
  fixer.setMessageOverride(msgOverrideBox, 'ltr');
  assert.equal(pEnglishInMsg.getAttribute('dir'), 'ltr');

  // Revert restores full streamed text (NOT truncated to initial string!) and removes adopted sheet
  fixer.revertAll();
  assert.equal(pStream.childNodes[0].nodeValue, fullStreamed);
  assert.equal(shadowRoot.adoptedStyleSheets.length, 0);
  assert.equal(dynamicUl.style.getPropertyValue('--bidi-orig-list-pl'), '');
});

test('dom-fixer processes nested <ul>/<p> streamed inside an existing <li> (ChatGPT nested list streaming)', () => {
  FakeMutationObserver.instances = [];
  const outerLi = h('li', {}, [h('p', {}, ['الخطوة الأولى: الإعداد'])]);
  const outerUl = h('ul', {}, [outerLi]);
  const markdown = h('div', { class: 'markdown' }, [outerUl]);
  const doc = makeDoc([markdown]);

  const fixer = createDomFixer({
    document: doc,
    adapter: { containers: ['.markdown'] },
    MutationObserver: FakeMutationObserver,
    debounceMs: 0
  });
  fixer.start();
  assert.equal(outerLi.getAttribute('dir'), 'rtl');

  // Simulate ChatGPT streaming a nested <ul><li><p>...</p></li></ul> inside outerLi
  const nestedP = h('p', {}, ['React هو مكتبة JavaScript لبناء الواجهات.']);
  const nestedLi = h('li', {}, [nestedP]);
  const nestedUl = h('ul', {}, [nestedLi]);
  outerLi.appendChild(nestedUl);

  FakeMutationObserver.instances[0].trigger([
    { type: 'childList', target: outerLi, addedNodes: [nestedUl] }
  ]);

  assert.equal(nestedUl.getAttribute('dir'), 'rtl');
  assert.equal(nestedLi.getAttribute('dir'), 'rtl');
  assert.equal(nestedP.getAttribute('dir'), 'rtl');
});
