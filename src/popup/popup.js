/**
 * Popup controller for Arabic English LTR RTL fixer v2.
 * - Uses { frameId: 0 } when messaging content scripts so subframes never clobber top-frame stats.
 * - Awaits real storage / background replies (no arbitrary setTimeout polling).
 * - Supports bilingual EN/AR UI, Auto/RTL/LTR overrides (site or tab scope), quick toggles,
 *   and on-demand custom site permissions with Firefox user-gesture compliance.
 */
(function () {
  'use strict';

  const ns = globalThis.ArabicEnglishLtrRtlFixer;
  if (!ns || !ns.ext) return;

  const {
    ext,
    getSettings,
    saveSettings,
    toOriginMatchPattern,
    extractHostname,
    findBuiltinSite,
    isPathActiveForSite,
    t,
    applyI18nToDocument
  } = ns;

  const els = {
    openOptionsBtn: document.getElementById('openOptionsBtn'),
    globalToggle: document.getElementById('globalToggle'),
    onboardingBanner: document.getElementById('onboardingBanner'),
    dismissTipBtn: document.getElementById('dismissTipBtn'),
    siteHost: document.getElementById('siteHost'),
    siteBadge: document.getElementById('siteBadge'),
    siteToggleWrap: document.getElementById('siteToggleWrap'),
    siteToggle: document.getElementById('siteToggle'),
    siteHint: document.getElementById('siteHint'),
    modeBlock: document.getElementById('modeBlock'),
    modeScopeSelect: document.getElementById('modeScopeSelect'),
    modeButtons: Array.from(document.querySelectorAll('.seg-btn[data-mode]')),
    statsRow: document.getElementById('statsRow'),
    rtlCount: document.getElementById('rtlCount'),
    ltrCount: document.getElementById('ltrCount'),
    isoCount: document.getElementById('isoCount'),
    enableCustomBtn: document.getElementById('enableCustomBtn'),
    rescanBtn: document.getElementById('rescanBtn'),
    removeCurrentCustomBtn: document.getElementById('removeCurrentCustomBtn'),
    quickPromptToggle: document.getElementById('quickPromptToggle'),
    quickCleanCopyToggle: document.getElementById('quickCleanCopyToggle'),
    quickTypoToggle: document.getElementById('quickTypoToggle'),
    customCount: document.getElementById('customCount'),
    emptyCustomNote: document.getElementById('emptyCustomNote'),
    customList: document.getElementById('customList')
  };

  let activeTab = null;
  let currentUrl = null;
  let currentHostname = null;
  let currentOriginPattern = null;
  let currentSettings = null;
  let currentTabMode = 'auto';

  function tr(key, params) {
    return t(key, currentSettings ? currentSettings.uiLang : 'auto', params);
  }

  function show(el, visible) {
    if (!el) return;
    el.classList.toggle('hidden', !visible);
  }

  function setBadge(text, variant) {
    els.siteBadge.textContent = text;
    els.siteBadge.className = 'pill' + (variant ? ' ' + variant : '');
  }

  async function queryActiveTab() {
    try {
      const tabs = await ext.tabs.query({ active: true, currentWindow: true });
      return tabs && tabs[0] ? tabs[0] : null;
    } catch (_err) {
      return null;
    }
  }

  async function sendToTopFrame(tabId, message) {
    if (typeof tabId !== 'number') return null;
    try {
      return await ext.tabs.sendMessage(tabId, message, { frameId: 0 });
    } catch (_err) {
      return null;
    }
  }

  async function fetchTabMode(tabId) {
    if (typeof tabId !== 'number') return 'auto';
    try {
      const resp = await ext.runtime.sendMessage({ type: 'GET_TAB_MODE', tabId });
      return resp && resp.ok && resp.mode ? resp.mode : 'auto';
    } catch (_err) {
      return 'auto';
    }
  }

  function renderStats(stats) {
    if (!stats) {
      show(els.statsRow, false);
      return;
    }
    els.rtlCount.textContent = String(stats.rtlCount || 0);
    els.ltrCount.textContent = String(stats.ltrCount || 0);
    els.isoCount.textContent = String(stats.isolatedCount || 0);
    show(els.statsRow, true);
  }

  function syncModeButtons() {
    const scope = els.modeScopeSelect.value;
    const activeMode =
      scope === 'tab'
        ? currentTabMode
        : ((currentSettings && currentHostname && currentSettings.siteModes[currentHostname]) || 'auto');

    els.modeButtons.forEach((btn) => {
      const isMatch = btn.getAttribute('data-mode') === activeMode;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
    });
  }

  function renderCustomList(settings) {
    const origins = settings.customOrigins || [];
    els.customCount.textContent = String(origins.length);
    els.customList.innerHTML = '';

    if (origins.length === 0) {
      show(els.emptyCustomNote, true);
      show(els.customList, false);
      return;
    }

    show(els.emptyCustomNote, false);
    show(els.customList, true);

    origins.forEach((origin) => {
      const li = document.createElement('li');
      li.className = 'custom-item';

      const span = document.createElement('span');
      span.className = 'custom-item-host';
      const hostLabel = extractHostname(origin) || origin;
      span.textContent = hostLabel;
      span.title = origin;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'remove-btn';
      btn.textContent = '×';
      const removeLabel = tr('removeSiteTitle', { host: hostLabel });
      btn.title = removeLabel;
      btn.setAttribute('aria-label', removeLabel);
      btn.addEventListener('click', () => removeCustomOrigin(origin));

      li.appendChild(span);
      li.appendChild(btn);
      els.customList.appendChild(li);
    });
  }

  async function render() {
    currentSettings = await getSettings();
    applyI18nToDocument(document, currentSettings.uiLang);

    els.globalToggle.checked = currentSettings.enabled;
    els.quickPromptToggle.checked = currentSettings.promptAutoDir;
    els.quickCleanCopyToggle.checked = currentSettings.cleanCopy;
    els.quickTypoToggle.checked = currentSettings.typographyEnabled;
    show(els.onboardingBanner, !currentSettings.onboardingDismissed);

    renderCustomList(currentSettings);

    if (!currentUrl || !currentHostname || !currentOriginPattern) {
      els.siteHost.textContent = tr('unsupportedPage');
      setBadge(tr('systemPageBadge'), '');
      els.siteHint.textContent = tr('unsupportedHint');
      show(els.siteToggleWrap, false);
      show(els.modeBlock, false);
      show(els.statsRow, false);
      show(els.enableCustomBtn, false);
      show(els.rescanBtn, false);
      show(els.removeCurrentCustomBtn, false);
      return;
    }

    els.siteHost.textContent = currentHostname;
    currentTabMode = activeTab ? await fetchTabMode(activeTab.id) : 'auto';
    if (currentTabMode !== 'auto') {
      els.modeScopeSelect.value = 'tab';
    }

    const builtin = findBuiltinSite(currentHostname);
    const isHostDisabled = currentSettings.disabledHosts.indexOf(currentHostname) !== -1;
    const isCustomEnabled = currentSettings.customOrigins.indexOf(currentOriginPattern) !== -1;

    if (builtin) {
      const pathActive = isPathActiveForSite(builtin, currentHostname, currentUrl.pathname);
      if (!pathActive) {
        setBadge(tr('inactivePathBadge', { name: builtin.name }), '');
        els.siteHint.textContent = tr('inactivePathHint');
        show(els.siteToggleWrap, false);
        show(els.modeBlock, false);
        show(els.statsRow, false);
        show(els.enableCustomBtn, false);
        show(els.rescanBtn, false);
        show(els.removeCurrentCustomBtn, false);
        return;
      }

      const activeNow = currentSettings.enabled && !isHostDisabled;
      setBadge(
        activeNow
          ? tr('builtinActive', { name: builtin.name })
          : tr('builtinPaused', { name: builtin.name }),
        activeNow ? 'active' : 'paused'
      );
      els.siteHint.textContent = currentSettings.enabled
        ? (isHostDisabled ? tr('hintPausedSite') : tr('hintActiveBuiltin'))
        : tr('hintGlobalPaused');

      els.siteToggle.checked = !isHostDisabled;
      els.siteToggle.disabled = !currentSettings.enabled;
      show(els.siteToggleWrap, true);
      show(els.modeBlock, activeNow);
      show(els.enableCustomBtn, false);
      show(els.removeCurrentCustomBtn, false);
      show(els.rescanBtn, activeNow);
      syncModeButtons();

      const resp = activeNow && activeTab ? await sendToTopFrame(activeTab.id, { type: 'GET_PAGE_STATUS' }) : null;
      renderStats(resp && resp.ok ? resp.stats : null);
      return;
    }

    if (isCustomEnabled) {
      const activeNow = currentSettings.enabled && !isHostDisabled;
      setBadge(
        activeNow ? tr('customActive') : tr('customPaused'),
        activeNow ? 'active' : 'paused'
      );
      els.siteHint.textContent = currentSettings.enabled
        ? (isHostDisabled ? tr('hintPausedSite') : tr('hintActiveCustom'))
        : tr('hintGlobalPaused');

      els.siteToggle.checked = !isHostDisabled;
      els.siteToggle.disabled = !currentSettings.enabled;
      show(els.siteToggleWrap, true);
      show(els.modeBlock, activeNow);
      show(els.enableCustomBtn, false);
      show(els.rescanBtn, activeNow);
      show(els.removeCurrentCustomBtn, true);
      syncModeButtons();

      const resp = activeNow && activeTab ? await sendToTopFrame(activeTab.id, { type: 'GET_PAGE_STATUS' }) : null;
      renderStats(resp && resp.ok ? resp.stats : null);
      return;
    }

    setBadge(tr('notEnabledBadge'), '');
    els.siteHint.textContent = tr('hintEnableCustom');
    show(els.siteToggleWrap, false);
    show(els.modeBlock, false);
    show(els.statsRow, false);
    show(els.enableCustomBtn, true);
    show(els.rescanBtn, false);
    show(els.removeCurrentCustomBtn, false);
  }

  async function removeCustomOrigin(origin) {
    const host = extractHostname(origin);
    await saveSettings((current) => {
      const nextModes = Object.assign({}, current.siteModes);
      if (host) delete nextModes[host];
      return {
        customOrigins: current.customOrigins.filter((o) => o !== origin),
        disabledHosts: host ? current.disabledHosts.filter((h) => h !== host) : current.disabledHosts,
        siteModes: nextModes
      };
    });

    try {
      await ext.runtime.sendMessage({ type: 'SYNC_CUSTOM_SCRIPTS' });
    } catch (_err) {
      // storage.onChanged also triggers background sync
    }

    try {
      await ext.permissions.remove({ origins: [origin] });
    } catch (_err) {
      // Ignore if permission was already absent
    }

    await render();
  }

  els.openOptionsBtn.addEventListener('click', () => {
    if (ext.runtime && typeof ext.runtime.openOptionsPage === 'function') {
      ext.runtime.openOptionsPage();
    }
  });

  els.dismissTipBtn.addEventListener('click', async () => {
    await saveSettings({ onboardingDismissed: true });
    show(els.onboardingBanner, false);
  });

  els.globalToggle.addEventListener('change', async () => {
    await saveSettings({ enabled: els.globalToggle.checked });
    if (activeTab && typeof activeTab.id === 'number') {
      await sendToTopFrame(activeTab.id, { type: 'RESCAN' });
    }
    await render();
  });

  els.siteToggle.addEventListener('change', async () => {
    if (!currentHostname) return;
    const enableSite = els.siteToggle.checked;
    await saveSettings((current) => {
      const set = new Set(current.disabledHosts);
      if (enableSite) set.delete(currentHostname);
      else set.add(currentHostname);
      return { disabledHosts: Array.from(set) };
    });
    if (activeTab && typeof activeTab.id === 'number') {
      await sendToTopFrame(activeTab.id, { type: 'RESCAN' });
    }
    await render();
  });

  els.modeScopeSelect.addEventListener('change', () => {
    syncModeButtons();
  });

  els.modeButtons.forEach((btn) => {
    btn.addEventListener('click', async () => {
      const chosen = btn.getAttribute('data-mode') || 'auto';
      const scope = els.modeScopeSelect.value;

      if (scope === 'tab' && activeTab && typeof activeTab.id === 'number') {
        const resp = await ext.runtime.sendMessage({
          type: 'SET_TAB_MODE',
          tabId: activeTab.id,
          mode: chosen
        });
        currentTabMode = resp && resp.ok ? resp.mode : chosen;
        await sendToTopFrame(activeTab.id, { type: 'RESCAN' });
      } else if (currentHostname) {
        await saveSettings((current) => {
          const nextModes = Object.assign({}, current.siteModes);
          if (chosen === 'auto') delete nextModes[currentHostname];
          else nextModes[currentHostname] = chosen;
          return { siteModes: nextModes };
        });
        // Clear any conflicting tab-session mode so the site mode takes effect immediately
        if (currentTabMode !== 'auto' && activeTab && typeof activeTab.id === 'number') {
          await ext.runtime.sendMessage({
            type: 'SET_TAB_MODE',
            tabId: activeTab.id,
            mode: 'auto'
          });
          currentTabMode = 'auto';
        }
        if (activeTab && typeof activeTab.id === 'number') {
          await sendToTopFrame(activeTab.id, { type: 'RESCAN' });
        }
      }
      await render();
    });
  });

  els.quickPromptToggle.addEventListener('change', async () => {
    await saveSettings({ promptAutoDir: els.quickPromptToggle.checked });
  });

  els.quickCleanCopyToggle.addEventListener('change', async () => {
    await saveSettings({ cleanCopy: els.quickCleanCopyToggle.checked });
  });

  els.quickTypoToggle.addEventListener('change', async () => {
    await saveSettings({ typographyEnabled: els.quickTypoToggle.checked });
  });

  // IMPORTANT: Call ext.permissions.request directly before any await for Firefox user-gesture compliance.
  // Background permissions.onAdded also persists & injects if the popup closes during the prompt.
  els.enableCustomBtn.addEventListener('click', async () => {
    if (!currentOriginPattern) return;
    els.enableCustomBtn.disabled = true;

    let granted = false;
    try {
      granted = await ext.permissions.request({ origins: [currentOriginPattern] });
    } catch (err) {
      els.siteHint.textContent = tr('hintPermissionError', { error: err && err.message ? err.message : err });
      els.enableCustomBtn.disabled = false;
      return;
    }

    if (!granted) {
      els.siteHint.textContent = tr('hintPermissionDenied');
      els.enableCustomBtn.disabled = false;
      return;
    }

    await saveSettings((current) => ({
      enabled: true,
      customOrigins: Array.from(new Set(current.customOrigins.concat([currentOriginPattern]))),
      disabledHosts: current.disabledHosts.filter((h) => h !== currentHostname)
    }));

    try {
      await ext.runtime.sendMessage({ type: 'SYNC_CUSTOM_SCRIPTS' });
      if (activeTab && typeof activeTab.id === 'number') {
        await ext.runtime.sendMessage({ type: 'INJECT_TAB', tabId: activeTab.id });
      }
    } catch (_err) {
      // Ignore transient messaging errors
    }

    els.enableCustomBtn.disabled = false;
    await render();
  });

  els.rescanBtn.addEventListener('click', async () => {
    if (!activeTab || typeof activeTab.id !== 'number') return;
    els.rescanBtn.disabled = true;
    try {
      let resp = await sendToTopFrame(activeTab.id, { type: 'RESCAN' });
      if (!resp || !resp.ok) {
        await ext.runtime.sendMessage({ type: 'INJECT_TAB', tabId: activeTab.id });
        resp = await sendToTopFrame(activeTab.id, { type: 'GET_PAGE_STATUS' });
      }
      if (resp && resp.ok && resp.stats) {
        renderStats(resp.stats);
      }
    } finally {
      els.rescanBtn.disabled = false;
    }
  });

  els.removeCurrentCustomBtn.addEventListener('click', async () => {
    if (!currentOriginPattern) return;
    await removeCustomOrigin(currentOriginPattern);
  });

  async function init() {
    activeTab = await queryActiveTab();
    if (activeTab && activeTab.url) {
      currentOriginPattern = toOriginMatchPattern(activeTab.url);
      if (currentOriginPattern) {
        try {
          currentUrl = new URL(activeTab.url);
          currentHostname = currentUrl.hostname.toLowerCase();
        } catch (_err) {
          currentUrl = null;
          currentHostname = null;
        }
      }
    }
    await render();
  }

  init();
})();
