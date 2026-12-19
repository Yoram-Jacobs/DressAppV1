import fs from 'fs';
import path from 'path';

const REPO_ROOT = path.resolve(__dirname, '../../../../..');
const PKG_I18N_DIR = path.join(REPO_ROOT, 'packages/i18n');
const PKG_LOCALES = path.join(PKG_I18N_DIR, 'locales');
const PKG_LANGUAGES = path.join(PKG_I18N_DIR, 'languages.json');
const WEB_LOCALES = path.join(REPO_ROOT, 'apps/web/src/locales');
const WIKI_DIR = path.join(REPO_ROOT, 'wiki');
const PUB_WIKI_DIR = path.join(REPO_ROOT, 'apps/web/public/wiki');
const LEGAL_DIR = path.join(REPO_ROOT, 'apps/web/public/legal');

const LANGS = ['en', 'he', 'ar', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'ru', 'zh', 'ja', 'hi'];

function flattenLeafEntries(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj || {})) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      flattenLeafEntries(v, key, out);
    } else {
      out[key] = v;
    }
  }
  return out;
}

function extractPlaceholders(value) {
  if (typeof value !== 'string') return '';
  return [...value.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort().join(',');
}

describe('P2 Remediations — Canonical i18n, Wiki Sync, and Legal Version Parity', () => {
  test('packages/i18n is the sole canonical locale tree across all 13 languages', () => {
    // Shadow duplicate tree must never reappear
    expect(fs.existsSync(WEB_LOCALES)).toBe(false);

    // Shared language metadata lists all 13 supported languages
    const meta = JSON.parse(fs.readFileSync(PKG_LANGUAGES, 'utf8'));
    expect(meta.map((l) => l.code).sort()).toEqual([...LANGS].sort());

    const enJson = JSON.parse(fs.readFileSync(path.join(PKG_LOCALES, 'en.json'), 'utf8'));
    const enLeaves = flattenLeafEntries(enJson);
    const enKeys = Object.keys(enLeaves);
    const fallbackStringKeys = ['tag', 'tag_desc', 'occasion', 'occasion_desc', 'default', 'default_desc'];

    for (const lang of LANGS) {
      const raw = fs.readFileSync(path.join(PKG_LOCALES, `${lang}.json`), 'utf8');
      const json = JSON.parse(raw);
      const leaves = flattenLeafEntries(json);

      // 100% key coverage relative to English
      const missingFromEn = enKeys.filter((k) => !(k in leaves));
      expect({ lang, missingFromEn }).toEqual({ lang, missingFromEn: [] });

      // Zero empty string leaf values
      const emptyKeys = Object.entries(leaves)
        .filter(([, v]) => typeof v === 'string' && !v.trim())
        .map(([k]) => k);
      expect({ lang, emptyKeys }).toEqual({ lang, emptyKeys: [] });

      // Exact {{var}} placeholder parity with English
      const placeholderMismatches = enKeys.filter(
        (k) => extractPlaceholders(enLeaves[k]) !== extractPlaceholders(leaves[k])
      );
      expect({ lang, placeholderMismatches }).toEqual({ lang, placeholderMismatches: [] });

      // Absorbed dailyProposal.fallback strings & adjective list
      const fb = json.dailyProposal?.fallback;
      expect(fb).toBeDefined();
      for (const fk of fallbackStringKeys) {
        expect(typeof fb[fk]).toBe('string');
        expect(fb[fk].trim().length).toBeGreaterThan(0);
      }
      expect(Array.isArray(fb.adjs)).toBe(true);
      expect(fb.adjs.length).toBeGreaterThan(0);
      for (const adj of fb.adjs) {
        expect(typeof adj).toBe('string');
        expect(adj.trim().length).toBeGreaterThan(0);
      }
    }
  });

  test('wiki and apps/web/public/wiki are synchronized across all 13 languages without stale Gemini 2.5 references', () => {
    const enMdFiles = fs
      .readdirSync(path.join(WIKI_DIR, 'en'))
      .filter((f) => f.endsWith('.md'))
      .sort();

    for (const lang of LANGS) {
      const wDir = path.join(WIKI_DIR, lang);
      const pDir = path.join(PUB_WIKI_DIR, lang);
      const wFiles = fs.readdirSync(wDir).filter((f) => f.endsWith('.md')).sort();
      const pFiles = fs.readdirSync(pDir).filter((f) => f.endsWith('.md')).sort();

      expect(wFiles).toEqual(enMdFiles);
      expect(pFiles).toEqual(enMdFiles);

      for (const file of enMdFiles) {
        const wContent = fs.readFileSync(path.join(wDir, file), 'utf8').replace(/\r\n/g, '\n');
        const pContent = fs.readFileSync(path.join(pDir, file), 'utf8').replace(/\r\n/g, '\n');
        expect(pContent).toBe(wContent);
        expect(wContent).not.toMatch(/gemini[- ]2\.5/i);
      }
    }
  });

  test('legal markdown documents reference current app version 1.0.8 instead of 1.0.5', () => {
    const mdFiles = fs.readdirSync(LEGAL_DIR).filter((f) => f.endsWith('.md'));
    expect(mdFiles.length).toBeGreaterThanOrEqual(26);
    for (const f of mdFiles) {
      const content = fs.readFileSync(path.join(LEGAL_DIR, f), 'utf8');
      expect(content).not.toContain('1.0.5');
      expect(content).toContain('1.0.8');
    }
  });
});
