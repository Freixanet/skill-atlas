/**
 * Pure utilities & server-side Open Library lookup for real book covers.
 * Strictly allowlists cover hostnames (covers.openlibrary.org) to prevent
 * untrusted image hosts or SSRF.
 */

const ALLOWED_COVER_HOST = 'covers.openlibrary.org';

export interface OpenLibraryDoc {
  title?: string;
  author_name?: string[];
  cover_i?: number;
  isbn?: string[];
}

/**
 * Strips accents, parenthetical annotations (e.g. "(Edición abierta Harvard HSPH)"),
 * and excess punctuation so Open Library search queries match reliably.
 */
export function cleanBookTitle(rawTitle: string): string {
  return rawTitle
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/["'«»]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

/**
 * Extracts the first author's primary surname from strings such as:
 * "Kohavi, Tang & Xu (2020)" -> "Kohavi"
 * "Imbens & Rubin (2015)" -> "Imbens"
 * "Hernán & Robins (2024)" -> "Hernan"
 */
export function extractPrimaryAuthorSurname(authorYear: string): string {
  const withoutYear = authorYear
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)/g, '')
    .replace(/\bet\s+al\.?/gi, '')
    .trim();

  const firstAuthor = withoutYear.split(/[,&/;]|\band\b|\by\b/i)[0]?.trim() ?? '';
  if (!firstAuthor) return '';

  // If "First Last", prefer last word; if already a single surname ("Kohavi"), keep it.
  const parts = firstAuthor.split(/\s+/).filter(Boolean);
  const candidate = parts.length > 1 ? parts[parts.length - 1] : parts[0];
  return candidate.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 50);
}

/**
 * Validates that a cover URL is a safe HTTPS URL on the explicit Open Library covers host.
 */
export function isAllowedCoverUrl(url: string | undefined | null): url is string {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === ALLOWED_COVER_HOST &&
      /^\/b\/(id|isbn)\/[a-zA-Z0-9-]+-(S|M|L)\.jpg$/.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

/**
 * Picks the best matching Open Library document that has a numeric cover_i ID.
 */
export function pickCoverIdFromOpenLibraryDocs(
  docs: OpenLibraryDoc[] | undefined,
  expectedSurname: string
): number | null {
  if (!Array.isArray(docs) || docs.length === 0) return null;

  const lowerSurname = expectedSurname.toLowerCase();

  // Prefer a doc with both cover_i and matching author surname
  if (lowerSurname.length >= 3) {
    const authorMatch = docs.find((doc) => {
      if (typeof doc.cover_i !== 'number' || doc.cover_i <= 0) return false;
      const authors = (doc.author_name ?? []).join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      return authors.includes(lowerSurname);
    });
    if (authorMatch?.cover_i) return authorMatch.cover_i;
  }

  // Fallback to first doc with a valid cover_i
  const anyWithCover = docs.find((doc) => typeof doc.cover_i === 'number' && doc.cover_i > 0);
  return anyWithCover?.cover_i ?? null;
}

export function buildOpenLibraryCoverUrl(coverId: number, size: 'M' | 'L' = 'M'): string {
  const safeId = Math.floor(Math.abs(coverId));
  return `https://${ALLOWED_COVER_HOST}/b/id/${safeId}-${size}.jpg`;
}

// Simple server-side in-memory cache so repeated lookups are instant
const serverCoverCache = new Map<string, string | null>();

async function queryOpenLibrary(params: URLSearchParams, expectedSurname: string): Promise<string | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(`https://openlibrary.org/search.json?${params.toString()}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
      cache: 'force-cache',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { docs?: OpenLibraryDoc[] };
    const coverId = pickCoverIdFromOpenLibraryDocs(data.docs, expectedSurname);
    if (!coverId) return null;
    const url = buildOpenLibraryCoverUrl(coverId, 'M');
    return isAllowedCoverUrl(url) ? url : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Resolves a real book cover URL via Open Library Search API (server-side only).
 * Returns null gracefully if the source is an unpublished paper, law, or has no cover.
 */
export async function lookupBookCoverUrl(title: string, authorYear = ''): Promise<string | null> {
  const cleanedTitle = cleanBookTitle(title);
  if (cleanedTitle.length < 3) return null;

  const surname = extractPrimaryAuthorSurname(authorYear);
  const cacheKey = `${cleanedTitle.toLowerCase()}|${surname.toLowerCase()}`;
  if (serverCoverCache.has(cacheKey)) {
    return serverCoverCache.get(cacheKey) ?? null;
  }

  // Pass 1: Structured title + author search
  const p1 = new URLSearchParams({
    title: cleanedTitle,
    limit: '4',
    fields: 'title,author_name,cover_i',
  });
  if (surname.length >= 3) {
    p1.set('author', surname);
  }

  let coverUrl = await queryOpenLibrary(p1, surname);

  // Pass 2: Shorter main title (before colon) + surname via general query `q`
  if (!coverUrl) {
    const mainTitle = cleanedTitle.split(':')[0]?.trim() || cleanedTitle;
    const q = [mainTitle, surname].filter(Boolean).join(' ').trim();
    if (q.length >= 4) {
      const p2 = new URLSearchParams({
        q,
        limit: '5',
        fields: 'title,author_name,cover_i',
      });
      coverUrl = await queryOpenLibrary(p2, surname);
    }
  }

  // Cap cache size to avoid unbounded memory growth
  if (serverCoverCache.size > 500) {
    serverCoverCache.clear();
  }
  serverCoverCache.set(cacheKey, coverUrl);
  return coverUrl;
}
