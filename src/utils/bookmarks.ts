export interface BookmarkItem {
  id: string;
  title: string;
  url: string;
  type: string;
  category: string;
  subcategory?: string;
  authors: string;
  formats: string[];
  langName?: string;
  categorySlug?: string;
  savedAt: number;
}

/** Only http(s) destinations may ever be rendered as links. */
export function isSafeResourceUrl(url: unknown): url is string {
  return typeof url === 'string' && /^https?:\/\/\S+/i.test(url.trim());
}

export const STORAGE_KEY = 'devfreebooks-bookmarks';
export const LEGACY_STORAGE_KEY = 'reading-list';

export function getBookmarks(): BookmarkItem[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }

    // Maintain backward compatibility with legacy 'reading-list' key
    const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacyRaw) {
      const legacyParsed = JSON.parse(legacyRaw);
      if (Array.isArray(legacyParsed)) {
        return legacyParsed.map((entry: any) => {
          if (typeof entry === 'string') {
            return {
              id: entry,
              title: entry,
              url: '',
              type: 'books',
              category: 'General',
              authors: '',
              formats: ['WEB'],
              savedAt: Date.now(),
            };
          }
          return {
            id: String(entry.id || ''),
            title: String(entry.title || entry.id || ''),
            url: String(entry.url || ''),
            type: String(entry.type || 'books'),
            category: String(entry.category || 'General'),
            subcategory: entry.subcategory ? String(entry.subcategory) : undefined,
            authors: String(entry.authors || ''),
            formats: Array.isArray(entry.formats) ? entry.formats : ['WEB'],
            langName: entry.langName ? String(entry.langName) : undefined,
            categorySlug: entry.categorySlug ? String(entry.categorySlug) : undefined,
            savedAt: typeof entry.savedAt === 'number' ? entry.savedAt : Date.now(),
          };
        });
      }
    }
  } catch (e) {
    console.error('Failed to read bookmarks from localStorage', e);
  }
  return [];
}

export function isBookmarked(id: string): boolean {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return false;
  if (!id) return false;
  const list = getBookmarks();
  return list.some((item) => item.id === id);
}

export function saveBookmarks(items: BookmarkItem[]): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    // Keep legacy IDs in sync for backward compatibility
    localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(items.map((i) => i.id)));
    dispatchBookmarkUpdate(items);
  } catch (e) {
    console.error('Failed to save bookmarks', e);
  }
}

export function toggleBookmark(item: Omit<BookmarkItem, 'savedAt'>): boolean {
  const current = getBookmarks();
  const exists = current.some((b) => b.id === item.id);
  let updated: BookmarkItem[];
  let isAdded: boolean;

  if (exists) {
    updated = current.filter((b) => b.id !== item.id);
    isAdded = false;
  } else {
    updated = [{ ...item, savedAt: Date.now() }, ...current];
    isAdded = true;
  }

  saveBookmarks(updated);
  return isAdded;
}

export function removeBookmark(id: string): void {
  const current = getBookmarks();
  const updated = current.filter((b) => b.id !== id);
  saveBookmarks(updated);
}

export function clearBookmarks(): void {
  saveBookmarks([]);
}

export function dispatchBookmarkUpdate(items?: BookmarkItem[]): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  const bookmarks = items ?? getBookmarks();
  const count = bookmarks.length;
  const event =
    typeof CustomEvent !== 'undefined'
      ? new CustomEvent('reading-list-updated', {
          detail: {
            count,
            bookmarks,
          },
        })
      : ({
          type: 'reading-list-updated',
          detail: {
            count,
            bookmarks,
          },
        } as any);

  window.dispatchEvent(event);
}

export function exportBookmarksJSON(): string {
  const items = getBookmarks();
  return JSON.stringify(items, null, 2);
}

export function exportBookmarksMarkdown(): string {
  const items = getBookmarks();
  if (items.length === 0) return '# My DevFreeBooks Reading List\n\nNo bookmarks saved yet.';

  const lines = [
    '# My DevFreeBooks Reading List',
    `*Exported on ${new Date().toLocaleDateString()} — ${items.length} resources*\n`,
  ];

  const grouped: Record<string, BookmarkItem[]> = {};
  items.forEach((item) => {
    const key = (item.type || 'resources').toUpperCase();
    (grouped[key] = grouped[key] || []).push(item);
  });

  Object.entries(grouped).forEach(([type, list]) => {
    lines.push(`## ${type} (${list.length})`);
    list.forEach((item) => {
      const formats = item.formats && item.formats.length ? ` \`[${item.formats.join(', ')}]\`` : '';
      const authors = item.authors ? ` — *${item.authors}*` : '';
      const title = (item.title || 'Untitled').replace(/\[/g, '\\[').replace(/\]/g, '\\]');
      const url = (item.url || '').replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/\s/g, '%20');
      lines.push(`- [ ] [${title}](${url}) (${item.category || 'General'})${formats}${authors}`);
    });
    lines.push('');
  });

  return lines.join('\n').trimEnd();
}

export function importBookmarksJSON(jsonString: string): { success: boolean; count: number; error?: string } {
  try {
    const data = JSON.parse(jsonString);
    if (!Array.isArray(data)) {
      return { success: false, count: 0, error: 'Uploaded file is not a valid bookmark list.' };
    }

    const current = getBookmarks();
    const existingIds = new Set(current.map((i) => i.id));
    const validNewItems: BookmarkItem[] = [];

    for (const item of data) {
      if (validNewItems.length >= 5000) break;
      if (
        item &&
        typeof item === 'object' &&
        item.id &&
        item.title &&
        isSafeResourceUrl(item.url) &&
        !existingIds.has(String(item.id))
      ) {
        const id = String(item.id);
        validNewItems.push({
          id,
          title: String(item.title).slice(0, 500),
          url: String(item.url).trim(),
          type: String(item.type || 'books').slice(0, 32),
          category: String(item.category || 'General').slice(0, 120),
          subcategory: item.subcategory ? String(item.subcategory).slice(0, 120) : undefined,
          authors: item.authors ? String(item.authors).slice(0, 300) : '',
          formats: Array.isArray(item.formats)
            ? item.formats.filter((f: unknown) => typeof f === 'string').slice(0, 10)
            : ['WEB'],
          langName: item.langName ? String(item.langName).slice(0, 60) : undefined,
          categorySlug: item.categorySlug ? String(item.categorySlug).slice(0, 200) : undefined,
          savedAt: typeof item.savedAt === 'number' ? item.savedAt : Date.now(),
        });
        existingIds.add(id);
      }
    }

    const merged = [...validNewItems, ...current];
    saveBookmarks(merged);
    return { success: true, count: validNewItems.length };
  } catch (err: any) {
    return { success: false, count: 0, error: err?.message || 'Invalid JSON format' };
  }
}
