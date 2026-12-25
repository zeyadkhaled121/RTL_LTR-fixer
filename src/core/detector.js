/**
 * Hybrid Arabic/English direction detector & RTL prose symbol fixer tailored for
 * mixed-language AI model responses.
 * Pure, zero-dependency module (works in browser content scripts and Node.js unit tests).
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

  const URL_RE = /(?:https?:\/\/|www\.)[^\s<>()[\]{}"']+/gi;
  const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
  const CLI_FLAG_RE = /(?:^|[\s(])--[A-Za-z0-9][A-Za-z0-9_-]*(?:=[^\s)\]]+)?/g;
  const WIN_PATH_RE = /(?:^|\s)[A-Za-z]:\\[^\s"'`]+/g;
  // Matches real Unix/relative paths (leading /, ./, ../, 2+ slashes like a/b/c,
  // or a file path with an extension like src/index.ts), while preserving ordinary
  // prose slash pairs like "True/False", "Yes/No", "and/or", and "CI/CD".
  const UNIX_PATH_RE = /(?:^|\s)(?:\.{0,2}\/[A-Za-z0-9_./-]+|[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+|[A-Za-z0-9_.-]+\/[A-Za-z0-9_-]+\.[A-Za-z0-9]{1,6})(?=$|[\s,;:)\]"'])/g;

  const TOKEN_SPLIT_RE = /[\s,;!?\u060C\u061B\u061F()[\]{}"'«»“”‘’<>|+*=~^`]+/;
  const PAREN_GROUP_RE = /\([^()\n]{2,}\)/g;

  // Core English function/grammar words that distinguish true English prose sentences
  // (e.g. "The word مرحبا means hello") from Arabic sentences filled with English technical nouns.
  const ENGLISH_GRAMMAR_WORDS = new Set([
    'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
    'have', 'has', 'had', 'do', 'does', 'did',
    'will', 'would', 'shall', 'should', 'can', 'could', 'may', 'might', 'must',
    'to', 'of', 'in', 'for', 'on', 'with', 'from', 'by', 'about', 'into', 'than',
    'that', 'this', 'these', 'those', 'which', 'what', 'how', 'who', 'when', 'where', 'why',
    'means', 'mean', 'translate', 'say', 'says',
    'true', 'false', 'yes', 'no',
    'you', 'we', 'they', 'it', 'he', 'she', 'not', 'if', 'an', 'a', 'or', 'and', 'but', 'so'
  ]);

  const CODE_SYNTAX_RE = /[\/\\=<>(){}\[\];:$@%#&|^*~+`]|--[A-Za-z0-9]/;

  const RLM = '\u200F';
  const LRI = '\u2066';
  const PDI = '\u2069';

  const BIDI_CONTROL_RE = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

  const RTL_ARROW_FLIP_MAP = Object.freeze({
    '\u2192': '\u2190', // → -> ←
    '\u21D2': '\u21D0', // ⇒ -> ⇐
    '\u27F6': '\u27F5', // ⟶ -> ⟵
    '\u27F9': '\u27F8', // ⟹ -> ⟸
    '\u279C': '\u2190', // ➜ -> ←
    '\u2794': '\u2190', // ➔ -> ←
    '\u279D': '\u2190', // ➝ -> ←
    '\u279E': '\u2190', // ➞ -> ←
    '\u27A1': '\u2190', // ➡ -> ←
    '\u21A6': '\u2190', // ↦ -> ←
    '\u21E8': '\u21E6'  // ⇨ -> ⇦
  });

  const FLIPPABLE_ARROW_RE = /[\u2192\u21D2\u27F6\u27F9\u279C\u2794\u279D\u279E\u27A1\u21A6\u21E8]/g;
  const KEEP_ARROW_RE = /[\u2190\u21D0\u27F5\u27F8\u21E6\u2194\u21D4\u21C4\u21C6]/g;
  const ASCII_SINGLE_ARROW_RE = /(^|\s)->(?=\s|$)/g;
  const ASCII_DOUBLE_ARROW_RE = /(^|\s)=>(?=\s|$)/g;
  const PADDED_SEPARATOR_RE = /(\s)([|\u2014\u2013/])(?=\s)/g;
  const QUOTED_TEXT_RE = /("[^"\n]{2,}"|\u201C[^\u201D\n]{2,}\u201D)/g;
  const ARABIC_PAREN_BEFORE_LTR_RE = /(\([^()\n]*[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF][^()\n]*\)|\[[^\[\]\n]*[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF][^\[\]\n]*\])(?=\s+[A-Za-z0-9])/g;
  const LRI_SEGMENT_SPLIT_RE = /(\u2066[^\u2069]*\u2069)/g;

  // Raw Markdown fenced/inline code & LaTeX spans for unrendered user prompt composers
  const RAW_CODE_FENCE_RE = /```[\s\S]*?```/g;
  const RAW_INLINE_CODE_RE = /`[^`\n]+`/g;

  /**
   * Returns true if charCode is a strong Arabic-script letter (Arabic, Persian, Urdu, Kurdish).
   * Explicitly excludes Arabic-Indic digits, tashkeel/diacritics, punctuation, and tatweel.
   */
  function isArabicLetter(code) {
    if (code === 0x0640) return false; // Arabic tatweel (kashida)
    if (code >= 0x0620 && code <= 0x064A) return true;
    if (code >= 0x066E && code <= 0x06D3) return true;
    if (code === 0x06D5 || code === 0x06EE || code === 0x06EF) return true;
    if (code >= 0x06FA && code <= 0x06FF) return true;
    if (code >= 0x0750 && code <= 0x077F) return true; // Arabic Supplement
    if (code >= 0x08A0 && code <= 0x08FF) return true; // Arabic Extended-A
    if (code >= 0xFB50 && code <= 0xFDFF) return true; // Arabic Presentation Forms-A
    if (code >= 0xFE70 && code <= 0xFEFF) return true; // Arabic Presentation Forms-B
    return false;
  }

  /**
   * Returns true if charCode is a strong Latin letter.
   */
  function isLatinLetter(code) {
    if (code >= 0x0041 && code <= 0x005A) return true; // A-Z
    if (code >= 0x0061 && code <= 0x007A) return true; // a-z
    if (code >= 0x00C0 && code <= 0x024F && code !== 0x00D7 && code !== 0x00F7) return true;
    return false;
  }

  /**
   * Strips raw URLs, emails, CLI flags, and file paths so technical noise in plain text
   * does not trick an Arabic sentence into classifying as LTR.
   */
  function stripNonProsePatterns(text) {
    if (!text) return '';
    return text
      .replace(URL_RE, ' ')
      .replace(EMAIL_RE, ' ')
      .replace(WIN_PATH_RE, ' ')
      .replace(UNIX_PATH_RE, ' ')
      .replace(CLI_FLAG_RE, ' ');
  }

  /**
   * Strips raw Markdown code fences & inline backtick spans before direction scoring
   * (used for plain-text prompt composers and unrendered user bubbles).
   */
  function stripRawMarkdownCode(text) {
    if (!text || typeof text !== 'string') return '';
    return text
      .replace(RAW_CODE_FENCE_RE, ' ')
      .replace(RAW_INLINE_CODE_RE, ' ');
  }

  /**
   * Trims trailing sentence '.' or ':' only — never leading '.' (e.g. ".env", ".gitignore")
   * or leading ':' (e.g. ":root") or internal dots (e.g. "Next.js").
   */
  function stripTrailingSentencePunct(token) {
    if (!token || token.length <= 1) return token;
    let end = token.length;
    while (end > 1 && (token.charCodeAt(end - 1) === 0x2E || token.charCodeAt(end - 1) === 0x3A)) {
      end--;
    }
    return end === token.length ? token : token.slice(0, end);
  }

  /**
   * Checks whether a Latin token looks like a technical identifier, acronym, or version
   * (e.g. useEffect, JavaScript, API, HTTP, Next.js, snake_case, flex-col, v2.0, .env).
   */
  function isTechnicalLatinToken(token) {
    if (!token) return false;
    // Contains code punctuation or digits alongside Latin letters
    if (/[_./:\\@#$0-9-]/.test(token)) {
      return true;
    }

    let upperCount = 0;
    let lowerCount = 0;
    let hasInternalUpper = false;

    for (let i = 0; i < token.length; i++) {
      const code = token.charCodeAt(i);
      if (code >= 0x0041 && code <= 0x005A) {
        upperCount++;
        if (i > 0) hasInternalUpper = true;
      } else if (code >= 0x0061 && code <= 0x007A) {
        lowerCount++;
      }
    }

    // ALL_CAPS acronym of 2+ letters (API, HTTP, SQL, RTL, LTR, JSON, DOM)
    if (upperCount >= 2 && lowerCount === 0) {
      return true;
    }

    // camelCase or PascalCase with internal uppercase (useEffect, JavaScript, TypeScript, ChatGPT)
    if (hasInternalUpper && lowerCount > 0) {
      return true;
    }

    return false;
  }

  /**
   * Analyzes text and returns detailed counts plus a normalized RTL score in [0, 1].
   */
  function analyzeText(rawText) {
    const cleaned = stripNonProsePatterns(typeof rawText === 'string' ? rawText : '');
    const textHasArabic = hasArabicScript(cleaned);

    // Build character mask for pure-English parenthesized glosses/lists (e.g. "(Lecture Roadmap)",
    // "(Facebook, Microsoft, Google)") when the surrounding sentence contains Arabic prose.
    const parenMask = textHasArabic ? new Uint8Array(cleaned.length) : null;
    if (parenMask) {
      PAREN_GROUP_RE.lastIndex = 0;
      let m;
      while ((m = PAREN_GROUP_RE.exec(cleaned)) !== null) {
        if (!hasArabicScript(m[0]) && hasLatinScript(m[0])) {
          parenMask.fill(1, m.index, m.index + m[0].length);
        }
      }
    }

    let totalArChars = 0;
    let totalEnChars = 0;
    let weightedEnChars = 0;
    let arWordScore = 0;
    let enWordScore = 0;
    let arWordCount = 0;
    let enGrammarOutsideParens = 0;
    let firstStrongDir = null;

    let idx = 0;
    const len = cleaned.length;
    while (idx < len) {
      while (idx < len && TOKEN_SPLIT_RE.test(cleaned[idx])) {
        idx++;
      }
      if (idx >= len) break;

      const start = idx;
      while (idx < len && !TOKEN_SPLIT_RE.test(cleaned[idx])) {
        idx++;
      }
      const rawToken = cleaned.slice(start, idx);
      if (!rawToken) continue;

      const token = stripTrailingSentencePunct(rawToken);
      if (!token) continue;

      let arChars = 0;
      let enChars = 0;
      let tokenFirstStrong = null;

      for (let i = 0; i < token.length; i++) {
        const code = token.charCodeAt(i);
        if (isArabicLetter(code)) {
          arChars++;
          if (!tokenFirstStrong) tokenFirstStrong = 'rtl';
        } else if (isLatinLetter(code)) {
          enChars++;
          if (!tokenFirstStrong) tokenFirstStrong = 'ltr';
        }
      }

      if (arChars === 0 && enChars === 0) continue;

      if (!firstStrongDir) {
        firstStrongDir = tokenFirstStrong;
      }

      if (arChars > 0) {
        totalArChars += arChars;
        arWordScore += 1.0;
        arWordCount++;
        if (enChars > 0) {
          totalEnChars += enChars;
          weightedEnChars += enChars * 0.25;
        }
      } else {
        totalEnChars += enChars;
        const inEnglishParenGloss = Boolean(parenMask && parenMask[start] === 1);

        // Handle ordinary prose slash pairs like "True/False" or "and/or" without treating
        // them as technical file paths while still down-weighting acronyms like "CI/CD".
        const slashParts = token.indexOf('/') !== -1 ? token.split('/').filter(Boolean) : null;
        if (slashParts && slashParts.length === 2 && !token.startsWith('/') && !token.endsWith('/')) {
          let partW = 0;
          let partC = 0;
          for (let p = 0; p < slashParts.length; p++) {
            const sub = slashParts[p];
            const subLower = sub.toLowerCase();
            const subGrammar = ENGLISH_GRAMMAR_WORDS.has(subLower);
            if (!inEnglishParenGloss && subGrammar) {
              enGrammarOutsideParens++;
            }
            const subTech = isTechnicalLatinToken(sub);
            let sw = 1.0;
            let sc = 1.0;
            if (inEnglishParenGloss || subTech) {
              sw = 0.3;
              sc = 0.35;
            } else if (textHasArabic && !subGrammar && sub.length > 1 &&
                       sub.charCodeAt(0) >= 0x0041 && sub.charCodeAt(0) <= 0x005A) {
              sw = 0.55;
              sc = 0.6;
            }
            partW += sw;
            partC += sub.length * sc;
          }
          enWordScore += partW;
          weightedEnChars += partC;
          continue;
        }

        const isTech = isTechnicalLatinToken(token);
        const lower = token.toLowerCase();
        const isGrammar = ENGLISH_GRAMMAR_WORDS.has(lower);

        if (!inEnglishParenGloss && isGrammar) {
          enGrammarOutsideParens++;
        }

        let wWeight = 1.0;
        let cWeight = 1.0;
        if (inEnglishParenGloss || isTech) {
          wWeight = 0.3;
          cWeight = 0.35;
        } else if (textHasArabic && !isGrammar && token.length > 1 &&
                   token.charCodeAt(0) >= 0x0041 && token.charCodeAt(0) <= 0x005A) {
          // Title-Case English technical noun/proper noun inside Arabic prose (e.g. "Supervised", "Classification")
          wWeight = 0.55;
          cWeight = 0.6;
        }

        enWordScore += wWeight;
        weightedEnChars += enChars * cWeight;
      }
    }

    const totalStrongChars = totalArChars + totalEnChars;
    if (totalStrongChars === 0) {
      return {
        direction: 'neutral',
        score: 0.5,
        totalArChars: 0,
        totalEnChars: 0,
        totalStrongChars: 0,
        arWordCount: 0,
        firstStrongDir: null
      };
    }

    if (totalArChars === 0) {
      return {
        direction: 'ltr',
        score: 0,
        totalArChars: 0,
        totalEnChars,
        totalStrongChars,
        arWordCount: 0,
        firstStrongDir
      };
    }

    if (totalEnChars === 0) {
      return {
        direction: 'rtl',
        score: 1,
        totalArChars,
        totalEnChars: 0,
        totalStrongChars,
        arWordCount,
        firstStrongDir
      };
    }

    const wordDenom = arWordScore + enWordScore;
    const charDenom = totalArChars + weightedEnChars;
    const wordRatio = wordDenom > 0 ? arWordScore / wordDenom : 0;
    const charRatio = charDenom > 0 ? totalArChars / charDenom : 0;

    let score = 0.65 * wordRatio + 0.35 * charRatio;
    if (firstStrongDir === 'rtl') {
      score += 0.08;
    } else if (firstStrongDir === 'ltr') {
      score -= 0.05;
    }

    if (arWordCount >= 2 && totalArChars >= 6 && enGrammarOutsideParens === 0) {
      score += 0.25;
    }

    if (score < 0) score = 0;
    if (score > 1) score = 1;

    return {
      direction: score >= 0.38 ? 'rtl' : 'ltr',
      score,
      totalArChars,
      totalEnChars,
      totalStrongChars,
      arWordCount,
      firstStrongDir
    };
  }

  /**
   * Detects base text direction ('rtl' | 'ltr' | 'neutral') with optional streaming hysteresis.
   */
  function detectDirection(text, options) {
    const analysis = analyzeText(text);
    if (analysis.direction === 'neutral') return 'neutral';
    if (analysis.totalArChars === 0) return 'ltr';
    if (analysis.totalEnChars === 0) return 'rtl';

    const previousDir = options && options.previousDir;

    if (previousDir && analysis.totalStrongChars >= 12) {
      if (previousDir === 'rtl') {
        return analysis.score < 0.32 ? 'ltr' : 'rtl';
      }
      if (previousDir === 'ltr') {
        return analysis.score > 0.44 ? 'rtl' : 'ltr';
      }
    }

    return analysis.score >= 0.38 ? 'rtl' : 'ltr';
  }

  /**
   * Determines whether an inline <code> element should be strictly forced to dir="ltr".
   */
  function shouldForceLtrInlineCode(text) {
    if (!text || typeof text !== 'string') return true;
    let hasArabic = false;
    let hasLatin = false;

    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (isArabicLetter(code)) {
        hasArabic = true;
      } else if (isLatinLetter(code)) {
        hasLatin = true;
      }
    }

    if (!hasArabic) return true;
    if (hasLatin) return true;
    if (CODE_SYNTAX_RE.test(text)) return true;
    return false;
  }

  function stripBidiControls(text) {
    if (!text || typeof text !== 'string') return '';
    return text.replace(BIDI_CONTROL_RE, '');
  }

  function hasArabicScript(text) {
    for (let i = 0; i < text.length; i++) {
      if (isArabicLetter(text.charCodeAt(i))) return true;
    }
    return false;
  }

  function hasLatinScript(text) {
    for (let i = 0; i < text.length; i++) {
      if (isLatinLetter(text.charCodeAt(i))) return true;
    }
    return false;
  }

  /**
   * Fixes UAX #9 bidi hazards inside RTL prose text nodes without adding wrapper elements.
   * Guaranteed idempotent: fixRtlProseText(fixRtlProseText(s)) === fixRtlProseText(s).
   */
  function fixRtlProseText(text) {
    if (!text || typeof text !== 'string') return text;

    let out = text;

    // 1. Isolate pure-Latin double-quoted phrases with LRI...PDI (skip if already wrapped)
    out = out.replace(QUOTED_TEXT_RE, (match, _g1, offset, full) => {
      if (offset > 0 && full.charCodeAt(offset - 1) === 0x2066) {
        return match;
      }
      if (hasLatinScript(match) && !hasArabicScript(match)) {
        return LRI + match + PDI;
      }
      return match;
    });

    // Apply arrow/separator/parenthesis transforms only outside LRI...PDI English quote segments
    const segments = out.split(LRI_SEGMENT_SPLIT_RE);
    for (let i = 0; i < segments.length; i++) {
      let seg = segments[i];
      if (!seg || seg.charCodeAt(0) === 0x2066) continue;

      // 2. Mirror ASCII prose arrows (-> and =>) when surrounded by whitespace/boundaries
      seg = seg.replace(ASCII_SINGLE_ARROW_RE, '$1' + RLM + '\u2190' + RLM);
      seg = seg.replace(ASCII_DOUBLE_ARROW_RE, '$1' + RLM + '\u21D0' + RLM);

      // 3. Mirror Unicode right-pointing arrows to left-pointing RTL arrows + RLM boundaries
      seg = seg.replace(FLIPPABLE_ARROW_RE, (ch) => RLM + (RTL_ARROW_FLIP_MAP[ch] || '\u2190') + RLM);

      // 4. Wrap existing left-pointing & bidirectional arrows in RLM boundaries without flipping
      seg = seg.replace(KEEP_ARROW_RE, (ch) => RLM + ch + RLM);

      // 5. Wrap space-padded neutral separators ( | , — , – , / ) in RLM
      seg = seg.replace(PADDED_SEPARATOR_RE, '$1' + RLM + '$2' + RLM);

      // 6. Anchor closing parenthesis/bracket of Arabic-containing parentheticals
      //    (e.g. "(زي GPT-4) API") without splitting pure-English phrases like "Timeline of (Deep) Learning".
      seg = seg.replace(ARABIC_PAREN_BEFORE_LTR_RE, '$1' + RLM);

      // Deduplicate any adjacent RLMs so repeated runs are strictly idempotent
      seg = seg.replace(/\u200F{2,}/g, RLM);
      segments[i] = seg;
    }

    return segments.join('');
  }

  /**
   * Maps a character slice [startOffset, endOffset] within a transformed text node
   * cleanly back to the exact corresponding slice in the original untransformed string.
   * Preserves genuine unflipped ← arrows while accurately restoring flipped → / -> / =>.
   */
  function mapTransformedSliceToOriginal(original, transformed, startOffset, endOffset) {
    if (typeof original !== 'string' || typeof transformed !== 'string') {
      return '';
    }
    const tLen = transformed.length;
    const s = Math.max(0, Math.min(typeof startOffset === 'number' ? startOffset : 0, tLen));
    const e = Math.max(s, Math.min(typeof endOffset === 'number' ? endOffset : tLen, tLen));

    if (s === 0 && e === tLen) {
      return original;
    }

    const origStartAt = new Int32Array(tLen + 1);
    const origEndAt = new Int32Array(tLen + 1);
    let oi = 0;
    let ti = 0;
    const oLen = original.length;

    while (ti < tLen) {
      const tCh = transformed[ti];
      // Injected bidi controls that were not present in original at oi
      if ((tCh === RLM || tCh === LRI || tCh === PDI) && (oi >= oLen || original[oi] !== tCh)) {
        origStartAt[ti] = oi;
        origEndAt[ti] = oi;
        ti++;
        continue;
      }

      if (oi < oLen && original[oi] === tCh) {
        origStartAt[ti] = oi;
        origEndAt[ti] = oi + 1;
        oi++;
        ti++;
        continue;
      }

      // 2-char ASCII arrow (-> or =>) compressed into 1-char Unicode arrow (← or ⇐)
      if (
        oi + 1 < oLen &&
        ((tCh === '\u2190' && original[oi] === '-' && original[oi + 1] === '>') ||
         (tCh === '\u21D0' && original[oi] === '=' && original[oi + 1] === '>'))
      ) {
        origStartAt[ti] = oi;
        origEndAt[ti] = oi + 2;
        oi += 2;
        ti++;
        continue;
      }

      // 1-char Unicode arrow mirrored to 1-char RTL arrow
      if (oi < oLen && RTL_ARROW_FLIP_MAP[original[oi]] === tCh) {
        origStartAt[ti] = oi;
        origEndAt[ti] = oi + 1;
        oi++;
        ti++;
        continue;
      }

      // Fallback alignment step
      origStartAt[ti] = oi;
      origEndAt[ti] = Math.min(oLen, oi + 1);
      if (oi < oLen) oi++;
      ti++;
    }
    origStartAt[tLen] = oLen;
    origEndAt[tLen] = oLen;

    const mappedStart = origStartAt[s];
    const mappedEnd = e === tLen ? oLen : origStartAt[e];
    if (mappedEnd < mappedStart) {
      return stripBidiControls(transformed.slice(s, e));
    }
    return original.slice(mappedStart, mappedEnd);
  }

  return {
    isArabicLetter,
    isLatinLetter,
    stripNonProsePatterns,
    stripRawMarkdownCode,
    stripTrailingSentencePunct,
    stripBidiControls,
    isTechnicalLatinToken,
    analyzeText,
    detectDirection,
    shouldForceLtrInlineCode,
    fixRtlProseText,
    mapTransformedSliceToOriginal
  };
});
