/**
 * Multilingual Unicode Word-Boundary Matcher for all 13 DressApp languages
 * (en, he, ar, es, fr, de, it, pt, nl, ru, zh, ja, ko).
 *
 * JavaScript `\b` is ASCII-only (`[A-Za-z0-9_]`), so `\bמקסי\b` or `\bмакси\b` or `\bفستان\b`
 * silently fails on non-ASCII scripts and accented Latin words (`décolleté`, `cinturón`).
 * This utility compiles Unicode-letter/number boundary regexes for space/delimiter-separated
 * scripts while allowing direct substring matching for unspaced CJK/Hangul scripts.
 */

const CJK_OR_HANGUL_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/;
const HEBREW_RE = /[\u0590-\u05ff]/;
const ARABIC_RE = /[\u0600-\u06ff]/;

export function escapeRegexFragment(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function formatSpaceTermPattern(rawTerm, escapeTerms) {
  const frag = escapeTerms ? escapeRegexFragment(rawTerm).replace(/\s+/g, '\\s+') : rawTerm;
  if (HEBREW_RE.test(rawTerm)) {
    return `[הוכלמשב]?${frag}`;
  }
  if (ARABIC_RE.test(rawTerm)) {
    return `(?:ال|و|ب|ل)?${frag}`;
  }
  return frag;
}

/**
 * Builds a single compiled `/iu` RegExp that safely matches all supplied terms with
 * Unicode boundaries `(?:^|[^\p{L}\p{N}])...(?=$|[^\p{L}\p{N}])` for alphabetic/abjad
 * languages and unspaced matching for CJK/Hangul.
 */
export function buildUnicodeTermRegex(terms = [], { escapeTerms = true, flags = 'iu' } = {}) {
  const cjkTerms = [];
  const boundedTerms = [];
  for (const t of terms) {
    if (!t) continue;
    const s = String(t).trim();
    if (!s) continue;
    if (CJK_OR_HANGUL_RE.test(s)) {
      cjkTerms.push(escapeTerms ? escapeRegexFragment(s) : s);
    } else {
      boundedTerms.push(formatSpaceTermPattern(s, escapeTerms));
    }
  }
  const parts = [];
  if (boundedTerms.length > 0) {
    parts.push(`(?:^|[^\\p{L}\\p{M}\\p{N}])(?:${boundedTerms.join('|')})(?=$|[^\\p{L}\\p{M}\\p{N}])`);
  }
  if (cjkTerms.length > 0) {
    parts.push(`(?:${cjkTerms.join('|')})`);
  }
  if (!parts.length) {
    return /(?!)/iu;
  }
  return new RegExp(parts.join('|'), flags);
}

/**
 * Helper predicate testing whether `text` matches a precompiled Unicode regex or term list.
 */
export function hasUnicodeTerm(text, matcherOrTerms) {
  if (!text) return false;
  const hay = String(text).toLowerCase();
  if (matcherOrTerms instanceof RegExp) {
    return matcherOrTerms.test(hay);
  }
  if (Array.isArray(matcherOrTerms)) {
    return buildUnicodeTermRegex(matcherOrTerms).test(hay);
  }
  return false;
}

/**
 * Wraps raw regex pattern alternatives (allowing character classes, `?`, `\s+`, etc.)
 * with Unicode word boundaries `(?:^|[^\p{L}\p{M}\p{N}])(?:...)(?=$|[^\p{L}\p{M}\p{N}])`
 * instead of ASCII `\b`.
 */
export function unicodeBoundaryRegex(patternSource, flags = 'iu') {
  return new RegExp(`(?:^|[^\\p{L}\\p{M}\\p{N}])(?:${patternSource})(?=$|[^\\p{L}\\p{M}\\p{N}])`, flags);
}
