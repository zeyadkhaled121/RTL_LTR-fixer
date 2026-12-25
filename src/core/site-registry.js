/**
 * Built-in AI chat site adapters (14 platforms) + generic adapter for custom sites.
 * Defines response containers, per-message overlay targets, and prompt composer selectors.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.ArabicEnglishLtrRtlFixer = Object.assign(root.ArabicEnglishLtrRtlFixer || {}, api);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DEFAULT_INPUT_SELECTORS = Object.freeze([
    'textarea',
    '[contenteditable]:not([contenteditable="false"])'
  ]);

  const BUILTIN_SITES = Object.freeze([
    {
      id: 'chatgpt',
      name: 'ChatGPT',
      hosts: ['chatgpt.com', 'www.chatgpt.com', 'chat.openai.com'],
      containers: [
        '[data-message-author-role]',
        'article[data-testid^="conversation-turn"]',
        '[data-turn]',
        '.markdown',
        '[class*="markdown"]',
        '.prose',
        '[class*="prose"]',
        '.text-message'
      ],
      messageContainers: ['[data-message-author-role]', 'article[data-testid^="conversation-turn"]'],
      inputs: ['#prompt-textarea', '.ProseMirror[contenteditable]', 'textarea'],
      traverseShadowDom: false
    },
    {
      id: 'gemini',
      name: 'Google Gemini',
      hosts: ['gemini.google.com'],
      containers: [
        'message-content',
        '.model-response-text',
        '.markdown',
        'user-query',
        '.query-text'
      ],
      messageContainers: ['message-content', 'user-query'],
      inputs: ['rich-textarea .ql-editor', '.ql-editor[contenteditable]', 'textarea'],
      traverseShadowDom: false
    },
    {
      id: 'claude',
      name: 'Claude',
      hosts: ['claude.ai'],
      containers: [
        '.font-claude-message',
        '.font-claude-response',
        '.standard-markdown',
        '.progressive-markdown',
        '[data-testid*="message"]',
        '[data-testid="user-message"]'
      ],
      messageContainers: ['.font-claude-response', '.font-claude-message', '[data-testid="user-message"]'],
      inputs: ['.ProseMirror[contenteditable]', '[contenteditable="true"]', 'textarea'],
      traverseShadowDom: false
    },
    {
      id: 'deepseek',
      name: 'DeepSeek',
      hosts: ['chat.deepseek.com'],
      containers: [
        '.ds-markdown',
        '[class*="ds-markdown"]',
        '[class*="ds-message"]',
        '[class*="user-message"]',
        '[class*="markdown"]'
      ],
      messageContainers: ['.ds-markdown', '[class*="ds-message"]'],
      inputs: ['#chat-input', 'textarea'],
      traverseShadowDom: false
    },
    {
      id: 'perplexity',
      name: 'Perplexity',
      hosts: ['www.perplexity.ai', 'perplexity.ai'],
      containers: [
        '.prose',
        '[class*="prose"]',
        '[id*="markdown-content"]',
        'h1',
        '[class*="query"]'
      ],
      messageContainers: ['.prose', '[id*="markdown-content"]'],
      inputs: ['textarea', '[contenteditable="true"]'],
      traverseShadowDom: false
    },
    {
      id: 'grok',
      name: 'Grok',
      hosts: ['grok.com', 'x.com'],
      pathPrefixesByHost: {
        'x.com': ['/i/grok']
      },
      containers: [
        '.response-content-markdown',
        '.message-bubble',
        '.prose',
        '[class*="markdown"]'
      ],
      messageContainers: ['.message-bubble', '.response-content-markdown'],
      inputs: ['textarea', '.ProseMirror[contenteditable]', '[contenteditable="true"]'],
      traverseShadowDom: false
    },
    {
      id: 'copilot',
      name: 'Microsoft Copilot',
      hosts: ['copilot.microsoft.com'],
      containers: [
        '[data-content="ai-message"]',
        '[data-content="user-message"]',
        '.cib-message-main',
        '.prose',
        '.markdown'
      ],
      messageContainers: ['[data-content="ai-message"]', '[data-content="user-message"]', '.cib-message-main'],
      inputs: ['#userInput', 'textarea', '[contenteditable="true"]'],
      traverseShadowDom: true
    },
    {
      id: 'poe',
      name: 'Poe',
      hosts: ['poe.com'],
      containers: [
        '[class*="Markdown_markdownContainer"]',
        '[class*="Message_botMessageBubble"]',
        '[class*="Message_humanMessageBubble"]'
      ],
      messageContainers: ['[class*="Message_botMessageBubble"]', '[class*="Message_humanMessageBubble"]'],
      inputs: ['textarea[class*="GrowingTextArea"]', 'textarea'],
      traverseShadowDom: false
    },
    {
      id: 'qwen',
      name: 'Qwen Chat',
      hosts: ['chat.qwen.ai'],
      containers: [
        '.markdown-prose',
        '.markdown-body',
        '.prose',
        '[class*="markdown"]',
        '[class*="message-content"]'
      ],
      messageContainers: ['[class*="message-content"]', '.markdown-prose'],
      inputs: ['#chat-input', 'textarea', '[contenteditable="true"]'],
      traverseShadowDom: false
    },
    {
      id: 'mistral',
      name: 'Mistral Le Chat',
      hosts: ['chat.mistral.ai'],
      containers: [
        '.prose',
        '[class*="prose"]',
        '[data-message-author-role]',
        '[class*="markdown"]'
      ],
      messageContainers: ['[data-message-author-role]', '.prose'],
      inputs: ['textarea', '.ProseMirror[contenteditable]'],
      traverseShadowDom: false
    },
    {
      id: 'kimi',
      name: 'Kimi',
      hosts: ['kimi.com', 'www.kimi.com', 'kimi.moonshot.cn'],
      containers: [
        '.markdown',
        '.markdown-body',
        '[class*="segment-content"]',
        '[class*="chat-content-item"]'
      ],
      messageContainers: ['[class*="chat-content-item"]', '[class*="segment-content"]'],
      inputs: ['[contenteditable="true"]', 'textarea'],
      traverseShadowDom: false
    },
    {
      id: 'aistudio',
      name: 'Google AI Studio',
      hosts: ['aistudio.google.com'],
      containers: [
        'ms-chat-turn',
        'ms-text-chunk',
        '.model-prompt-container',
        '.markdown',
        '.prose'
      ],
      messageContainers: ['ms-chat-turn', '.model-prompt-container'],
      inputs: ['textarea', '[contenteditable="true"]'],
      traverseShadowDom: false
    },
    {
      id: 'notebooklm',
      name: 'NotebookLM',
      hosts: ['notebooklm.google.com'],
      containers: [
        'chat-message',
        '.message-text-content',
        '.to-user-container',
        '.from-user-container',
        '.markdown'
      ],
      messageContainers: ['chat-message', '.to-user-container', '.from-user-container'],
      inputs: ['textarea', '[contenteditable="true"]'],
      traverseShadowDom: false
    },
    {
      id: 't3chat',
      name: 'T3 Chat',
      hosts: ['t3.chat'],
      containers: [
        '.prose',
        '[data-message-id]',
        '[class*="markdown"]'
      ],
      messageContainers: ['[data-message-id]', '.prose'],
      inputs: ['#chat-input', 'textarea'],
      traverseShadowDom: false
    }
  ]);

  const GENERIC_SITE_ADAPTER = Object.freeze({
    id: 'custom',
    name: 'Custom Site',
    hosts: [],
    containers: [
      '.markdown',
      '.markdown-body',
      '.prose',
      '[class*="markdown"]',
      '[data-message-author-role]',
      'article',
      '[role="main"]',
      'main'
    ],
    messageContainers: [
      '[data-message-author-role]',
      '.markdown',
      '.markdown-body',
      '.prose',
      'article'
    ],
    inputs: DEFAULT_INPUT_SELECTORS,
    traverseShadowDom: false
  });

  function findBuiltinSite(hostname) {
    if (!hostname) return null;
    const normalized = hostname.toLowerCase();
    for (let i = 0; i < BUILTIN_SITES.length; i++) {
      if (BUILTIN_SITES[i].hosts.indexOf(normalized) !== -1) {
        return BUILTIN_SITES[i];
      }
    }
    return null;
  }

  function isBuiltinHost(hostname) {
    return findBuiltinSite(hostname) !== null;
  }

  function isPathActiveForSite(site, hostname, pathname) {
    if (!site || !site.pathPrefixesByHost) return true;
    const normalizedHost = (hostname || '').toLowerCase();
    const prefixes = site.pathPrefixesByHost[normalizedHost];
    if (!prefixes || prefixes.length === 0) return true;
    const path = pathname || '/';
    return prefixes.some((prefix) => path.startsWith(prefix));
  }

  function resolveSiteStatus(urlParts, settings) {
    const hostname = (urlParts && urlParts.hostname ? urlParts.hostname : '').toLowerCase();
    const pathname = urlParts && urlParts.pathname ? urlParts.pathname : '/';
    const protocol = urlParts && urlParts.protocol ? urlParts.protocol : '';

    if (protocol && protocol !== 'http:' && protocol !== 'https:' && protocol !== 'file:') {
      return { adapter: null, isBuiltin: false, isEnabled: false, reason: 'unsupported-protocol' };
    }

    const builtin = findBuiltinSite(hostname);
    const disabledHosts = (settings && settings.disabledHosts) || [];
    const customOrigins = (settings && settings.customOrigins) || [];
    const globalEnabled = settings ? settings.enabled !== false : true;

    if (builtin) {
      if (!isPathActiveForSite(builtin, hostname, pathname)) {
        return { adapter: builtin, isBuiltin: true, isEnabled: false, reason: 'inactive-path' };
      }
      if (!globalEnabled) {
        return { adapter: builtin, isBuiltin: true, isEnabled: false, reason: 'globally-disabled' };
      }
      if (disabledHosts.indexOf(hostname) !== -1) {
        return { adapter: builtin, isBuiltin: true, isEnabled: false, reason: 'host-disabled' };
      }
      return { adapter: builtin, isBuiltin: true, isEnabled: true, reason: 'builtin-active' };
    }

    const originPattern = protocol && hostname ? protocol + '//' + hostname + '/*' : null;
    const isCustomEnabled = originPattern && customOrigins.indexOf(originPattern) !== -1;

    if (isCustomEnabled) {
      if (!globalEnabled) {
        return { adapter: GENERIC_SITE_ADAPTER, isBuiltin: false, isEnabled: false, reason: 'globally-disabled' };
      }
      if (disabledHosts.indexOf(hostname) !== -1) {
        return { adapter: GENERIC_SITE_ADAPTER, isBuiltin: false, isEnabled: false, reason: 'host-disabled' };
      }
      return { adapter: GENERIC_SITE_ADAPTER, isBuiltin: false, isEnabled: true, reason: 'custom-active' };
    }

    return { adapter: null, isBuiltin: false, isEnabled: false, reason: 'not-enabled' };
  }

  return {
    DEFAULT_INPUT_SELECTORS,
    BUILTIN_SITES,
    GENERIC_SITE_ADAPTER,
    findBuiltinSite,
    isBuiltinHost,
    isPathActiveForSite,
    resolveSiteStatus
  };
});
