'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const detector = require('../src/core/detector.js');
const registry = require('../src/core/site-registry.js');
const extApi = require('../src/shared/ext-api.js');

test('detectDirection handles pure Arabic, pure English, and neutral text', () => {
  assert.equal(detector.detectDirection('مرحباً بك في مساعد الذكاء الاصطناعي.'), 'rtl');
  assert.equal(detector.detectDirection('بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ'), 'rtl');
  assert.equal(detector.detectDirection('Hello, how can I help you today?'), 'ltr');
  assert.equal(detector.detectDirection('Error: Cannot read properties of undefined'), 'ltr');
  assert.equal(detector.detectDirection(''), 'neutral');
  assert.equal(detector.detectDirection('   1234567890   '), 'neutral');
  assert.equal(detector.detectDirection('١٢٣٤٥ ✅ 🔥 ---'), 'neutral');
});

test('detectDirection fixes Arabic sentences starting with English terms (broken under dir=auto)', () => {
  const rtlCases = [
    'React هو مكتبة JavaScript لبناء واجهات المستخدم.',
    '- API Key: المفتاح السري المستخدم للمصادقة مع الخادم.',
    'استخدم useEffect و useCallback في React لتحسين الأداء.',
    'Docker Compose في بيئة الإنتاج',
    'FastAPI: إطار عمل سريع لبناء الواجهات البرمجية بـ Python.',
    '1. تثبيت Node.js و Express على النظام',
    'Python هي لغة برمجة متعددة الاستخدامات.',
    'React Native في تطبيقات الجوال',
    'يدعم المتصفح الـCSS و بـJavaScript بشكل كامل.',
    'TypeScript و Next.js هما الخيار الأفضل للمشاريع الكبيرة.'
  ];

  for (const sample of rtlCases) {
    assert.equal(
      detector.detectDirection(sample),
      'rtl',
      `Expected RTL for: ${sample}`
    );
  }
});

test('detectDirection strips URLs, emails, paths, and CLI flags before scoring', () => {
  assert.equal(
    detector.detectDirection('راجع https://developer.mozilla.org/en-US/docs/Web/API للمزيد من التفاصيل.'),
    'rtl'
  );
  assert.equal(
    detector.detectDirection('افتح الملف C:\\Users\\dev\\project\\src\\index.ts ثم عدّل الإعدادات.'),
    'rtl'
  );
  assert.equal(
    detector.detectDirection('شغّل الخيار --save-dev داخل مجلد src/components/Button.tsx للتجربة.'),
    'rtl'
  );
  assert.equal(
    detector.detectDirection('تواصل معنا عبر support@example-company.com لأي استفسار.'),
    'rtl'
  );
});

test('detectDirection keeps English sentences containing quoted/embedded Arabic as LTR', () => {
  const ltrCases = [
    'The Arabic word مرحبا means hello in English.',
    "Translate 'صباح الخير' to English please.",
    'How do you say كيف حالك in Arabic?',
    'In Arabic, شكراً means thank you.',
    'The phrase السلام عليكم means peace be upon you.',
    'How to fix RTL في المتصفح?'
  ];

  for (const sample of ltrCases) {
    assert.equal(
      detector.detectDirection(sample),
      'ltr',
      `Expected LTR for: ${sample}`
    );
  }
});

test('detectDirection supports streaming transitions without flickering', () => {
  // Short initial English token (< 12 strong chars) should immediately flip once Arabic arrives
  const dir1 = detector.detectDirection('React');
  assert.equal(dir1, 'ltr');

  const dir2 = detector.detectDirection('React هو مكتبة', { previousDir: dir1 });
  assert.equal(dir2, 'rtl');

  const dir3 = detector.detectDirection(
    'React هو مكتبة JavaScript لبناء واجهات المستخدم باستخدام Hooks و Components.',
    { previousDir: dir2 }
  );
  assert.equal(dir3, 'rtl');

  // Established LTR sentence mentioning one Arabic token stays LTR (hysteresis prevents flicker)
  const en1 = detector.detectDirection('Use this function to render');
  assert.equal(en1, 'ltr');
  const en2 = detector.detectDirection('Use this function to render مرحبا cleanly.', {
    previousDir: en1
  });
  assert.equal(en2, 'ltr');
});

test('shouldForceLtrInlineCode isolates technical tokens but preserves pure Arabic prose', () => {
  assert.equal(detector.shouldForceLtrInlineCode('npm install --save-dev'), true);
  assert.equal(detector.shouldForceLtrInlineCode('--force'), true);
  assert.equal(detector.shouldForceLtrInlineCode('/api/v1/users'), true);
  assert.equal(detector.shouldForceLtrInlineCode('{ name: "أحمد" }'), true);
  assert.equal(detector.shouldForceLtrInlineCode('v2.4.0'), true);
  assert.equal(detector.shouldForceLtrInlineCode('مرحبا'), false);
  assert.equal(detector.shouldForceLtrInlineCode('المفتاح السري'), false);
});

test('toOriginMatchPattern strips ports and rejects non-HTTP(S) URLs', () => {
  assert.equal(extApi.toOriginMatchPattern('https://chatgpt.com/c/123'), 'https://chatgpt.com/*');
  assert.equal(extApi.toOriginMatchPattern('http://localhost:3000/chat'), 'http://localhost/*');
  assert.equal(extApi.toOriginMatchPattern('http://127.0.0.1:8080/api'), 'http://127.0.0.1/*');
  assert.equal(extApi.toOriginMatchPattern('chrome://extensions'), null);
  assert.equal(extApi.toOriginMatchPattern('about:debugging'), null);
  assert.equal(extApi.toOriginMatchPattern('file:///D:/test.html'), null);
});

test('site registry resolves built-in AI apps, Grok path scoping, pauses, and custom sites', () => {
  const defaultSettings = { enabled: true, disabledHosts: [], customOrigins: [] };

  // Built-in ChatGPT
  const cg = registry.resolveSiteStatus(
    { protocol: 'https:', hostname: 'chatgpt.com', pathname: '/c/abc' },
    defaultSettings
  );
  assert.equal(cg.isBuiltin, true);
  assert.equal(cg.isEnabled, true);
  assert.equal(cg.adapter.id, 'chatgpt');

  // x.com home is inactive, /i/grok is active
  const xHome = registry.resolveSiteStatus(
    { protocol: 'https:', hostname: 'x.com', pathname: '/home' },
    defaultSettings
  );
  assert.equal(xHome.isEnabled, false);
  assert.equal(xHome.reason, 'inactive-path');

  const xGrok = registry.resolveSiteStatus(
    { protocol: 'https:', hostname: 'x.com', pathname: '/i/grok' },
    defaultSettings
  );
  assert.equal(xGrok.isEnabled, true);
  assert.equal(xGrok.adapter.id, 'grok');

  // Per-host pause
  const paused = registry.resolveSiteStatus(
    { protocol: 'https:', hostname: 'claude.ai', pathname: '/new' },
    { enabled: true, disabledHosts: ['claude.ai'], customOrigins: [] }
  );
  assert.equal(paused.isEnabled, false);
  assert.equal(paused.reason, 'host-disabled');

  // Custom site enabled
  const custom = registry.resolveSiteStatus(
    { protocol: 'http:', hostname: 'localhost', pathname: '/chat' },
    { enabled: true, disabledHosts: [], customOrigins: ['http://localhost/*'] }
  );
  assert.equal(custom.isBuiltin, false);
  assert.equal(custom.isEnabled, true);
  assert.equal(custom.adapter.id, 'custom');

  // Global disable overrides custom and built-in
  const globalOff = registry.resolveSiteStatus(
    { protocol: 'https:', hostname: 'gemini.google.com', pathname: '/app' },
    { enabled: false, disabledHosts: [], customOrigins: [] }
  );
  assert.equal(globalOff.isEnabled, false);
  assert.equal(globalOff.reason, 'globally-disabled');
});

test('fixRtlProseText mirrors flow arrows, adds RLM boundaries, isolates English quotes, and is idempotent', () => {
  const RLM = '\u200F';
  const LRI = '\u2066';
  const PDI = '\u2069';

  // Exact edge cases from real mixed Arabic/English AI responses
  const spamCase = 'موديل Decision Tree أو SVM بيصنف إيميلات Spam → ML (وبالتالي هو AI، لكن مش DL).';
  const spamFixed = detector.fixRtlProseText(spamCase);
  assert.equal(
    spamFixed,
    `موديل Decision Tree أو SVM بيصنف إيميلات Spam ${RLM}←${RLM} ML (وبالتالي هو AI، لكن مش DL).`
  );
  // Idempotent on second pass
  assert.equal(detector.fixRtlProseText(spamFixed), spamFixed);

  const gptCase = 'موديل CNN (زي AlexNet) أو Transformer (زي GPT-4) → DL (وبالتالي هو ML و AI في نفس الوقت).';
  const gptFixed = detector.fixRtlProseText(gptCase);
  assert.ok(gptFixed.includes(`(زي GPT-4) ${RLM}←${RLM} DL`));
  assert.equal(detector.fixRtlProseText(gptFixed), gptFixed);

  // Plain-text English double quote gets LRI...PDI without flipping arrows inside the quote
  const quoteCase = 'لو سألك "Every Machine Learning algorithm is a Deep Learning algorithm" → FALSE!';
  const quoteFixed = detector.fixRtlProseText(quoteCase);
  assert.equal(
    quoteFixed,
    `لو سألك ${LRI}"Every Machine Learning algorithm is a Deep Learning algorithm"${PDI} ${RLM}←${RLM} FALSE!`
  );
  assert.equal(detector.fixRtlProseText(quoteFixed), quoteFixed);

  // Arrows inside quoted English stay unflipped
  const arrowInsideQuote = 'النص "A → B" يظهر كما هو → النتيجة';
  const arrowInsideQuoteFixed = detector.fixRtlProseText(arrowInsideQuote);
  assert.equal(
    arrowInsideQuoteFixed,
    `النص ${LRI}"A → B"${PDI} يظهر كما هو ${RLM}←${RLM} النتيجة`
  );

  // ASCII prose arrows -> and => mirror when space-delimited, NOT inside C++ foo->bar
  assert.equal(
    detector.fixRtlProseText('المدخل -> المخرج => النتيجة'),
    `المدخل ${RLM}←${RLM} المخرج ${RLM}⇐${RLM} النتيجة`
  );
  assert.equal(detector.fixRtlProseText('استخدم foo->bar مباشرة'), 'استخدم foo->bar مباشرة');

  // Existing left arrow ← and bidirectional ↔ keep glyph and gain RLM boundaries
  assert.equal(detector.fixRtlProseText('Spam ← ML'), `Spam ${RLM}←${RLM} ML`);
  assert.equal(detector.fixRtlProseText('AI ↔ ML'), `AI ${RLM}↔${RLM} ML`);

  // Space-padded separators gain RLM while unspaced CI/CD and Arabic slashes stay intact
  assert.equal(detector.fixRtlProseText('الفرق بين AI | ML | DL'), `الفرق بين AI ${RLM}|${RLM} ML ${RLM}|${RLM} DL`);
  assert.equal(detector.fixRtlProseText('أدوات CI/CD بالأرقام/الحالات'), 'أدوات CI/CD بالأرقام/الحالات');

  // Closing parenthesis of Arabic parenthetical before Latin gets RLM, but pure-English parens do NOT split
  assert.equal(detector.fixRtlProseText('مثال (زي GPT-4) API جديد'), `مثال (زي GPT-4)${RLM} API جديد`);
  assert.equal(
    detector.fixRtlProseText('Timeline of (Deep) Learning (تواريخ مهمة):'),
    'Timeline of (Deep) Learning (تواريخ مهمة):'
  );
});

test('detectDirection handles jargon-heavy Arabic lecture bullets without breaking English quiz sentences', () => {
  const rtlLectureBullets = [
    'Actors & Applications: شركات كبرى بتتبناه (Facebook, Microsoft, Yahoo, Google, Twitter, IBM, NVIDIA, Baidu) في مجالات: Image processing, Computer vision, Speech recognition, NLP, Translation.',
    'Present: Foundation Models (Generalized): Large Pre-trained Model واحد عام بياخد (Text, Image, Audio, Video) ويقدر يعمل (Code, Analysis, Generation, Translation).',
    '1969: Perceptrons book — انتقاد الـ Perceptron (Perceptron criticized).',
    '1995: SVM (Support Vector Machines) reigns (سيطرة الـ SVM).',
    'فترة ركود: Awkward silence (AI winter).',
    'طرق التعلم (Learning Approaches): Supervised, Unsupervised, Semisupervised, Reinforcement Learning.',
    'أنواع المشاكل (Problem Types): Classification, Regression, Clustering, Anomaly Detection، والفرق بين Linear vs. Non-linear.',
    'ما هو الـ Deep Learning؟ + تاريخه (Timeline of Deep Learning من 1958 لـ 2012) + الـ Modern Breakthroughs (NLP, Multimodal, Foundation Models).'
  ];

  for (const sample of rtlLectureBullets) {
    assert.equal(detector.detectDirection(sample), 'rtl', `Expected RTL for: ${sample}`);
  }

  const ltrQuizSentences = [
    'PART 1: COMPLETE, ZERO-OMISSION LECTURE BREAKDOWN',
    'Module 1: Artificial Intelligence, Machine Learning, and Deep Learning',
    'Q1. Which of the following statements is FALSE regarding the relationship between AI, Machine Learning, and Deep Learning?',
    'A) Every Deep Learning algorithm is also a Machine Learning algorithm.',
    'The Arabic word مرحبا means hello in English.',
    "Translate 'صباح الخير' to English please."
  ];

  for (const sample of ltrQuizSentences) {
    assert.equal(detector.detectDirection(sample), 'ltr', `Expected LTR for: ${sample}`);
  }
});

test('detector trims trailing-only punctuation, preserves dotfiles and slash prose, and strips raw markdown', () => {
  // Trailing '.' / ':' trimmed so ordinary English words & grammar words are NOT treated as technical
  assert.equal(detector.stripTrailingSentencePunct('hello.'), 'hello');
  assert.equal(detector.stripTrailingSentencePunct('is:'), 'is');
  assert.equal(detector.stripTrailingSentencePunct('Next.js:'), 'Next.js');
  // Leading '.' / ':' preserved for dotfiles and CSS pseudo-classes
  assert.equal(detector.stripTrailingSentencePunct('.env'), '.env');
  assert.equal(detector.stripTrailingSentencePunct(':root'), ':root');
  assert.equal(detector.isTechnicalLatinToken('.env'), true);
  assert.equal(detector.isTechnicalLatinToken(':root'), true);

  // Ordinary slash prose (True/False, Yes/No, and/or) must NOT be stripped by UNIX_PATH_RE
  assert.equal(detector.detectDirection('True/False: مرحبا'), 'ltr');
  assert.equal(detector.detectDirection('Use Yes/No and/or مرحبا here.'), 'ltr');
  // Real file paths still stripped
  assert.equal(detector.detectDirection('افتح الملف ./config.json و src/components/App.tsx الآن.'), 'rtl');
  assert.equal(detector.detectDirection('راجع المسار /api/v1/users/profile ثم حدّث الإعدادات.'), 'rtl');

  // Extended Arabic letters (e.g. Persian پ U+067E, Supplement U+0750) inside parentheticals get anchored
  const RLM = '\u200F';
  assert.equal(detector.fixRtlProseText('مثال (پروژه GPT-4) API جديد'), `مثال (پروژه GPT-4)${RLM} API جديد`);

  // Raw Markdown stripping for prompt composers
  const rawPrompt = 'اشرح لي الكود التالي: ```js\nconst a = 1; function longEnglishName() { return true; }\n``` و `npm install --save-dev`';
  assert.equal(detector.detectDirection(detector.stripRawMarkdownCode(rawPrompt)), 'rtl');
});

test('mapTransformedSliceToOriginal restores flipped arrows cleanly and preserves genuine left arrows', () => {
  const original = 'Spam → ML و AI -> DL و حقاً ← أصل';
  const transformed = detector.fixRtlProseText(original);

  // Full range restores exact original (including ASCII -> and genuine ←)
  assert.equal(
    detector.mapTransformedSliceToOriginal(original, transformed, 0, transformed.length),
    original
  );

  // Partial slice over "Spam \u200F←\u200F ML" restores "Spam → ML"
  const mlEnd = transformed.indexOf('ML') + 2;
  assert.equal(
    detector.mapTransformedSliceToOriginal(original, transformed, 0, mlEnd),
    'Spam → ML'
  );

  // Partial slice over genuine "← أصل" keeps "← أصل" untouched (NOT flipped to →)
  const genuineStart = transformed.indexOf('حقاً');
  assert.equal(
    detector.mapTransformedSliceToOriginal(original, transformed, genuineStart, transformed.length),
    'حقاً ← أصل'
  );
});
