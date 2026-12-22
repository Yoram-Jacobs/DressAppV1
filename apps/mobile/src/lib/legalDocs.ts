/**
 * apps/mobile/src/lib/legalDocs.ts
 *
 * Fetches the full localized legal documents (Privacy Policy / Terms of Service)
 * served from the DressApp web host (`/legal/*.md`), matching the web app's
 * `useLegalPage` fallback logic.
 */

const LEGAL_BASE_URL = (
  process.env.EXPO_PUBLIC_BACKEND_URL ?? 'https://dressapp.co'
)
  .replace(/\/api\/?$/, '')
  .replace(/\/+$/, '');

export type LegalDocumentName = 'PRIVACY_POLICY' | 'TERMS_OF_SERVICE';

export async function fetchLegalDocument(
  filename: LegalDocumentName,
  language?: string
): Promise<string | null> {
  const lang = String(language || 'en')
    .split('-')[0]
    .toLowerCase();

  const paths =
    lang && lang !== 'en'
      ? [
          `${LEGAL_BASE_URL}/legal/${filename}_${lang}.md`,
          `${LEGAL_BASE_URL}/legal/${filename}.md`,
        ]
      : [`${LEGAL_BASE_URL}/legal/${filename}.md`];

  for (const url of paths) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const text = await res.text();
      const trimmed = text.trim();
      if (!trimmed) continue;
      // Guard against SPA HTML fallback responses
      if (/^<!doctype|^<html/i.test(trimmed)) continue;
      return text;
    } catch {
      // Try next fallback path
    }
  }

  return null;
}
