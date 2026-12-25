export interface CatalogItem {
  id: string;
  title: string;
  url: string;
  type: string;
  category: string;
  subcategory?: string;
  authors: string;
  formats: string[];
  langName?: string;
  lang?: string;
  categorySlug?: string;
}

export type CatalogSortOption = 'title-asc' | 'title-desc' | 'category';

export interface CatalogFilterOptions {
  search?: string;
  selectedLang?: string;
  selectedCategory?: string;
  selectedFormat?: string;
  sortBy?: CatalogSortOption;
}

// Reusable collator instance for fast, locale-aware string comparison
const collator =
  typeof Intl !== 'undefined' && Intl.Collator
    ? new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })
    : null;

function compareStrings(a: string, b: string): number {
  // Ignore leading punctuation so titles like ".NET Book" or "¡Aprende!"
  // sort with the first letter instead of collecting at the top.
  const cleanA = (a || '').replace(/^[^\p{L}\p{N}]+/u, '');
  const cleanB = (b || '').replace(/^[^\p{L}\p{N}]+/u, '');
  if (collator) {
    return collator.compare(cleanA, cleanB);
  }
  return cleanA.localeCompare(cleanB);
}

/** Collapses the English edition variants into one "English" filter option. */
export function groupLanguageNames(languages: Array<string | undefined | null>): string[] {
  const unique = new Set<string>();
  for (const language of languages) {
    if (!language) continue;
    unique.add(language.startsWith('English') ? 'English' : language);
  }
  return [...unique].sort((a, b) => (collator ? collator.compare(a, b) : a.localeCompare(b)));
}

/**
 * Filters and sorts catalog items based on search query, language, category, format, and sort order.
 */
export function filterAndSortItems(
  items: CatalogItem[],
  filters: {
    search?: string;
    selectedLang?: string;
    selectedCategory?: string;
    selectedFormat?: string;
    sortBy?: 'title-asc' | 'title-desc' | 'category';
  } = {}
): CatalogItem[] {
  if (!Array.isArray(items)) return [];

  const {
    search = '',
    selectedLang = '',
    selectedCategory = '',
    selectedFormat = 'All',
    sortBy = 'title-asc',
  } = filters;

  let result = items;

  if (search && search.trim()) {
    const q = search.toLowerCase().trim();
    result = result.filter(
      (item) =>
        (item.title && item.title.toLowerCase().includes(q)) ||
        (item.category && item.category.toLowerCase().includes(q)) ||
        (item.authors && item.authors.toLowerCase().includes(q)) ||
        (item.subcategory && item.subcategory.toLowerCase().includes(q)) ||
        (item.langName && item.langName.toLowerCase().includes(q))
    );
  }

  if (selectedLang) {
    result = result.filter((item) =>
      selectedLang === 'English'
        ? (item.langName || '').startsWith('English')
        : item.langName === selectedLang
    );
  }

  if (selectedCategory) {
    result = result.filter((item) => item.category === selectedCategory);
  }

  if (selectedFormat && selectedFormat !== 'All') {
    const targetFmt = selectedFormat.toUpperCase();
    result = result.filter((item) =>
      item.formats && item.formats.some((f) => f.toUpperCase() === targetFmt)
    );
  }

  // Sort items
  return [...result].sort((a, b) => {
    if (sortBy === 'title-asc') {
      return compareStrings(a.title || '', b.title || '');
    }
    if (sortBy === 'title-desc') {
      return compareStrings(b.title || '', a.title || '');
    }
    if (sortBy === 'category') {
      const catCompare = compareStrings(a.category || '', b.category || '');
      if (catCompare !== 0) return catCompare;
      return compareStrings(a.title || '', b.title || '');
    }
    return 0;
  });
}
