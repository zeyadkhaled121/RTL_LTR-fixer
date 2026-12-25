/**
 * Zero-build bilingual UI dictionary (English / Arabic) for popup, options page,
 * and per-message floating overlay. Supports runtime switching independent of browser locale.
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

  const MESSAGES = Object.freeze({
    en: {
      appName: 'Arabic English LTR RTL fixer',
      subtitle: 'Smart mixed-language AI response fixer',
      openOptions: 'Settings',
      globalToggleTitle: 'Enable or disable globally',
      siteToggleTitle: 'Pause or resume on this site',
      loading: 'Loading…',
      unsupportedPage: 'Unsupported page',
      systemPageBadge: 'System page',
      unsupportedHint: 'Open an AI chat app or any HTTP/HTTPS webpage to configure direction fixing.',
      inactivePathBadge: '{name} (Inactive path)',
      inactivePathHint: 'Automatically activates on Grok conversations (/i/grok).',
      builtinActive: '{name} · Active',
      builtinPaused: '{name} · Paused',
      customActive: 'Custom Site · Active',
      customPaused: 'Custom Site · Paused',
      notEnabledBadge: 'Not Enabled',
      hintActiveBuiltin: 'Fixing mixed Arabic & English responses automatically.',
      hintPausedSite: 'Paused on this site.',
      hintGlobalPaused: 'Extension is globally paused.',
      hintActiveCustom: 'Enabled for all pages on this host.',
      hintEnableCustom: 'Enable on this site to fix mixed Arabic/English responses here.',
      hintPermissionDenied: 'Permission denied. Site was not added.',
      hintPermissionError: 'Could not request site permission: {error}',
      statRtl: 'RTL blocks',
      statLtr: 'LTR blocks',
      statIsolated: 'Code / Math',
      modeLabel: 'Direction mode',
      modeAuto: 'Auto',
      modeRtl: 'RTL',
      modeLtr: 'LTR',
      scopeSite: 'This site',
      scopeTab: 'This tab only',
      quickPromptAutoDir: 'Prompt box auto-dir',
      quickCleanCopy: 'Clean Copy (Ctrl+C)',
      quickTypography: 'Arabic reading comfort',
      btnEnableSite: 'Enable on this site',
      btnRescan: 'Re-scan page',
      btnRemoveSite: 'Remove site',
      customSitesTitle: 'Custom Sites',
      emptyCustomNote: 'No custom sites added. Open any AI tool or webpage and click "Enable on this site".',
      removeSiteTitle: 'Remove {host}',
      onboardingTip: 'Tip: Press Ctrl+Shift+X inside any prompt box to flip its direction, or open Settings for Arabic font & line-height comfort.',
      dismiss: 'Got it',
      footerBuiltins: 'Built-in: ChatGPT, Gemini, Claude, DeepSeek, Perplexity, Grok, Copilot, Poe, Qwen, Mistral, Kimi, AI Studio, NotebookLM, T3 Chat',
      // Options page
      optTitle: 'Settings — Arabic English LTR RTL fixer',
      optSubtitle: 'Configure readability, prompt input behavior, overrides, shortcuts, and custom sites.',
      optSaved: 'Saved',
      optLangSection: 'Interface Language',
      optLangLabel: 'Popup & Settings language',
      optLangAuto: 'Auto (Browser default)',
      optLangEn: 'English',
      optLangAr: 'العربية (Arabic)',
      optTypoSection: 'Arabic Typography Studio',
      optTypoEnable: 'Enable Arabic reading comfort',
      optTypoDesc: 'Applies CSP-safe system Arabic fonts, letter-spacing: 0, and comfortable line-height on RTL blocks without affecting code blocks or math.',
      optFontPreset: 'Arabic font preset',
      optFontSite: 'Keep host site font',
      optFontModern: 'Modern Sans (IBM Plex / Cairo / Segoe UI)',
      optFontNaskh: 'Classic Naskh (Noto Naskh / Geeza / Amiri)',
      optFontSystem: 'System UI',
      optLineHeight: 'Line height',
      optLhDefault: 'Site default',
      optLh17: '1.70 (Balanced)',
      optLh175: '1.75 (Comfortable)',
      optLh185: '1.85 (Spacious / Diacritics)',
      optFontScale: 'Arabic size boost',
      optScale100: '100% (Default)',
      optScale106: '106% (Subtle optical parity)',
      optScale112: '112% (Larger Arabic)',
      optPreviewTitle: 'Live Bilingual Preview',
      optBehaviorSection: 'Behavior & Comfort',
      optCleanCopy: 'Clean Copy-Paste (strip invisible bidi marks & restore arrows on Ctrl+C)',
      optPromptAutoDir: 'Prompt-input box auto-direction while typing mixed Arabic/English',
      optInputShortcut: 'Enable Ctrl+Shift+X inside prompt boxes to manually flip RTL/LTR',
      optShortcutsSection: 'Keyboard Shortcuts',
      optShortcutsDesc: 'Global shortcuts are managed by your browser. Customize them anytime at chrome://extensions/shortcuts (Chrome/Brave/Edge) or about:addons (Firefox).',
      optShortcutOpen: 'Open extension popup',
      optShortcutPause: 'Pause / resume on current site',
      optShortcutCycle: 'Cycle direction mode (Auto → RTL → LTR)',
      optShortcutInput: 'Flip focused prompt box direction (in-page)',
      optSitesSection: 'Site Overrides & Backup',
      optSiteModesTitle: 'Saved Per-Site Direction Modes',
      optNoSiteModes: 'No per-site overrides saved yet (all sites use Auto).',
      optExport: 'Export settings JSON',
      optImport: 'Import settings JSON',
      optReset: 'Reset defaults',
      optImportOk: 'Settings imported successfully.',
      optImportErr: 'Invalid JSON settings file.',
      optResetDone: 'Settings reset to defaults.'
    },
    ar: {
      appName: 'مُصلح اتجاه العربي والإنجليزي (LTR / RTL)',
      subtitle: 'تصحيح ذكي لردود الذكاء الاصطناعي المختلطة',
      openOptions: 'الإعدادات',
      globalToggleTitle: 'تفعيل أو إيقاف الإضافة بالكامل',
      siteToggleTitle: 'إيقاف أو تشغيل على هذا الموقع',
      loading: 'جارٍ التحميل…',
      unsupportedPage: 'صفحة غير مدعومة',
      systemPageBadge: 'صفحة نظام',
      unsupportedHint: 'افتح أي منصة ذكاء اصطناعي أو صفحة ويب HTTP/HTTPS لضبط الاتجاه.',
      inactivePathBadge: '{name} (مسار غير نشط)',
      inactivePathHint: 'تعمل تلقائياً داخل محادثات Grok (/i/grok).',
      builtinActive: '{name} · نشط',
      builtinPaused: '{name} · متوقف مؤقتاً',
      customActive: 'موقع مخصص · نشط',
      customPaused: 'موقع مخصص · متوقف مؤقتاً',
      notEnabledBadge: 'غير مُفعّل',
      hintActiveBuiltin: 'يتم تصحيح الردود العربية والإنجليزية المختلطة تلقائياً.',
      hintPausedSite: 'متوقف مؤقتاً على هذا الموقع.',
      hintGlobalPaused: 'الإضافة متوقفة مؤقتاً بالكامل.',
      hintActiveCustom: 'مُفعّل لجميع صفحات هذا النطاق.',
      hintEnableCustom: 'فعّل الإضافة على هذا الموقع لتصحيح النصوص المختلطة هنا.',
      hintPermissionDenied: 'تم رفض الإذن ولم يُضف الموقع.',
      hintPermissionError: 'تعذّر طلب إذن الموقع: {error}',
      statRtl: 'فقرات RTL',
      statLtr: 'فقرات LTR',
      statIsolated: 'أكواد / معادلات',
      modeLabel: 'وضع الاتجاه',
      modeAuto: 'تلقائي',
      modeRtl: 'يمين RTL',
      modeLtr: 'يسار LTR',
      scopeSite: 'هذا الموقع',
      scopeTab: 'هذه التبويبة فقط',
      quickPromptAutoDir: 'اتجاه مربع الكتابة تلقائياً',
      quickCleanCopy: 'نسخ نظيف (Ctrl+C)',
      quickTypography: 'راحة قراءة العربي',
      btnEnableSite: 'تفعيل على هذا الموقع',
      btnRescan: 'إعادة فحص الصفحة',
      btnRemoveSite: 'إزالة الموقع',
      customSitesTitle: 'المواقع المخصصة',
      emptyCustomNote: 'لا توجد مواقع مخصصة. افتح أي موقع واضغط «تفعيل على هذا الموقع».',
      removeSiteTitle: 'إزالة {host}',
      onboardingTip: 'تلميح: اضغط Ctrl+Shift+X داخل مربع الكتابة لعكس الاتجاه، أو افتح الإعدادات لتخصيص خط القراءة وتباعد الأسطر.',
      dismiss: 'حسناً',
      footerBuiltins: 'مدعوم تلقائياً: ChatGPT, Gemini, Claude, DeepSeek, Perplexity, Grok, Copilot, Poe, Qwen, Mistral, Kimi, AI Studio, NotebookLM, T3 Chat',
      // Options page
      optTitle: 'الإعدادات — مُصلح اتجاه العربي والإنجليزي',
      optSubtitle: 'خصّص راحة القراءة، مربع الكتابة، أوضاع التجاوز، الاختصارات، والمواقع المخصصة.',
      optSaved: 'تم الحفظ',
      optLangSection: 'لغة الواجهة',
      optLangLabel: 'لغة النافذة المنبثقة والإعدادات',
      optLangAuto: 'تلقائي (لغة المتصفح)',
      optLangEn: 'English',
      optLangAr: 'العربية',
      optTypoSection: 'استوديو راحة القراءة العربية',
      optTypoEnable: 'تفعيل تحسين قراءة النصوص العربية',
      optTypoDesc: 'يطبّق خطوط نظام عربية آمنة بدون تحميل خارجي مع letter-spacing: 0 وتباعد أسطر مريح للفقرات العربية دون التأثير على الأكواد أو المعادلات.',
      optFontPreset: 'الخط العربي',
      optFontSite: 'الاحتفاظ بخط الموقع',
      optFontModern: 'خط حديث (IBM Plex / Cairo / Segoe UI)',
      optFontNaskh: 'نسخ كلاسيكي (Noto Naskh / Geeza / Amiri)',
      optFontSystem: 'خط النظام الافتراضي',
      optLineHeight: 'تباعد الأسطر',
      optLhDefault: 'افتراضي الموقع',
      optLh17: '1.70 (متوازن)',
      optLh175: '1.75 (مريح)',
      optLh185: '1.85 (واسع للتشكيل)',
      optFontScale: 'تكبير بصري للعربي',
      optScale100: '100% (افتراضي)',
      optScale106: '106% (تكافؤ بصري خفيف)',
      optScale112: '112% (حجم أكبر للعربي)',
      optPreviewTitle: 'معاينة مباشرة لنص مختلط',
      optBehaviorSection: 'السلوك والراحة',
      optCleanCopy: 'نسخ نظيف (إزالة رموز الاتجاه الخفية واستعادة الأسهم الأصلية عند Ctrl+C)',
      optPromptAutoDir: 'ضبط اتجاه مربع إدخال الرسائل تلقائياً أثناء الكتابة',
      optInputShortcut: 'تفعيل Ctrl+Shift+X داخل مربع الكتابة لعكس الاتجاه يدوياً',
      optShortcutsSection: 'اختصارات لوحة المفاتيح',
      optShortcutsDesc: 'الاختصارات العامة يديرها المتصفح ويمكن تعديلها من chrome://extensions/shortcuts (كروم/بريف/إيدج) أو about:addons (فايرفوكس).',
      optShortcutOpen: 'فتح نافذة الإضافة',
      optShortcutPause: 'إيقاف / تشغيل على الموقع الحالي',
      optShortcutCycle: 'التبديل بين أوضاع الاتجاه (تلقائي ← RTL ← LTR)',
      optShortcutInput: 'عكس اتجاه مربع الكتابة النشط (داخل الصفحة)',
      optSitesSection: 'تجاوزات المواقع والنسخ الاحتياطي',
      optSiteModesTitle: 'أوضاع الاتجاه المحفوظة لكل موقع',
      optNoSiteModes: 'لا توجد تجاوزات محفوظة (جميع المواقع تعمل بالوضع التلقائي).',
      optExport: 'تصدير الإعدادات JSON',
      optImport: 'استيراد الإعدادات JSON',
      optReset: 'استعادة الافتراضي',
      optImportOk: 'تم استيراد الإعدادات بنجاح.',
      optImportErr: 'ملف JSON غير صالح.',
      optResetDone: 'تمت استعادة الإعدادات الافتراضية.'
    }
  });

  function resolveUiLang(preference) {
    if (preference === 'ar' || preference === 'en') return preference;
    try {
      const api = typeof root.browser !== 'undefined' ? root.browser : root.chrome;
      const ui =
        (api && api.i18n && typeof api.i18n.getUILanguage === 'function' && api.i18n.getUILanguage()) ||
        (typeof navigator !== 'undefined' && navigator.language) ||
        'en';
      return String(ui).toLowerCase().startsWith('ar') ? 'ar' : 'en';
    } catch (_err) {
      return 'en';
    }
  }

  function t(key, langOrPref, params) {
    const lang = resolveUiLang(langOrPref);
    const dict = MESSAGES[lang] || MESSAGES.en;
    let template = Object.prototype.hasOwnProperty.call(dict, key)
      ? dict[key]
      : (MESSAGES.en[key] || key);
    if (params && typeof params === 'object') {
      Object.keys(params).forEach((k) => {
        template = template.replace(new RegExp('\\{' + k + '\\}', 'g'), String(params[k]));
      });
    }
    return template;
  }

  function applyI18nToDocument(doc, langPref) {
    if (!doc || !doc.documentElement) return 'en';
    const lang = resolveUiLang(langPref);
    doc.documentElement.lang = lang;
    doc.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';

    if (typeof doc.querySelectorAll !== 'function') return lang;
    const textNodes = doc.querySelectorAll('[data-i18n]');
    for (let i = 0; i < textNodes.length; i++) {
      const el = textNodes[i];
      const key = el.getAttribute('data-i18n');
      if (key) el.textContent = t(key, lang);
    }

    const titleNodes = doc.querySelectorAll('[data-i18n-title]');
    for (let i = 0; i < titleNodes.length; i++) {
      const el = titleNodes[i];
      const key = el.getAttribute('data-i18n-title');
      if (key) {
        const label = t(key, lang);
        el.setAttribute('title', label);
        if (!el.hasAttribute('aria-label')) {
          el.setAttribute('aria-label', label);
        }
      }
    }

    const ariaNodes = doc.querySelectorAll('[data-i18n-aria]');
    for (let i = 0; i < ariaNodes.length; i++) {
      const el = ariaNodes[i];
      const key = el.getAttribute('data-i18n-aria');
      if (key) el.setAttribute('aria-label', t(key, lang));
    }

    return lang;
  }

  return {
    MESSAGES,
    resolveUiLang,
    t,
    applyI18nToDocument
  };
});
