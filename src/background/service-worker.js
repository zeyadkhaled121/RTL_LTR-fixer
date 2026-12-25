/**
 * Cross-browser Manifest V3 background worker / event page for Arabic English LTR RTL fixer.
 * - Serializes dynamic content-script registration for user-enabled custom sites.
 * - Handles permissions.onAdded so custom-site approval completes cleanly even if the popup closes.
 * - Owns per-tab session direction overrides (safe across Chrome TRUSTED_CONTEXTS & Firefox).
 * - Dispatches MV3 keyboard commands and relays SPA URL transitions via tabs.onUpdated.
 */
if (typeof importScripts === 'function') {
  importScripts('../shared/ext-api.js');
}

(function (root, factory) {
  const extApi =
    typeof module === 'object' && module.exports
      ? require('../shared/ext-api.js')
      : root.ArabicEnglishLtrRtlFixer;
  const controller = factory(extApi);
  if (typeof module === 'object' && module.exports) {
    module.exports = controller;
  } else {
    root.ArabicEnglishLtrRtlFixer = Object.assign(root.ArabicEnglishLtrRtlFixer || {}, {
      backgroundController: controller
    });
    controller.init();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (ns) {
  'use strict';

  function createBackgroundController(apiNs) {
    const ext = apiNs && apiNs.ext;
    const {
      CUSTOM_SCRIPT_ID,
      SESSION_TAB_MODES_KEY,
      CONTENT_CSS_FILES,
      CONTENT_JS_FILES,
      getSettings,
      saveSettings,
      extractHostname,
      isValidMode
    } = apiNs;

    // Promise queue prevents interleaved unregister/register races
    let syncQueue = Promise.resolve();
    const memoryTabModes = new Map();

    async function loadTabModesMap() {
      if (ext && ext.storage && ext.storage.session) {
        try {
          const data = await ext.storage.session.get(SESSION_TAB_MODES_KEY);
          const stored = data && data[SESSION_TAB_MODES_KEY];
          if (stored && typeof stored === 'object') {
            return Object.assign({}, stored);
          }
        } catch (_err) {
          // Fall back to in-memory map
        }
      }
      const obj = {};
      memoryTabModes.forEach((v, k) => {
        obj[String(k)] = v;
      });
      return obj;
    }

    async function saveTabModesMap(mapObj) {
      memoryTabModes.clear();
      Object.keys(mapObj).forEach((k) => {
        memoryTabModes.set(String(k), mapObj[k]);
      });
      if (ext && ext.storage && ext.storage.session) {
        try {
          await ext.storage.session.set({ [SESSION_TAB_MODES_KEY]: mapObj });
        } catch (_err) {
          // Ignore session storage errors
        }
      }
    }

    async function getTabMode(tabId) {
      if (typeof tabId !== 'number') return 'auto';
      const mapObj = await loadTabModesMap();
      const val = mapObj[String(tabId)];
      return isValidMode(val) ? val : 'auto';
    }

    async function setTabMode(tabId, mode) {
      if (typeof tabId !== 'number') return 'auto';
      const normalized = isValidMode(mode) ? mode : 'auto';
      const mapObj = await loadTabModesMap();
      if (normalized === 'auto') {
        delete mapObj[String(tabId)];
      } else {
        mapObj[String(tabId)] = normalized;
      }
      await saveTabModesMap(mapObj);

      if (ext && ext.tabs && typeof ext.tabs.sendMessage === 'function') {
        try {
          await ext.tabs.sendMessage(tabId, { type: 'TAB_MODE_UPDATED', mode: normalized });
        } catch (_err) {
          // Tab may not have content script attached yet
        }
      }
      return normalized;
    }

    async function getGrantedOriginsSet() {
      if (!ext || !ext.permissions) return new Set();
      try {
        const perms = await ext.permissions.getAll();
        return new Set(Array.isArray(perms.origins) ? perms.origins : []);
      } catch (_err) {
        return new Set();
      }
    }

    function syncCustomSiteScripts() {
      const task = syncQueue.then(async () => {
        if (!ext || !ext.scripting) return;

        const settings = await getSettings();
        const granted = await getGrantedOriginsSet();
        const validOrigins = settings.customOrigins.filter((origin) => granted.has(origin));

        try {
          await ext.scripting.unregisterContentScripts({ ids: [CUSTOM_SCRIPT_ID] });
        } catch (_err) {
          // Not registered yet; safe to ignore
        }

        if (validOrigins.length === 0) return;

        try {
          await ext.scripting.registerContentScripts([
            {
              id: CUSTOM_SCRIPT_ID,
              matches: validOrigins,
              css: Array.from(CONTENT_CSS_FILES),
              js: Array.from(CONTENT_JS_FILES),
              runAt: 'document_idle',
              allFrames: true,
              persistAcrossSessions: true
            }
          ]);
        } catch (err) {
          console.warn('[Arabic English LTR RTL fixer] Failed to register custom site scripts:', err);
        }
      });
      syncQueue = task.catch(() => {});
      return task;
    }

    async function injectIntoTab(tabId) {
      if (!ext || !ext.scripting || typeof tabId !== 'number') return { ok: false };
      try {
        await ext.scripting.insertCSS({
          target: { tabId, allFrames: true },
          files: Array.from(CONTENT_CSS_FILES)
        });
        await ext.scripting.executeScript({
          target: { tabId, allFrames: true },
          files: Array.from(CONTENT_JS_FILES)
        });
        return { ok: true };
      } catch (err) {
        // Fallback to top-frame only if a sandboxed subframe rejects injection
        try {
          await ext.scripting.insertCSS({
            target: { tabId },
            files: Array.from(CONTENT_CSS_FILES)
          });
          await ext.scripting.executeScript({
            target: { tabId },
            files: Array.from(CONTENT_JS_FILES)
          });
          return { ok: true };
        } catch (err2) {
          console.warn('[Arabic English LTR RTL fixer] Failed to inject into tab:', err2);
          return { ok: false, error: String(err2 && err2.message ? err2.message : err2) };
        }
      }
    }

    async function handlePermissionsAdded(added) {
      if (!added || !Array.isArray(added.origins) || added.origins.length === 0) return;
      const httpOrigins = added.origins.filter(
        (o) => typeof o === 'string' && (o.startsWith('http://') || o.startsWith('https://'))
      );
      if (httpOrigins.length === 0) return;

      await saveSettings((current) => {
        const nextOrigins = Array.from(new Set(current.customOrigins.concat(httpOrigins)));
        const addedHosts = new Set(httpOrigins.map(extractHostname).filter(Boolean));
        const nextDisabled = current.disabledHosts.filter((h) => !addedHosts.has(h));
        return {
          enabled: true,
          customOrigins: nextOrigins,
          disabledHosts: nextDisabled
        };
      });

      await syncCustomSiteScripts();

      // Inject immediately into tabs matching each newly granted origin
      if (ext && ext.tabs && typeof ext.tabs.query === 'function') {
        for (let i = 0; i < httpOrigins.length; i++) {
          try {
            const matchingTabs = await ext.tabs.query({ url: httpOrigins[i] });
            for (let t = 0; t < matchingTabs.length; t++) {
              if (typeof matchingTabs[t].id === 'number') {
                await injectIntoTab(matchingTabs[t].id);
              }
            }
          } catch (_err) {
            // Ignore tabs query errors on restricted URLs
          }
        }
      }
    }

    async function handlePermissionsRemoved(removed) {
      if (!removed || !Array.isArray(removed.origins) || removed.origins.length === 0) return;
      const removedSet = new Set(removed.origins);
      await saveSettings((current) => ({
        customOrigins: current.customOrigins.filter((o) => !removedSet.has(o))
      }));
      await syncCustomSiteScripts();
    }

    async function handleCommand(command) {
      if (!ext || !ext.tabs) return;
      let tab = null;
      try {
        const tabs = await ext.tabs.query({ active: true, currentWindow: true });
        tab = tabs && tabs[0] ? tabs[0] : null;
      } catch (_err) {
        return;
      }
      if (!tab || typeof tab.id !== 'number') return;

      if (command === 'toggle-site-active') {
        const host = extractHostname(tab.url || '');
        if (!host) return;
        await saveSettings((current) => {
          const set = new Set(current.disabledHosts);
          if (set.has(host)) set.delete(host);
          else set.add(host);
          return { disabledHosts: Array.from(set) };
        });
        return;
      }

      if (command === 'cycle-direction-mode') {
        const currentTabMode = await getTabMode(tab.id);
        const order = ['auto', 'rtl', 'ltr'];
        const nextMode = order[(order.indexOf(currentTabMode) + 1) % order.length];
        await setTabMode(tab.id, nextMode);
      }
    }

    function init() {
      if (!ext) return;

      if (ext.runtime && ext.runtime.onInstalled) {
        ext.runtime.onInstalled.addListener(() => {
          syncCustomSiteScripts();
        });
      }

      if (ext.runtime && ext.runtime.onStartup) {
        ext.runtime.onStartup.addListener(() => {
          syncCustomSiteScripts();
        });
      }

      if (ext.storage && ext.storage.onChanged) {
        ext.storage.onChanged.addListener((changes) => {
          if (changes && Object.prototype.hasOwnProperty.call(changes, 'customOrigins')) {
            syncCustomSiteScripts();
          }
        });
      }

      if (ext.permissions && ext.permissions.onAdded) {
        ext.permissions.onAdded.addListener((added) => {
          handlePermissionsAdded(added);
        });
      }

      if (ext.permissions && ext.permissions.onRemoved) {
        ext.permissions.onRemoved.addListener((removed) => {
          handlePermissionsRemoved(removed);
        });
      }

      if (ext.commands && ext.commands.onCommand) {
        ext.commands.onCommand.addListener((command) => {
          handleCommand(command);
        });
      }

      if (ext.tabs && ext.tabs.onRemoved) {
        ext.tabs.onRemoved.addListener(async (tabId) => {
          const mapObj = await loadTabModesMap();
          if (Object.prototype.hasOwnProperty.call(mapObj, String(tabId))) {
            delete mapObj[String(tabId)];
            await saveTabModesMap(mapObj);
          }
        });
      }

      // Relay SPA URL changes (e.g. x.com/home -> x.com/i/grok) reliably without polling
      if (ext.tabs && ext.tabs.onUpdated) {
        ext.tabs.onUpdated.addListener((tabId, changeInfo) => {
          if (changeInfo && changeInfo.url && ext.tabs.sendMessage) {
            ext.tabs.sendMessage(tabId, { type: 'ROUTE_CHANGED', url: changeInfo.url }).catch(() => {});
          }
        });
      }

      if (ext.runtime && ext.runtime.onMessage) {
        ext.runtime.onMessage.addListener((message, sender, sendResponse) => {
          if (!message || typeof message !== 'object') return false;

          if (message.type === 'SYNC_CUSTOM_SCRIPTS') {
            syncCustomSiteScripts()
              .then(() => sendResponse({ ok: true }))
              .catch((err) => sendResponse({ ok: false, error: String(err) }));
            return true;
          }

          if (message.type === 'INJECT_TAB') {
            injectIntoTab(message.tabId)
              .then((res) => sendResponse(res))
              .catch((err) => sendResponse({ ok: false, error: String(err) }));
            return true;
          }

          if (message.type === 'GET_TAB_MODE') {
            const targetTabId = typeof message.tabId === 'number'
              ? message.tabId
              : (sender && sender.tab ? sender.tab.id : null);
            getTabMode(targetTabId)
              .then((mode) => sendResponse({ ok: true, mode }))
              .catch(() => sendResponse({ ok: true, mode: 'auto' }));
            return true;
          }

          if (message.type === 'SET_TAB_MODE') {
            const targetTabId = typeof message.tabId === 'number'
              ? message.tabId
              : (sender && sender.tab ? sender.tab.id : null);
            setTabMode(targetTabId, message.mode)
              .then((mode) => sendResponse({ ok: true, mode }))
              .catch((err) => sendResponse({ ok: false, error: String(err) }));
            return true;
          }

          return false;
        });
      }
    }

    return {
      init,
      syncCustomSiteScripts,
      injectIntoTab,
      handlePermissionsAdded,
      handlePermissionsRemoved,
      handleCommand,
      getTabMode,
      setTabMode
    };
  }

  return createBackgroundController(ns);
});
