'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

test('service-worker handles permissions.onAdded, serialized custom script registration, tab session modes, and commands', async () => {
  let storageData = {};
  let sessionData = {};
  const grantedOrigins = new Set(['http://localhost/*']);
  const registeredScripts = [];
  const injectedTabs = [];
  const tabMessages = [];

  globalThis.chrome = {
    storage: {
      sync: {
        async get(defaults) {
          return Object.assign({}, defaults, storageData);
        },
        async set(obj) {
          storageData = Object.assign({}, storageData, obj);
        }
      },
      session: {
        async get(key) {
          return { [key]: sessionData[key] };
        },
        async set(obj) {
          Object.assign(sessionData, obj);
        }
      }
    },
    permissions: {
      async getAll() {
        return { origins: Array.from(grantedOrigins) };
      }
    },
    scripting: {
      async unregisterContentScripts() {
        registeredScripts.length = 0;
      },
      async registerContentScripts(list) {
        registeredScripts.push(...list);
      },
      async insertCSS({ target }) {
        injectedTabs.push({ kind: 'css', tabId: target.tabId, allFrames: target.allFrames });
      },
      async executeScript({ target }) {
        injectedTabs.push({ kind: 'js', tabId: target.tabId, allFrames: target.allFrames });
      }
    },
    tabs: {
      async query(filter) {
        if (filter && filter.url === 'http://localhost/*') {
          return [{ id: 42, url: 'http://localhost:3000/chat' }];
        }
        return [{ id: 7, url: 'https://chatgpt.com/c/123' }];
      },
      async sendMessage(tabId, msg) {
        tabMessages.push({ tabId, msg });
        return { ok: true };
      }
    }
  };

  // Fresh require with mocked chrome global
  delete require.cache[require.resolve('../src/shared/ext-api.js')];
  delete require.cache[require.resolve('../src/background/service-worker.js')];
  const extApi = require('../src/shared/ext-api.js');
  const sw = require('../src/background/service-worker.js');

  // 1. permissions.onAdded persists origin, registers with allFrames: true, and injects matching tab
  await sw.handlePermissionsAdded({ origins: ['http://localhost/*', 'file:///*'] });
  const settings = await extApi.getSettings();
  assert.deepEqual(settings.customOrigins, ['http://localhost/*']);
  assert.equal(registeredScripts.length, 1);
  assert.equal(registeredScripts[0].allFrames, true);
  assert.ok(injectedTabs.some((t) => t.tabId === 42 && t.kind === 'js' && t.allFrames === true));

  // 2. Commands: cycle-direction-mode cycles tab 7 through auto -> rtl -> ltr -> auto
  await sw.handleCommand('cycle-direction-mode');
  assert.equal(await sw.getTabMode(7), 'rtl');
  await sw.handleCommand('cycle-direction-mode');
  assert.equal(await sw.getTabMode(7), 'ltr');
  await sw.handleCommand('cycle-direction-mode');
  assert.equal(await sw.getTabMode(7), 'auto');
  assert.equal(tabMessages.filter((m) => m.tabId === 7 && m.msg.type === 'TAB_MODE_UPDATED').length, 3);

  // 3. Command: toggle-site-active pauses & resumes chatgpt.com
  await sw.handleCommand('toggle-site-active');
  assert.deepEqual((await extApi.getSettings()).disabledHosts, ['chatgpt.com']);
  await sw.handleCommand('toggle-site-active');
  assert.deepEqual((await extApi.getSettings()).disabledHosts, []);

  // 4. permissions.onRemoved prunes revoked origin
  grantedOrigins.delete('http://localhost/*');
  await sw.handlePermissionsRemoved({ origins: ['http://localhost/*'] });
  assert.deepEqual((await extApi.getSettings()).customOrigins, []);
  assert.equal(registeredScripts.length, 0);

  delete globalThis.chrome;
});
