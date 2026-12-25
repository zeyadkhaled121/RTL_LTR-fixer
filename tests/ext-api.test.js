'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const extApi = require('../src/shared/ext-api.js');
const i18n = require('../src/shared/i18n.js');

test('saveSettings serializes concurrent writes and prevents split-brain sync/local fallback', async () => {
  let syncStore = {};
  let localStore = {};
  let failSync = false;

  globalThis.chrome = {
    storage: {
      sync: {
        async get(defaults) {
          if (failSync) throw new Error('sync quota error');
          return Object.assign({}, defaults, syncStore);
        },
        async set(obj) {
          if (failSync) throw new Error('sync quota error');
          // Slight async delay to expose race conditions if unserialized
          await new Promise((r) => setTimeout(r, 10));
          syncStore = Object.assign({}, syncStore, obj);
        }
      },
      local: {
        async get(defaults) {
          return Object.assign({}, defaults, localStore);
        },
        async set(obj) {
          localStore = Object.assign({}, localStore, obj);
        }
      }
    }
  };

  extApi.resetStorageStateForTests();

  // Fire two concurrent functional updates; serialization guarantees neither clobbers the other
  await Promise.all([
    extApi.saveSettings((cur) => ({
      disabledHosts: cur.disabledHosts.concat(['claude.ai'])
    })),
    extApi.saveSettings((cur) => ({
      disabledHosts: cur.disabledHosts.concat(['chatgpt.com'])
    }))
  ]);

  const merged = await extApi.getSettings();
  assert.deepEqual(merged.disabledHosts.sort(), ['chatgpt.com', 'claude.ai']);

  // Simulate sync failure on set -> sticky fallback to local -> getSettings must read from local (not stale sync!)
  failSync = true;
  await extApi.saveSettings({ typographyEnabled: true, arabicFontScale: 1.12 });
  failSync = false; // Even if sync later succeeds without throwing, sticky local keeps consistent reads!

  const afterFallback = await extApi.getSettings();
  assert.equal(afterFallback.typographyEnabled, true);
  assert.equal(afterFallback.arabicFontScale, 1.12);

  delete globalThis.chrome;
  extApi.resetStorageStateForTests();
});

test('sanitizeSettings validates v2 fields and i18n translates EN and AR cleanly', () => {
  const s = extApi.sanitizeSettings({
    siteModes: { 'ChatGPT.com': 'rtl', 'bad.com': 'invalid', 'auto.com': 'auto' },
    arabicFontScale: 99,
    fontPreset: 'unknown',
    uiLang: 'ar'
  });

  assert.deepEqual(s.siteModes, { 'chatgpt.com': 'rtl' });
  assert.equal(s.arabicFontScale, extApi.DEFAULT_SETTINGS.arabicFontScale);
  assert.equal(s.fontPreset, extApi.DEFAULT_SETTINGS.fontPreset);
  assert.equal(s.uiLang, 'ar');

  assert.equal(i18n.t('builtinActive', 'en', { name: 'ChatGPT' }), 'ChatGPT · Active');
  assert.equal(i18n.t('builtinActive', 'ar', { name: 'ChatGPT' }), 'ChatGPT · نشط');

  const fakeDoc = {
    documentElement: { lang: '', dir: '' },
    querySelectorAll: () => []
  };
  const resolved = i18n.applyI18nToDocument(fakeDoc, 'ar');
  assert.equal(resolved, 'ar');
  assert.equal(fakeDoc.documentElement.dir, 'rtl');
  assert.equal(fakeDoc.documentElement.lang, 'ar');
});
