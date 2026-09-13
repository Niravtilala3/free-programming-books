# DevFreeBooks Usability & Performance Upgrade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transform DevFreeBooks into a high-performance, responsive catalog by partitioning data into type-specific bundles, replacing full-DOM dumps with a hybrid SSR React island (`ResourceCatalog.tsx`), and implementing a unified reactive bookmarking/reading list system with live navbar counters and export/import.

**Architecture:** 
- Parse pipeline partitions repository markdown data into `books.json`, `courses.json`, `casts.json`, `more.json`, and `search-index.json`.
- Listing pages statically server-render the first 24–30 cards for SEO and instant FCP, hydrated by `<ResourceCatalog client:load />` which handles client-side filtering, sorting, batched pagination, and two-way URL query synchronization.
- Bookmarking stores rich metadata in `localStorage` under `devfreebooks-bookmarks` (with legacy migration), syncing across components, modal, and navbar via a custom `reading-list-updated` window event.

**Tech Stack:** Astro 5, React 19, Tailwind CSS 3, TypeScript, Fuse.js, Lucide icons / inline SVG.

---

### Task 1: Data Pipeline Partitioning in `scripts/parse-repo.js`

**Files:**
- Modify: `scripts/parse-repo.js:240-298`

- [ ] **Step 1: Update `scripts/parse-repo.js` to output type-specific JSON files and `search-index.json`**

Modify `scripts/parse-repo.js` around line 280 to generate separate type-specific bundles and a minified search index:

```javascript
  // Ensure target directories exist
  const dataDirSrc = path.join(rootDir, 'src', 'data');
  const dataDirPub = path.join(rootDir, 'public', 'data');

  fs.mkdirSync(dataDirSrc, { recursive: true });
  fs.mkdirSync(dataDirPub, { recursive: true });

  // Type-specific datasets
  const books = uniqueCatalog.filter((item) => item.type === 'books');
  const courses = uniqueCatalog.filter((item) => item.type === 'courses');
  const casts = uniqueCatalog.filter((item) => item.type === 'casts');
  const more = uniqueCatalog.filter((item) => item.type === 'more');

  // Lightweight search index
  const searchIndex = uniqueCatalog.map((item) => ({
    id: item.id,
    title: item.title,
    url: item.url,
    type: item.type,
    category: item.category,
    subcategory: item.subcategory,
    authors: item.authors,
    formats: item.formats,
    langName: item.langName
  }));

  // Write files
  fs.writeFileSync(path.join(dataDirSrc, 'catalog.json'), JSON.stringify(uniqueCatalog, null, 2));
  fs.writeFileSync(path.join(dataDirSrc, 'meta.json'), JSON.stringify(meta, null, 2));

  fs.writeFileSync(path.join(dataDirPub, 'catalog.json'), JSON.stringify(uniqueCatalog));
  fs.writeFileSync(path.join(dataDirPub, 'meta.json'), JSON.stringify(meta, null, 2));
  fs.writeFileSync(path.join(dataDirPub, 'books.json'), JSON.stringify(books));
  fs.writeFileSync(path.join(dataDirPub, 'courses.json'), JSON.stringify(courses));
  fs.writeFileSync(path.join(dataDirPub, 'casts.json'), JSON.stringify(casts));
  fs.writeFileSync(path.join(dataDirPub, 'more.json'), JSON.stringify(more));
  fs.writeFileSync(path.join(dataDirPub, 'search-index.json'), JSON.stringify(searchIndex));

  console.log(`Successfully parsed ${uniqueCatalog.length} resources!`);
  console.log(`- books: ${books.length}`);
  console.log(`- courses: ${courses.length}`);
  console.log(`- casts: ${casts.length}`);
  console.log(`- more: ${more.length}`);
  console.log(`Saved type bundles & search-index to public/data/`);
```

- [ ] **Step 2: Run script and verify output files**

Run:
```bash
node scripts/parse-repo.js
```
Expected output:
- `Successfully parsed 10585 resources!`
- Verified files created in `public/data/`: `books.json`, `courses.json`, `casts.json`, `more.json`, `search-index.json`.

Verify file sizes:
```bash
ls -lh public/data/*.json
```

- [ ] **Step 3: Commit changes**

```bash
git add scripts/parse-repo.js public/data/
git commit -m "feat(data): partition catalog into type bundles and search index"
```

---

### Task 2: Centralized Bookmarks Store & Toast Utilities

**Files:**
- Create: `src/utils/bookmarks.ts`
- Create: `src/utils/toast.ts`
- Create: `tests/bookmarks.test.mjs`

- [ ] **Step 1: Create `src/utils/bookmarks.ts`**

```typescript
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
  savedAt: number;
}

const STORAGE_KEY = 'devfreebooks-bookmarks';
const LEGACY_STORAGE_KEY = 'reading-list';

export function getBookmarks(): BookmarkItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {
    console.error('Failed to read bookmarks from localStorage', e);
  }
  return [];
}

export function isBookmarked(id: string): boolean {
  if (typeof window === 'undefined' || !id) return false;
  const list = getBookmarks();
  return list.some((item) => item.id === id);
}

export function saveBookmarks(items: BookmarkItem[]): void {
  if (typeof window === 'undefined') return;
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

export function dispatchBookmarkUpdate(items: BookmarkItem[] = getBookmarks()): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('reading-list-updated', {
      detail: {
        count: items.length,
        bookmarks: items,
      },
    })
  );
}

export function exportBookmarksJSON(): string {
  const items = getBookmarks();
  return JSON.stringify(items, null, 2);
}

export function exportBookmarksMarkdown(): string {
  const items = getBookmarks();
  if (items.length === 0) return '# DevFreeBooks Reading List\n\nNo bookmarks saved yet.';

  const lines = [
    '# My DevFreeBooks Reading List',
    `*Exported on ${new Date().toLocaleDateString()} — ${items.length} resources*\n`,
  ];

  const grouped: Record<string, BookmarkItem[]> = {};
  items.forEach((item) => {
    const key = item.type.toUpperCase();
    (grouped[key] = grouped[key] || []).push(item);
  });

  Object.entries(grouped).forEach(([type, list]) => {
    lines.push(`## ${type} (${list.length})`);
    list.forEach((item) => {
      const formats = item.formats.length ? ` \`[${item.formats.join(', ')}]\`` : '';
      const authors = item.authors ? ` — *${item.authors}*` : '';
      lines.push(`- [ ] [${item.title}](${item.url}) (${item.category})${formats}${authors}`);
    });
    lines.push('');
  });

  return lines.join('\n');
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

    data.forEach((item: any) => {
      if (item && item.id && item.title && item.url) {
        if (!existingIds.has(item.id)) {
          validNewItems.push({
            id: String(item.id),
            title: String(item.title),
            url: String(item.url),
            type: String(item.type || 'books'),
            category: String(item.category || 'General'),
            subcategory: item.subcategory ? String(item.subcategory) : undefined,
            authors: String(item.authors || ''),
            formats: Array.isArray(item.formats) ? item.formats : ['WEB'],
            savedAt: typeof item.savedAt === 'number' ? item.savedAt : Date.now(),
          });
          existingIds.add(item.id);
        }
      }
    });

    const merged = [...validNewItems, ...current];
    saveBookmarks(merged);
    return { success: true, count: validNewItems.length };
  } catch (err: any) {
    return { success: false, count: 0, error: err.message || 'Invalid JSON format' };
  }
}
```

- [ ] **Step 2: Create `src/utils/toast.ts`**

```typescript
export function showToast(message: string, duration = 2500): void {
  if (typeof window === 'undefined') return;

  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'fixed bottom-5 right-5 z-[99999] flex flex-col gap-2 pointer-events-none';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className =
    'pointer-events-auto px-4 py-2.5 rounded-xl bg-slate-900/95 border border-emerald-500/30 text-white text-sm font-medium shadow-xl shadow-black/50 backdrop-blur-md flex items-center gap-2.5 animate-slide-up transition-all duration-300 transform';
  toast.innerHTML = `
    <span class="w-2 h-2 rounded-full bg-emerald-400 flex-shrink-0 animate-pulse"></span>
    <span>${message}</span>
  `;

  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(10px)';
    setTimeout(() => toast.remove(), 300);
  }, duration);
}
```

- [ ] **Step 3: Write tests in `tests/bookmarks.test.mjs` and execute with Node**

Create `tests/bookmarks.test.mjs`:
```javascript
import assert from 'node:assert';

// Mock localStorage and window
const store = {};
global.window = {
  dispatchEvent: (event) => {}
};
global.CustomEvent = class {
  constructor(name, opts) {
    this.name = name;
    this.detail = opts?.detail;
  }
};
global.localStorage = {
  getItem: (k) => store[k] || null,
  setItem: (k, v) => { store[k] = v; },
  clear: () => { for (const k in store) delete store[k]; }
};

const { toggleBookmark, getBookmarks, isBookmarked, exportBookmarksMarkdown, importBookmarksJSON } = await import('../src/utils/bookmarks.ts');

// Test 1: toggleBookmark adds item
const sample = {
  id: 'test-1',
  title: 'Learn Astro',
  url: 'https://astro.build',
  type: 'books',
  category: 'JavaScript',
  authors: 'Fred K. Schott',
  formats: ['WEB']
};

const added = toggleBookmark(sample);
assert.strictEqual(added, true, 'Should return true when added');
assert.strictEqual(isBookmarked('test-1'), true, 'Should be bookmarked');
assert.strictEqual(getBookmarks().length, 1, 'Should have 1 item');

// Test 2: markdown export
const md = exportBookmarksMarkdown();
assert.ok(md.includes('Learn Astro'), 'Markdown should contain title');
assert.ok(md.includes('JavaScript'), 'Markdown should contain category');

// Test 3: import JSON
const importData = JSON.stringify([
  { id: 'test-2', title: 'Rust In Action', url: 'https://rust-lang.org', type: 'books', category: 'Rust', authors: 'Tim', formats: ['PDF'] }
]);
const res = importBookmarksJSON(importData);
assert.strictEqual(res.success, true);
assert.strictEqual(res.count, 1);
assert.strictEqual(getBookmarks().length, 2);

console.log('✅ All bookmarks unit tests passed!');
```

Run:
```bash
node tests/bookmarks.test.mjs
```
Expected:
`✅ All bookmarks unit tests passed!`

- [ ] **Step 4: Commit changes**

```bash
git add src/utils/bookmarks.ts src/utils/toast.ts tests/bookmarks.test.mjs
git commit -m "feat(store): add centralized bookmarks store and toast notification utility"
```

---

### Task 3: Interactive Reusable React Island (`ResourceCatalog.tsx`)

**Files:**
- Create: `src/components/ResourceCatalog.tsx`

- [ ] **Step 1: Implement `src/components/ResourceCatalog.tsx`**

Implement the full reactive catalog component with URL synchronization, format chips, sorting, bookmarking, copy link, and batched pagination:

```tsx
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { isBookmarked, toggleBookmark, BookmarkItem } from '../utils/bookmarks';
import { showToast } from '../utils/toast';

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

interface ResourceCatalogProps {
  type: 'books' | 'courses' | 'casts' | 'more' | 'all';
  initialItems: CatalogItem[];
  categories: string[];
  languages: string[];
  totalCount?: number;
  typeLabel?: string;
  dataUrl?: string;
}

const PAGE_SIZE = 24;

const FORMAT_LIST = ['All', 'PDF', 'EPUB', 'WEB', 'HTML', 'VIDEO', 'IPYNB', 'KINDLE'];

const FORMAT_COLORS: Record<string, string> = {
  PDF: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  VIDEO: 'bg-purple-500/20 text-purple-300 border-purple-500/30',
  WEB: 'bg-slate-600/30 text-slate-300 border-slate-600/40',
  HTML: 'bg-teal-500/20 text-teal-300 border-teal-500/30',
  EPUB: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  IPYNB: 'bg-orange-500/20 text-orange-300 border-orange-500/30',
  KINDLE: 'bg-amber-600/20 text-amber-400 border-amber-600/30',
};

const TYPE_ICONS: Record<string, string> = {
  books: '📚',
  courses: '🎓',
  casts: '🎧',
  more: '📋',
};

export default function ResourceCatalog({
  type,
  initialItems,
  categories,
  languages,
  dataUrl = `/data/${type}.json`,
}: ResourceCatalogProps) {
  const [allItems, setAllItems] = useState<CatalogItem[]>(initialItems);
  const [hasLoadedFull, setHasLoadedFull] = useState(false);
  const [loading, setLoading] = useState(false);

  // Filters & Sorting state
  const [search, setSearch] = useState('');
  const [selectedLang, setSelectedLang] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedFormat, setSelectedFormat] = useState('All');
  const [sortBy, setSortBy] = useState<'title-asc' | 'title-desc' | 'category'>('title-asc');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Bookmarks reactive set
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(new Set());

  // Sync bookmarks from storage and event listener
  useEffect(() => {
    const updateBookmarks = () => {
      const items = (initialItems || []).concat(allItems || []);
      const set = new Set<string>();
      items.forEach((it) => {
        if (isBookmarked(it.id)) set.add(it.id);
      });
      setBookmarkedIds(set);
    };

    updateBookmarks();
    window.addEventListener('reading-list-updated', updateBookmarks);
    return () => window.removeEventListener('reading-list-updated', updateBookmarks);
  }, [allItems]);

  // Read URL params on initial mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const q = params.get('q') || '';
    const lang = params.get('lang') || '';
    const cat = params.get('cat') || '';
    const format = params.get('format') || 'All';
    const sort = (params.get('sort') as any) || 'title-asc';

    if (q) setSearch(q);
    if (lang) setSelectedLang(lang);
    if (cat) setSelectedCategory(cat);
    if (format) setSelectedFormat(format);
    if (sort) setSortBy(sort);

    // If query parameters exist, fetch full dataset immediately to satisfy filters
    if (q || lang || cat || format !== 'All') {
      fetchFullCatalog();
    }
  }, []);

  // Update URL params when filters change
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams();
    if (search.trim()) params.set('q', search.trim());
    if (selectedLang) params.set('lang', selectedLang);
    if (selectedCategory) params.set('cat', selectedCategory);
    if (selectedFormat !== 'All') params.set('format', selectedFormat);
    if (sortBy !== 'title-asc') params.set('sort', sortBy);

    const queryString = params.toString();
    const newUrl = queryString ? `${window.location.pathname}?${queryString}` : window.location.pathname;
    window.history.replaceState(null, '', newUrl);
  }, [search, selectedLang, selectedCategory, selectedFormat, sortBy]);

  // Fetch full dataset on-demand
  const fetchFullCatalog = useCallback(async () => {
    if (hasLoadedFull || loading) return;
    setLoading(true);
    try {
      const res = await fetch(dataUrl);
      const data: CatalogItem[] = await res.json();
      setAllItems(data);
      setHasLoadedFull(true);
    } catch (e) {
      console.error('Failed to load full catalog', e);
    } finally {
      setLoading(false);
    }
  }, [dataUrl, hasLoadedFull, loading]);

  // Trigger full catalog fetch when user interacts with search or filters
  const handleSearchChange = (val: string) => {
    setSearch(val);
    setVisibleCount(PAGE_SIZE);
    if (!hasLoadedFull) fetchFullCatalog();
  };

  const handleLangChange = (val: string) => {
    setSelectedLang(val);
    setVisibleCount(PAGE_SIZE);
    if (!hasLoadedFull) fetchFullCatalog();
  };

  const handleCategoryChange = (val: string) => {
    setSelectedCategory(val);
    setVisibleCount(PAGE_SIZE);
    if (!hasLoadedFull) fetchFullCatalog();
  };

  const handleFormatChange = (val: string) => {
    setSelectedFormat(val);
    setVisibleCount(PAGE_SIZE);
    if (!hasLoadedFull) fetchFullCatalog();
  };

  const handleResetFilters = () => {
    setSearch('');
    setSelectedLang('');
    setSelectedCategory('');
    setSelectedFormat('All');
    setSortBy('title-asc');
    setVisibleCount(PAGE_SIZE);
  };

  // Filter and sort items
  const filteredItems = useMemo(() => {
    let result = allItems;

    if (search.trim()) {
      const q = search.toLowerCase().trim();
      result = result.filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          item.authors?.toLowerCase().includes(q) ||
          item.subcategory?.toLowerCase().includes(q)
      );
    }

    if (selectedLang) {
      result = result.filter((item) => item.langName === selectedLang);
    }

    if (selectedCategory) {
      result = result.filter((item) => item.category === selectedCategory);
    }

    if (selectedFormat !== 'All') {
      result = result.filter((item) =>
        item.formats.some((f) => f.toUpperCase() === selectedFormat.toUpperCase())
      );
    }

    // Sort
    result = [...result].sort((a, b) => {
      if (sortBy === 'title-asc') return a.title.localeCompare(b.title);
      if (sortBy === 'title-desc') return b.title.localeCompare(a.title);
      if (sortBy === 'category') return a.category.localeCompare(b.category);
      return 0;
    });

    return result;
  }, [allItems, search, selectedLang, selectedCategory, selectedFormat, sortBy]);

  const visibleItems = useMemo(() => {
    return filteredItems.slice(0, visibleCount);
  }, [filteredItems, visibleCount]);

  const handleBookmarkToggle = (item: CatalogItem, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const added = toggleBookmark(item);
    showToast(added ? `Saved "${item.title.slice(0, 32)}..."` : 'Removed from Reading List');
  };

  const handleCopyLink = (url: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    navigator.clipboard.writeText(url);
    showToast('Resource link copied to clipboard!');
  };

  const isFiltered = search || selectedLang || selectedCategory || selectedFormat !== 'All' || sortBy !== 'title-asc';

  return (
    <div>
      {/* Sticky Filter Bar */}
      <div className="sticky top-16 z-30 glass-panel rounded-2xl p-4 mb-8 shadow-xl shadow-black/20 backdrop-blur-xl border border-slate-700/60 flex flex-col gap-3">
        {/* Top Controls: Search + Selects */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Search Input */}
          <div className="flex items-center gap-2 flex-1 min-w-[220px] bg-slate-900/80 px-3 py-2 rounded-xl border border-slate-700/60 focus-within:border-emerald-500 transition-colors">
            <svg className="w-4 h-4 text-emerald-400 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
            </svg>
            <input
              type="text"
              value={search}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Search by title, author, topic..."
              className="bg-transparent text-sm text-white placeholder-slate-500 outline-none flex-1 font-medium"
            />
            {search && (
              <button onClick={() => handleSearchChange('')} className="text-slate-500 hover:text-white text-xs px-1">
                ✕
              </button>
            )}
          </div>

          {/* Language Selector */}
          <select
            value={selectedLang}
            onChange={(e) => handleLangChange(e.target.value)}
            className="bg-slate-900/80 text-sm text-slate-300 border border-slate-700/60 rounded-xl px-3 py-2 outline-none focus:border-emerald-500 transition-colors"
          >
            <option value="">All Languages</option>
            {languages.map((l) => (
              <option key={l} value={l}>{l}</option>
            ))}
          </select>

          {/* Category Selector */}
          <select
            value={selectedCategory}
            onChange={(e) => handleCategoryChange(e.target.value)}
            className="bg-slate-900/80 text-sm text-slate-300 border border-slate-700/60 rounded-xl px-3 py-2 outline-none focus:border-emerald-500 transition-colors max-w-[200px]"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          {/* Sort Selector */}
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="bg-slate-900/80 text-sm text-slate-300 border border-slate-700/60 rounded-xl px-3 py-2 outline-none focus:border-emerald-500 transition-colors"
          >
            <option value="title-asc">Sort: Title (A-Z)</option>
            <option value="title-desc">Sort: Title (Z-A)</option>
            <option value="category">Sort: Category</option>
          </select>
        </div>

        {/* Format Chips & Active Status */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
          {/* Format Chips */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-slate-400 mr-1 font-medium">Format:</span>
            {FORMAT_LIST.map((fmt) => {
              const isActive = selectedFormat === fmt;
              return (
                <button
                  key={fmt}
                  onClick={() => handleFormatChange(fmt)}
                  className={`text-xs px-2.5 py-1 rounded-lg border font-mono transition-all ${
                    isActive
                      ? 'bg-emerald-500 text-slate-950 font-bold border-emerald-400 shadow-md shadow-emerald-500/20'
                      : 'bg-slate-900/60 text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700'
                  }`}
                >
                  {fmt}
                </button>
              );
            })}
          </div>

          {/* Match counter & Reset */}
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-400 font-mono">
              Showing {visibleItems.length.toLocaleString()} of {filteredItems.length.toLocaleString()}
            </span>
            {isFiltered && (
              <button
                onClick={handleResetFilters}
                className="text-xs text-rose-400 hover:text-rose-300 underline transition-colors"
              >
                Reset filters
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Grid of Cards */}
      {visibleItems.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleItems.map((item) => {
            const bookmarked = bookmarkedIds.has(item.id);
            return (
              <article
                key={item.id}
                className="group glass-panel glass-panel-hover rounded-xl p-4 flex flex-col gap-3 h-full relative"
              >
                <div className="flex items-start justify-between gap-2">
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm font-semibold text-white group-hover:text-emerald-300 transition-colors line-clamp-2 leading-snug flex-1"
                  >
                    {item.title}
                  </a>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    {/* Bookmark Toggle Button */}
                    <button
                      onClick={(e) => handleBookmarkToggle(item, e)}
                      title={bookmarked ? 'Remove from reading list' : 'Save to reading list'}
                      className={`p-1.5 rounded-lg border transition-all ${
                        bookmarked
                          ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40 shadow-sm shadow-emerald-500/20'
                          : 'bg-slate-800/60 text-slate-500 border-slate-700/60 hover:text-slate-200 hover:border-slate-600'
                      }`}
                      aria-label="Bookmark resource"
                    >
                      <svg
                        className="w-3.5 h-3.5"
                        viewBox="0 0 24 24"
                        fill={bookmarked ? 'currentColor' : 'none'}
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                      </svg>
                    </button>
                    {/* Copy Link Button */}
                    <button
                      onClick={(e) => handleCopyLink(item.url, e)}
                      title="Copy resource URL"
                      className="p-1.5 rounded-lg bg-slate-800/60 text-slate-500 border border-slate-700/60 hover:text-slate-200 hover:border-slate-600 transition-all"
                      aria-label="Copy URL"
                    >
                      <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <rect width="14" height="14" x="8" y="8" rx="2" ry="2" /><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
                      </svg>
                    </button>
                    <span className="text-lg ml-0.5" title={item.type}>
                      {TYPE_ICONS[item.type] || '📄'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <a
                    href={`/category/${encodeURIComponent(item.category)}`}
                    className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500/25 transition-colors"
                  >
                    {item.category}
                  </a>
                  {item.subcategory && (
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-400 border border-cyan-500/20">
                      {item.subcategory}
                    </span>
                  )}
                  {item.langName && item.langName !== 'English' && (
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-purple-500/15 text-purple-300 border border-purple-500/20">
                      {item.langName}
                    </span>
                  )}
                </div>

                <p className="text-xs text-slate-400 truncate">{item.authors || 'Community Contributed'}</p>

                <div className="flex items-center justify-between mt-auto pt-2 border-t border-slate-800/50">
                  <div className="flex flex-wrap gap-1">
                    {(item.formats || ['WEB']).slice(0, 3).map((f) => (
                      <span
                        key={f}
                        className={`text-[10px] px-1.5 py-0.5 rounded-md border font-mono ${
                          FORMAT_COLORS[f] || FORMAT_COLORS.WEB
                        }`}
                      >
                        {f}
                      </span>
                    ))}
                  </div>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-emerald-400 hover:text-emerald-300 font-medium flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    Open
                    <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <path d="M7 17L17 7M17 7H7M17 7v10" />
                    </svg>
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="text-center py-20 text-slate-500">
          <p className="text-4xl mb-3">🔍</p>
          <p className="text-lg font-medium text-white">No resources match your filters</p>
          <p className="text-sm mt-1 mb-4">Try clearing filters or adjusting your search term</p>
          <button
            onClick={handleResetFilters}
            className="px-4 py-2 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-xl text-sm font-semibold transition-colors"
          >
            Reset All Filters
          </button>
        </div>
      )}

      {/* Load More Button */}
      {visibleCount < filteredItems.length && (
        <div className="text-center mt-10">
          <button
            onClick={() => {
              if (!hasLoadedFull) fetchFullCatalog();
              setVisibleCount((prev) => prev + PAGE_SIZE);
            }}
            disabled={loading}
            className="px-8 py-3 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-xl text-sm font-bold transition-all shadow-lg shadow-emerald-500/5 hover:scale-105"
          >
            {loading ? 'Loading catalog...' : `Load More (${(filteredItems.length - visibleCount).toLocaleString()} remaining)`}
          </button>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Commit changes**

```bash
git add src/components/ResourceCatalog.tsx
git commit -m "feat(ui): implement reusable ResourceCatalog React island with instant filtering and bookmarking"
```

---

### Task 4: Navbar Live Bookmark Counter Badge

**Files:**
- Modify: `src/components/Navbar.astro:35-50` and script tag

- [ ] **Step 1: Update `src/components/Navbar.astro` to add counter badge and live event listener**

In `src/components/Navbar.astro`, update the navigation links and add a client-side script that displays and updates the bookmark count:

```astro
    <!-- Desktop Navigation Links -->
    <nav class="hidden md:flex items-center gap-1 bg-slate-900/60 p-1 rounded-xl border border-slate-800/60">
      {navItems.map((item) => {
        const isActive = pathname === item.href || (item.href !== '/' && pathname.startsWith(item.href));
        const isReadingList = item.href === '/reading-list';
        return (
          <a
            href={item.href}
            class={`px-3.5 py-1.5 rounded-lg text-sm font-medium transition-all flex items-center gap-1.5 ${
              isActive
                ? 'bg-emerald-500 text-slate-950 font-semibold shadow-md shadow-emerald-500/20'
                : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
            }`}
          >
            <span>{item.name}</span>
            {isReadingList && (
              <span
                id="navbar-bookmark-count"
                class="hidden px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
              >
                0
              </span>
            )}
          </a>
        );
      })}
    </nav>
```

Add at the bottom of `Navbar.astro`:
```astro
<script>
  import { getBookmarks } from '../utils/bookmarks';

  function updateNavbarCount() {
    const badge = document.getElementById('navbar-bookmark-count');
    if (!badge) return;
    const count = getBookmarks().length;
    if (count > 0) {
      badge.textContent = count > 99 ? '99+' : String(count);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }

  // Initial update
  updateNavbarCount();

  // Listen for bookmark updates
  window.addEventListener('reading-list-updated', updateNavbarCount);
</script>
```

- [ ] **Step 2: Commit changes**

```bash
git add src/components/Navbar.astro
git commit -m "feat(navbar): add dynamic live reading list counter badge"
```

---

### Task 5: Offline Reading List Page & `ReadingListView.tsx`

**Files:**
- Create: `src/components/ReadingListView.tsx`
- Modify: `src/pages/reading-list.astro`

- [ ] **Step 1: Create `src/components/ReadingListView.tsx`**

Implement the offline-ready reading list with JSON/Markdown export, JSON import, category filtering, and instant card removal:

```tsx
import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  getBookmarks,
  removeBookmark,
  clearBookmarks,
  exportBookmarksJSON,
  exportBookmarksMarkdown,
  importBookmarksJSON,
  BookmarkItem,
} from '../utils/bookmarks';
import { showToast } from '../utils/toast';

const FORMAT_COLORS: Record<string, string> = {
  PDF: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  VIDEO: 'bg-purple-500/20 text-purple-300 border-purple-500/30',
  WEB: 'bg-slate-600/30 text-slate-300 border-slate-600/40',
  HTML: 'bg-teal-500/20 text-teal-300 border-teal-500/30',
  EPUB: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  IPYNB: 'bg-orange-500/20 text-orange-300 border-orange-500/30',
  KINDLE: 'bg-amber-600/20 text-amber-400 border-amber-600/30',
};

const TYPE_ICONS: Record<string, string> = {
  books: '📚',
  courses: '🎓',
  casts: '🎧',
  more: '📋',
};

export default function ReadingListView() {
  const [items, setItems] = useState<BookmarkItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState('All');
  const [search, setSearch] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadList = () => {
    setItems(getBookmarks());
    setLoading(false);
  };

  useEffect(() => {
    loadList();
    window.addEventListener('reading-list-updated', loadList);
    return () => window.removeEventListener('reading-list-updated', loadList);
  }, []);

  const handleRemove = (id: string, title: string) => {
    removeBookmark(id);
    showToast(`Removed "${title.slice(0, 30)}..."`);
  };

  const handleClearAll = () => {
    if (confirm('Are you sure you want to clear your entire reading list?')) {
      clearBookmarks();
      showToast('Reading list cleared');
    }
  };

  const handleExportJSON = () => {
    const data = exportBookmarksJSON();
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'devfreebooks-reading-list.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported reading list to JSON');
  };

  const handleCopyMarkdown = () => {
    const md = exportBookmarksMarkdown();
    navigator.clipboard.writeText(md);
    showToast('Copied Markdown checklist to clipboard!');
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      const res = importBookmarksJSON(content);
      if (res.success) {
        showToast(`Imported ${res.count} new bookmark(s)!`);
      } else {
        alert(res.error || 'Failed to import bookmarks');
      }
      if (fileInputRef.current) fileInputRef.current.value = '';
    };
    reader.readAsText(file);
  };

  const categories = useMemo(() => {
    const types = new Set(items.map((i) => i.type));
    return ['All', ...Array.from(types)];
  }, [items]);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      const matchesType = filterType === 'All' || item.type === filterType;
      const matchesSearch =
        !search ||
        item.title.toLowerCase().includes(search.toLowerCase()) ||
        item.category.toLowerCase().includes(search.toLowerCase()) ||
        item.authors?.toLowerCase().includes(search.toLowerCase());
      return matchesType && matchesSearch;
    });
  }, [items, filterType, search]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-slate-400 gap-3">
        <div className="w-5 h-5 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
        Loading your reading list...
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="text-center py-20">
        <p className="text-6xl mb-4">📖</p>
        <h2 className="text-2xl font-bold text-white mb-2">Your reading list is empty</h2>
        <p className="text-slate-400 mb-8 max-w-md mx-auto">
          Bookmark any book, course, podcast, or cheat sheet to review offline anytime.
        </p>
        <div className="flex justify-center gap-3">
          <a
            href="/books"
            className="inline-flex items-center gap-2 px-6 py-2.5 bg-emerald-500 text-slate-950 font-bold rounded-xl hover:bg-emerald-400 transition-colors shadow-lg shadow-emerald-500/20"
          >
            Explore Books
          </a>
          <button
            onClick={() => fileInputRef.current?.click()}
            className="px-5 py-2.5 bg-slate-800 text-slate-300 font-medium rounded-xl border border-slate-700 hover:bg-slate-700 transition-colors"
          >
            Import Backup
          </button>
          <input ref={fileInputRef} type="file" accept=".json" onChange={handleImportFile} className="hidden" />
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
        {/* Search inside reading list */}
        <div className="flex items-center gap-2 bg-slate-900/80 px-3 py-2 rounded-xl border border-slate-700/60 w-full sm:w-72">
          <svg className="w-4 h-4 text-emerald-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
          </svg>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter saved items..."
            className="bg-transparent text-sm text-white placeholder-slate-500 outline-none flex-1"
          />
        </div>

        {/* Toolbar Buttons: Export, Markdown, Import, Clear */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleCopyMarkdown}
            className="px-3.5 py-1.5 text-xs font-semibold text-slate-300 bg-slate-800/80 border border-slate-700 hover:border-emerald-500/40 rounded-xl hover:bg-slate-800 transition-all flex items-center gap-1.5"
            title="Copy formatted Markdown checklist"
          >
            <svg className="w-3.5 h-3.5 text-emerald-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
              <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
            </svg>
            Copy Markdown
          </button>
          <button
            onClick={handleExportJSON}
            className="px-3.5 py-1.5 text-xs font-semibold text-slate-300 bg-slate-800/80 border border-slate-700 hover:border-emerald-500/40 rounded-xl hover:bg-slate-800 transition-all flex items-center gap-1.5"
            title="Download JSON backup file"
          >
            <svg className="w-3.5 h-3.5 text-cyan-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            Export JSON
          </button>
          <button
            onClick={() => fileInputRef.current?.click()}
            className="px-3.5 py-1.5 text-xs font-semibold text-slate-300 bg-slate-800/80 border border-slate-700 hover:border-emerald-500/40 rounded-xl hover:bg-slate-800 transition-all flex items-center gap-1.5"
            title="Import JSON backup file"
          >
            <svg className="w-3.5 h-3.5 text-amber-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" />
            </svg>
            Import
          </button>
          <input ref={fileInputRef} type="file" accept=".json" onChange={handleImportFile} className="hidden" />
          <button
            onClick={handleClearAll}
            className="px-3.5 py-1.5 text-xs font-semibold text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl hover:bg-red-500/20 transition-all"
          >
            Clear All
          </button>
        </div>
      </div>

      {/* Type Filter Pills */}
      {categories.length > 2 && (
        <div className="flex flex-wrap items-center gap-2 mb-6">
          {categories.map((cat) => {
            const isActive = filterType === cat;
            return (
              <button
                key={cat}
                onClick={() => setFilterType(cat)}
                className={`text-xs px-3 py-1 rounded-lg border capitalize transition-all ${
                  isActive
                    ? 'bg-emerald-500 text-slate-950 font-bold border-emerald-400'
                    : 'bg-slate-900/60 text-slate-400 border-slate-800 hover:text-white'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      )}

      {/* Grid of Saved Resources */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredItems.map((item) => (
          <article key={item.id} className="group glass-panel glass-panel-hover rounded-xl p-4 flex flex-col gap-3">
            <div className="flex items-start justify-between gap-2">
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm font-semibold text-white group-hover:text-emerald-300 transition-colors line-clamp-2 leading-snug flex-1"
              >
                {item.title}
              </a>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                <span className="text-lg">{TYPE_ICONS[item.type] || '📄'}</span>
                <button
                  onClick={() => handleRemove(item.id, item.title)}
                  title="Remove from reading list"
                  className="p-1 text-slate-500 hover:text-red-400 transition-colors"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/20">
                {item.category}
              </span>
              {item.subcategory && (
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-400 border border-cyan-500/20">
                  {item.subcategory}
                </span>
              )}
            </div>

            <p className="text-xs text-slate-400 truncate">{item.authors || 'Community Contributed'}</p>

            <div className="flex items-center justify-between mt-auto pt-2 border-t border-slate-800/50">
              <div className="flex flex-wrap gap-1">
                {(item.formats || ['WEB']).slice(0, 3).map((f) => (
                  <span
                    key={f}
                    className={`text-[10px] px-1.5 py-0.5 rounded-md border font-mono ${
                      FORMAT_COLORS[f] || FORMAT_COLORS.WEB
                    }`}
                  >
                    {f}
                  </span>
                ))}
              </div>
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-emerald-400 hover:text-emerald-300 font-medium flex items-center gap-1"
              >
                Open
                <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <path d="M7 17L17 7M17 7H7M17 7v10" />
                </svg>
              </a>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Replace `src/pages/reading-list.astro`**

```astro
---
import Layout from '../layouts/Layout.astro';
import SearchWrapper from '../components/SearchWrapper.astro';
import ReadingListView from '../components/ReadingListView';
---

<Layout title="My Reading List | DevFreeBooks">
  <SearchWrapper />

  <section class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
    <div class="mb-10">
      <h1 class="text-3xl sm:text-4xl font-extrabold text-white">
        My Reading <span class="gradient-text">List</span>
      </h1>
      <p class="text-slate-400 mt-1">Manage and export your saved resources offline</p>
    </div>

    <ReadingListView client:load />
  </section>
</Layout>
```

- [ ] **Step 3: Commit changes**

```bash
git add src/components/ReadingListView.tsx src/pages/reading-list.astro
git commit -m "feat(reading-list): implement instant offline reading list with import and export features"
```

---

### Task 6: Optimized Search Modal with Type Tabs

**Files:**
- Modify: `src/components/SearchModal.tsx`

- [ ] **Step 1: Update `SearchModal.tsx` to load `search-index.json` and add Type Filter Tabs**

Update `SearchModal.tsx`:
- Fetch `/data/search-index.json` instead of the 2.9 MB `catalog.json`
- Add type tabs: `All`, `books`, `courses`, `casts`, `more`
- Use `isBookmarked` and `toggleBookmark` from `src/utils/bookmarks.ts`
- Sync with `reading-list-updated` window events
- Show toast feedback upon toggling bookmark

- [ ] **Step 2: Commit changes**

```bash
git add src/components/SearchModal.tsx
git commit -m "feat(search): optimize search modal payload with search-index.json and add type filter tabs"
```

---

### Task 7: Listing Pages Refactoring

**Files:**
- Modify: `src/pages/books.astro`
- Modify: `src/pages/courses.astro`
- Modify: `src/pages/casts.astro`
- Modify: `src/pages/more.astro`
- Modify: `src/pages/category/[...slug].astro`

- [ ] **Step 1: Refactor `src/pages/books.astro`**

Replace monolithic DOM dump with:
```astro
---
import Layout from '../layouts/Layout.astro';
import SearchWrapper from '../components/SearchWrapper.astro';
import ResourceCatalog from '../components/ResourceCatalog';
import catalog from '../data/catalog.json';

const allBooks = (catalog as any[]).filter((r) => r.type === 'books');
const categories = [...new Set(allBooks.map((b) => b.category))].sort();
const languages = [...new Set(allBooks.map((b) => b.langName))].sort();

// Server-render first 24 items for instant HTML & SEO
const initialItems = allBooks.slice(0, 24);
---

<Layout title="Free Programming Books | DevFreeBooks">
  <SearchWrapper />

  <section class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
    <div class="mb-10">
      <div class="flex items-center gap-3 mb-3">
        <span class="text-4xl">📚</span>
        <div>
          <h1 class="text-3xl sm:text-4xl font-extrabold text-white">
            Free Programming <span class="gradient-text">Books</span>
          </h1>
          <p class="text-slate-400 mt-1">
            Browse {allBooks.length.toLocaleString()} free programming books across {categories.length} topics
          </p>
        </div>
      </div>
    </div>

    <ResourceCatalog
      client:load
      type="books"
      initialItems={initialItems}
      categories={categories}
      languages={languages}
      totalCount={allBooks.length}
    />
  </section>
</Layout>
```

- [ ] **Step 2: Refactor `courses.astro`, `casts.astro`, `more.astro`**

Follow the identical pattern with their respective types (`courses`, `casts`, `more`), initial slice of 24 items, and zero redundant inline DOM scripts.

- [ ] **Step 3: Refactor `src/pages/category/[...slug].astro`**

Update `src/pages/category/[...slug].astro` to use `<ResourceCatalog client:load ... />` with `type="all"`, categories list, and category-filtered items.

- [ ] **Step 4: Run build to verify static compilation**

Run:
```bash
npm run build
```
Expected: Build succeeds with zero errors, producing pre-rendered HTML files for all routes.

- [ ] **Step 5: Commit changes**

```bash
git add src/pages/books.astro src/pages/courses.astro src/pages/casts.astro src/pages/more.astro src/pages/category/[...slug].astro
git commit -m "refactor(pages): integrate ResourceCatalog island across all listing and category pages"
```

---

### Task 8: End-to-End Verification & Sanity Check

**Files:**
- Test all pages and features in local preview

- [ ] **Step 1: Start Astro preview or dev server**

Run:
```bash
npm run build
```
Verify build exits cleanly.

- [ ] **Step 2: Run verification script for URLs, bookmarked items, and exports**

Create `scripts/verify-build.mjs`:
- Check that all type JSON files and search-index in `public/data/` are non-empty and valid.
- Verify `dist/books/index.html` has pre-rendered cards and is under 500 KB (down from multi-megabyte monolithic DOM).
Run:
```bash
node scripts/verify-build.mjs
```

- [ ] **Step 3: Clean up and commit final verification**

```bash
git add -A
git commit -m "chore: final verification and build artifacts cleanup"
```
