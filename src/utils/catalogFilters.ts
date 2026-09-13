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
  if (collator) {
    return collator.compare(a, b);
  }
  return a.localeCompare(b);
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
        (item.subcategory && item.subcategory.toLowerCase().includes(q))
    );
  }

  if (selectedLang) {
    result = result.filter((item) => item.langName === selectedLang);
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
