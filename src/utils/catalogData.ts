import type { CatalogItem } from './catalogFilters';

/**
 * Compact wire format for client-facing catalog bundles.
 *
 * Every row is positional (no repeated keys), formats are joined with `|`,
 * and category names are mapped to URL slugs once in `s` instead of on
 * every item. This roughly halves the raw JSON compared to an array of
 * objects while keeping the payload trivially decodable in the browser.
 */
export interface PackedCatalog {
  v: 1;
  s: Record<string, string>;
  r: string[][];
}

export const CATALOG_CACHE_KEY = 'devfreebooks-catalog-cache-v1';

export function packCatalog(items: CatalogItem[]): PackedCatalog {
  const slugs: Record<string, string> = {};
  const rows: string[][] = [];

  for (const item of items) {
    const category = item.category || '';
    if (category && item.categorySlug && !(category in slugs)) {
      slugs[category] = item.categorySlug;
    }
    const formats =
      Array.isArray(item.formats) && item.formats.length > 0 ? item.formats : ['WEB'];
    rows.push([
      String(item.id ?? ''),
      String(item.title ?? ''),
      String(item.url ?? ''),
      String(item.type ?? ''),
      category,
      item.subcategory ? String(item.subcategory) : '',
      item.authors ? String(item.authors) : '',
      formats.join('|'),
      item.langName ? String(item.langName) : '',
    ]);
  }

  return { v: 1, s: slugs, r: rows };
}

export function unpackCatalog(packed: PackedCatalog): CatalogItem[] {
  if (!packed || packed.v !== 1 || !Array.isArray(packed.r)) {
    throw new Error('Unsupported catalog bundle format');
  }
  const slugs = packed.s || {};
  return packed.r.map((row) => {
    const category = row[4] || '';
    return {
      id: row[0] || '',
      title: row[1] || '',
      url: row[2] || '',
      type: row[3] || '',
      category,
      subcategory: row[5] || undefined,
      authors: row[6] || 'Community Contributed',
      formats: row[7] ? row[7].split('|').filter(Boolean) : ['WEB'],
      langName: row[8] || undefined,
      categorySlug: slugs[category] || undefined,
    };
  });
}

/** Decodes either a packed bundle or a legacy array-of-objects payload. */
export function decodeCatalog(data: unknown): CatalogItem[] {
  if (Array.isArray(data)) return data as CatalogItem[];
  return unpackCatalog(data as PackedCatalog);
}

const catalogCache = new Map<string, Promise<CatalogItem[]>>();

/**
 * Fetches and decodes a catalog bundle, sharing one in-flight promise per URL.
 * Failed requests are evicted so retries hit the network again.
 */
export function fetchCatalog(url: string): Promise<CatalogItem[]> {
  let promise = catalogCache.get(url);
  if (!promise) {
    promise = fetch(url)
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        return decodeCatalog(data);
      })
      .catch((err) => {
        catalogCache.delete(url);
        throw err;
      });
    catalogCache.set(url, promise);
  }
  return promise;
}

export function clearCatalogCache(url?: string): void {
  if (url) catalogCache.delete(url);
  else catalogCache.clear();
}
