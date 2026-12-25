'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createInputFixer, isPromptInputCandidate } = require('../src/core/input-fixer.js');

class FakeInputElement {
  constructor(tagName, attrs = {}, initialValue = '') {
    this.nodeType = 1;
    this.tagName = tagName.toUpperCase();
    this.attributes = new Map(Object.entries(attrs));
    this.parentElement = null;
    if (this.tagName === 'TEXTAREA' || this.tagName === 'INPUT') {
      this.value = initialValue;
    } else {
      this.textContent = initialValue;
    }
  }
  getAttribute(k) {
    return this.attributes.has(k) ? this.attributes.get(k) : null;
  }
  setAttribute(k, v) {
    this.attributes.set(k, String(v));
  }
  hasAttribute(k) {
    return this.attributes.has(k);
  }
  removeAttribute(k) {
    this.attributes.delete(k);
  }
}

class FakeDocument {
  constructor(elements = []) {
    this.listeners = new Map();
    this.elements = elements;
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) {
    if (this.listeners.has(type)) this.listeners.get(type).delete(fn);
  }
  dispatch(type, evt) {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const fn of set) fn(evt);
  }
  querySelectorAll() {
    return this.elements;
  }
}

test('isPromptInputCandidate accepts textareas, text inputs, and contenteditable while rejecting password/number', () => {
  assert.equal(isPromptInputCandidate(new FakeInputElement('textarea')), true);
  assert.equal(isPromptInputCandidate(new FakeInputElement('div', { contenteditable: 'true' })), true);
  assert.equal(isPromptInputCandidate(new FakeInputElement('div', { contenteditable: '' })), true);
  assert.equal(isPromptInputCandidate(new FakeInputElement('div', { contenteditable: 'false' })), false);
  assert.equal(isPromptInputCandidate(new FakeInputElement('input', { type: 'text' })), true);
  assert.equal(isPromptInputCandidate(new FakeInputElement('input', { type: 'password' })), false);
  assert.equal(isPromptInputCandidate(new FakeInputElement('input', { type: 'email' })), false);
});

test('input-fixer auto-detects direction without mutating value, respects IME composition, supports Ctrl+Shift+X, and reverts cleanly', () => {
  const ta = new FakeInputElement('textarea', {}, '');
  const proseMirror = new FakeInputElement('div', { contenteditable: 'true', dir: 'ltr' }, '');
  const innerP = new FakeInputElement('p', {}, '');
  innerP.parentElement = proseMirror;

  const doc = new FakeDocument([ta, proseMirror]);
  const inputFixer = createInputFixer({
    document: doc,
    autoDirEnabled: true,
    shortcutEnabled: true,
    debounceMs: 0
  });
  inputFixer.start();

  // 1. Typing mixed Arabic + raw markdown code sets dir="rtl" without touching .value
  const arabicPrompt = 'اشرح لي الأمر `npm install --save-dev @types/node` بالتفصيل';
  ta.value = arabicPrompt;
  doc.dispatch('input', { target: ta, isComposing: false });
  assert.equal(ta.getAttribute('dir'), 'rtl');
  assert.equal(ta.value, arabicPrompt);

  // 2. IME compositionstart prevents direction flicker until compositionend
  ta.value = 'Hello world English sentence';
  doc.dispatch('compositionstart', { target: ta });
  doc.dispatch('input', { target: ta, isComposing: true });
  assert.equal(ta.getAttribute('dir'), 'rtl'); // unchanged during composition

  doc.dispatch('compositionend', { target: ta });
  assert.equal(ta.getAttribute('dir'), 'ltr');

  // 3. Nested <p> inside ProseMirror updates outermost contenteditable root
  proseMirror.textContent = 'React هو مكتبة رائعة';
  doc.dispatch('input', { target: innerP, isComposing: false });
  assert.equal(proseMirror.getAttribute('dir'), 'rtl');
  assert.equal(proseMirror.getAttribute('data-bidi-input-orig-dir'), 'ltr');
  assert.equal(innerP.getAttribute('dir'), null);

  // 4. Ctrl+Shift+X manually flips & locks direction until cleared
  let prevented = false;
  doc.dispatch('keydown', {
    target: innerP,
    ctrlKey: true,
    shiftKey: true,
    altKey: false,
    key: 'X',
    preventDefault: () => { prevented = true; },
    stopPropagation: () => {}
  });
  assert.equal(prevented, true);
  assert.equal(proseMirror.getAttribute('dir'), 'ltr');
  assert.equal(proseMirror.getAttribute('data-bidi-input-locked'), 'ltr');

  // Typing more Arabic respects manual lock
  proseMirror.textContent = 'React هو مكتبة رائعة جداً';
  doc.dispatch('input', { target: innerP, isComposing: false });
  assert.equal(proseMirror.getAttribute('dir'), 'ltr');

  // Clearing the input unlocks it
  proseMirror.textContent = '';
  doc.dispatch('input', { target: innerP, isComposing: false });
  assert.equal(proseMirror.getAttribute('data-bidi-input-locked'), null);

  // 5. Revert restores original dir attributes cleanly
  inputFixer.revertAll();
  assert.equal(ta.getAttribute('dir'), null);
  assert.equal(proseMirror.getAttribute('dir'), 'ltr');
  assert.equal(proseMirror.getAttribute('data-bidi-input-dir'), null);
});
