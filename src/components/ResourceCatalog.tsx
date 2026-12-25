import React, { useState, useEffect, useMemo, useCallback, useRef, useDeferredValue } from 'react';
import { getBookmarks, toggleBookmark } from '../utils/bookmarks';
import { showToast } from '../utils/toast';
import { fetchCatalog, clearCatalogCache } from '../utils/catalogData';
import {
  filterAndSortItems,
  type CatalogItem,
  type CatalogSortOption,
} from '../utils/catalogFilters';

export type { CatalogItem, CatalogSortOption };

export interface ResourceCatalogProps {
  type: 'books' | 'courses' | 'casts' | 'more' | 'all';
  initialItems: CatalogItem[];
  categories?: string[];
  languages?: string[];
  totalCount?: number;
  dataUrl?: string;
  fixedCategory?: string;
  /** True when `initialItems` already contains every item (small categories). */
  initialComplete?: boolean;
  /** Language bundles are already scoped, so the language dropdown is hidden. */
  hideLanguageFilter?: boolean;
}

const PAGE_SIZE = 24;

const FORMAT_LIST = ['All', 'PDF', 'EPUB', 'HTML', 'WEB', 'VIDEO', 'KINDLE', 'IPYNB'];
const SORT_OPTIONS: CatalogSortOption[] = ['title-asc', 'title-desc', 'category'];

const FORMAT_TONES: Record<string, string> = {
  PDF: 'tone-blue',
  VIDEO: 'tone-purple',
  WEB: 'tone-neutral',
  HTML: 'tone-teal',
  EPUB: 'tone-amber',
  IPYNB: 'tone-orange',
  KINDLE: 'tone-amber',
  MARKDOWN: 'tone-neutral',
  ODT: 'tone-neutral',
  DOCX: 'tone-neutral',
  PPTX: 'tone-neutral',
};

const TYPE_ICONS: Record<string, string> = {
  books: '📚',
  courses: '🎓',
  casts: '🎧',
  more: '📋',
};

function categoryHref(item: CatalogItem): string {
  return `/category/${encodeURIComponent(item.categorySlug || item.category)}`;
}

export default function ResourceCatalog({
  type,
  initialItems = [],
  categories = [],
  languages = [],
  totalCount,
  dataUrl,
  fixedCategory,
  initialComplete = false,
  hideLanguageFilter = false,
}: ResourceCatalogProps) {
  const [allItems, setAllItems] = useState<CatalogItem[]>(initialItems || []);
  const [hasLoadedFull, setHasLoadedFull] = useState(initialComplete);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters & sorting
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [selectedLang, setSelectedLang] = useState('');
  const [selectedCategory, setSelectedCategory] = useState(fixedCategory || '');
  const [selectedFormat, setSelectedFormat] = useState('All');
  const [sortBy, setSortBy] = useState<CatalogSortOption>('title-asc');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Bookmarks
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(new Set());

  const isMountedRef = useRef(false);
  const loadingRef = useRef(false);
  const hasLoadedFullRef = useRef(initialComplete);
  const urlReadyRef = useRef(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const resolvedDataUrl =
    dataUrl || (type === 'all' ? '/data/catalog.json' : `/data/${type}.json`);

  // Press "/" anywhere on the page to jump into catalog search.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const input = searchInputRef.current;
      if (!input) return;
      event.preventDefault();
      input.scrollIntoView({ block: 'center' });
      input.focus();
      input.select();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Keep bookmark state in sync with other cards, the modal and other tabs.
  useEffect(() => {
    const updateBookmarks = () => {
      setBookmarkedIds(new Set(getBookmarks().map((b) => b.id)));
    };
    updateBookmarks();
    window.addEventListener('reading-list-updated', updateBookmarks);
    window.addEventListener('storage', updateBookmarks);
    return () => {
      window.removeEventListener('reading-list-updated', updateBookmarks);
      window.removeEventListener('storage', updateBookmarks);
    };
  }, []);

  const fetchFullCatalog = useCallback(
    async (force = false) => {
      if (!force && (hasLoadedFullRef.current || loadingRef.current)) return;
      if (force) clearCatalogCache(resolvedDataUrl);
      loadingRef.current = true;
      setLoading(true);
      setLoadError(null);
      try {
        const data = await fetchCatalog(resolvedDataUrl);
        setAllItems(data);
        hasLoadedFullRef.current = true;
        setHasLoadedFull(true);
      } catch (err) {
        console.error('Failed to load full catalog', err);
        setLoadError('We could not load the full catalog. Check your connection and try again.');
      } finally {
        loadingRef.current = false;
        setLoading(false);
      }
    },
    [resolvedDataUrl]
  );

  // Read URL parameters on first mount.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const q = params.get('q') || '';
    const lang = params.get('lang') || '';
    const cat = params.get('cat') || '';
    const format = params.get('format') || 'All';
    const sort = params.get('sort');

    let needsFull = false;
    if (q) {
      setSearch(q);
      needsFull = true;
    }
    if (!hideLanguageFilter && lang) {
      setSelectedLang(lang.startsWith('English') ? 'English' : lang);
      needsFull = true;
    }
    if (!fixedCategory && cat) {
      setSelectedCategory(cat);
      needsFull = true;
    }
    if (format !== 'All' && FORMAT_LIST.includes(format)) {
      setSelectedFormat(format);
      needsFull = true;
    }
    if (sort && SORT_OPTIONS.includes(sort as CatalogSortOption)) {
      setSortBy(sort as CatalogSortOption);
      if (sort !== 'title-asc') needsFull = true;
    }

    if (needsFull) fetchFullCatalog();

    const timer = window.setTimeout(() => {
      isMountedRef.current = true;
      urlReadyRef.current = true;
    }, 80);
    return () => window.clearTimeout(timer);
  }, [fetchFullCatalog, fixedCategory, hideLanguageFilter]);

  // Mirror filter state into the address bar for shareable deep links.
  useEffect(() => {
    if (!isMountedRef.current || !urlReadyRef.current) return;
    const timer = window.setTimeout(() => {
      try {
        const params = new URLSearchParams();
        if (search.trim()) params.set('q', search.trim());
        if (!hideLanguageFilter && selectedLang) params.set('lang', selectedLang);
        if (!fixedCategory && selectedCategory) params.set('cat', selectedCategory);
        if (selectedFormat !== 'All') params.set('format', selectedFormat);
        if (sortBy !== 'title-asc') params.set('sort', sortBy);
        const query = params.toString();
        const nextUrl = query ? `${window.location.pathname}?${query}` : window.location.pathname;
        window.history.replaceState(window.history.state, '', nextUrl);
      } catch {
        /* Safari rate-limits replaceState; ignoring keeps filters working. */
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [search, selectedLang, selectedCategory, selectedFormat, sortBy, fixedCategory, hideLanguageFilter]);

  // Restore state on browser back/forward.
  useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const q = params.get('q') || '';
      const lang = params.get('lang') || '';
      const cat = params.get('cat') || '';
      const format = params.get('format') || 'All';
      const sort = params.get('sort');

      setSearch(q);
      if (!hideLanguageFilter) setSelectedLang(lang.startsWith('English') ? 'English' : lang);
      if (!fixedCategory) setSelectedCategory(cat);
      setSelectedFormat(FORMAT_LIST.includes(format) ? format : 'All');
      if (sort && SORT_OPTIONS.includes(sort as CatalogSortOption)) {
        setSortBy(sort as CatalogSortOption);
      } else {
        setSortBy('title-asc');
      }
      setVisibleCount(PAGE_SIZE);

      if (q || (!hideLanguageFilter && lang) || (!fixedCategory && cat) || format !== 'All') fetchFullCatalog();
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [fetchFullCatalog, fixedCategory, hideLanguageFilter]);

  // Warm the full bundle while the browser is idle so the first interaction is instant.
  useEffect(() => {
    if (hasLoadedFullRef.current) return;
    const connection = (navigator as any).connection;
    if (connection && (connection.saveData || connection.effectiveType === 'slow-2g' || connection.effectiveType === '2g')) {
      return;
    }
    let idleId: number | undefined;
    let timeoutId: number | undefined;
    const schedule = () => {
      if (!hasLoadedFullRef.current && !loadingRef.current) fetchFullCatalog();
    };
    if (typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(schedule, { timeout: 2500 });
    } else {
      timeoutId = window.setTimeout(schedule, 1400);
    }
    return () => {
      if (idleId !== undefined && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId);
      }
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    };
  }, [fetchFullCatalog]);

  const ensureFull = useCallback(() => {
    if (!hasLoadedFullRef.current) fetchFullCatalog();
  }, [fetchFullCatalog]);

  const handleSearchChange = (value: string) => {
    setSearch(value);
    setVisibleCount(PAGE_SIZE);
    ensureFull();
  };
  const handleLangChange = (value: string) => {
    setSelectedLang(value);
    setVisibleCount(PAGE_SIZE);
    ensureFull();
  };
  const handleCategoryChange = (value: string) => {
    setSelectedCategory(value);
    setVisibleCount(PAGE_SIZE);
    ensureFull();
  };
  const handleFormatChange = (value: string) => {
    setSelectedFormat(value);
    setVisibleCount(PAGE_SIZE);
    ensureFull();
  };
  const handleSortChange = (value: CatalogSortOption) => {
    setSortBy(value);
    setVisibleCount(PAGE_SIZE);
    ensureFull();
  };

  const isFiltered = Boolean(
    search.trim() ||
      selectedLang ||
      (!fixedCategory && selectedCategory) ||
      selectedFormat !== 'All' ||
      sortBy !== 'title-asc'
  );

  const handleResetFilters = () => {
    setSearch('');
    setSelectedLang('');
    setSelectedCategory(fixedCategory || '');
    setSelectedFormat('All');
    setSortBy('title-asc');
    setVisibleCount(PAGE_SIZE);
  };

  const filteredItems = useMemo(
    () =>
      filterAndSortItems(allItems, {
        search: deferredSearch,
        selectedLang,
        selectedCategory: fixedCategory || selectedCategory,
        selectedFormat,
        sortBy,
      }),
    [allItems, deferredSearch, selectedLang, selectedCategory, selectedFormat, sortBy, fixedCategory]
  );

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount]
  );

  const displayTotal =
    isFiltered || hasLoadedFull ? filteredItems.length : (totalCount ?? filteredItems.length);
  const remainingCount = hasLoadedFull
    ? Math.max(0, filteredItems.length - visibleItems.length)
    : Math.max(0, (totalCount ?? filteredItems.length) - visibleItems.length);

  const blockingLoader = loading && !hasLoadedFull && isFiltered;
  const blockingError = Boolean(loadError) && !hasLoadedFull && isFiltered;

  const handleBookmarkToggle = (item: CatalogItem, event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const added = toggleBookmark({
      id: item.id,
      title: item.title,
      url: item.url,
      type: item.type,
      category: item.category,
      subcategory: item.subcategory,
      authors: item.authors || '',
      formats: Array.isArray(item.formats) ? item.formats : ['WEB'],
      langName: item.langName,
      categorySlug: item.categorySlug,
    });
    const shortTitle = item.title.length > 36 ? `${item.title.slice(0, 36)}…` : item.title;
    if (added) showToast(`Saved “${shortTitle}” to your reading list`, 'success');
    else showToast('Removed from reading list', 'info');
  };

  const handleCopyLink = async (url: string, event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const textArea = document.createElement('textarea');
        textArea.value = url;
        textArea.style.position = 'fixed';
        textArea.style.opacity = '0';
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        const copied = document.execCommand('copy');
        document.body.removeChild(textArea);
        if (!copied) throw new Error('Copy command failed');
      }
      showToast('Link copied to clipboard', 'success');
    } catch {
      showToast('Failed to copy link', 'error');
    }
  };

  const handleLoadMore = () => {
    if (!hasLoadedFullRef.current) fetchFullCatalog();
    setVisibleCount((previous) => previous + PAGE_SIZE);
  };

  const showSkeletons = blockingLoader;

  return (
    <div>
      {/* Sticky filter toolbar */}
      <div className="catalog-toolbar glass-panel rounded-2xl p-3 sm:p-4 mb-8 flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
          <div className="col-span-2 flex items-center gap-2 w-full min-w-0 bg-field/80 px-3 py-2 rounded-xl border border-line/70 focus-within:border-accent transition-colors sm:w-auto sm:flex-1 sm:min-w-[200px]">
            <svg className="w-4 h-4 text-accent flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(event) => handleSearchChange(event.target.value)}
              placeholder="Search by title, author, or topic..."
              aria-label="Search resources by title, author, or topic"
              aria-keyshortcuts="/"
              enterKeyHint="search"
              className="bg-transparent text-sm text-ink placeholder:text-ink-faint outline-none flex-1 font-medium min-w-0"
            />
            {search ? (
              <button
                type="button"
                onClick={() => handleSearchChange('')}
                className="text-ink-muted hover:text-ink text-xs px-1"
                aria-label="Clear search"
              >
                ✕
              </button>
            ) : (
              <kbd
                className="hidden sm:inline-flex items-center justify-center px-1.5 py-0.5 text-[10px] font-mono text-ink-muted bg-surface-2 border border-line/70 rounded-md"
                title="Press / to search"
                aria-hidden="true"
              >
                /
              </kbd>
            )}
          </div>

          {!hideLanguageFilter && (
            <select
              value={selectedLang}
              onChange={(event) => handleLangChange(event.target.value)}
              className="bg-field/80 text-sm text-ink-soft border border-line/70 rounded-xl px-3 py-2 outline-none focus:border-accent transition-colors w-full min-w-0 sm:w-auto sm:max-w-[180px]"
              aria-label="Filter by language"
            >
              <option value="">All Languages</option>
              {languages.map((language) => (
                <option key={language} value={language}>
                  {language}
                </option>
              ))}
            </select>
          )}

          {!fixedCategory && (
            <select
              value={selectedCategory}
              onChange={(event) => handleCategoryChange(event.target.value)}
              className={`bg-field/80 text-sm text-ink-soft border border-line/70 rounded-xl px-3 py-2 outline-none focus:border-accent transition-colors w-full min-w-0 sm:w-auto sm:max-w-[200px] ${hideLanguageFilter ? 'col-span-2' : ''}`}
              aria-label="Filter by category"
            >
              <option value="">All Categories</option>
              {categories.map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </select>
          )}

          <select
            value={sortBy}
            onChange={(event) => handleSortChange(event.target.value as CatalogSortOption)}
            className="col-span-2 bg-field/80 text-sm text-ink-soft border border-line/70 rounded-xl px-3 py-2 outline-none focus:border-accent transition-colors w-full min-w-0 sm:col-span-1 sm:w-auto"
            aria-label="Sort resources"
          >
            <option value="title-asc">Sort: Title (A–Z)</option>
            <option value="title-desc">Sort: Title (Z–A)</option>
            <option value="category">Sort: Category</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line/60">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
            <span className="hidden sm:inline text-xs text-ink-muted mr-1 font-medium shrink-0">Format:</span>
            {FORMAT_LIST.map((format) => {
              const active = selectedFormat === format;
              return (
                <button
                  type="button"
                  key={format}
                  onClick={() => handleFormatChange(format)}
                  aria-pressed={active}
                  className={`shrink-0 text-xs px-2.5 py-1 rounded-lg border font-mono transition-colors ${
                    active
                      ? 'bg-emerald-500 text-slate-950 font-bold border-emerald-400'
                      : 'bg-field/60 text-ink-muted border-line/70 hover:text-ink hover:border-line'
                  }`}
                >
                  {format}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs text-ink-muted font-mono" aria-live="polite">
              {blockingLoader
                ? 'Searching catalog…'
                : `Showing ${visibleItems.length.toLocaleString()} of ${displayTotal.toLocaleString()}${
                    loading && !hasLoadedFull ? ' · Loading full catalog…' : ''
                  }`}
            </span>
            {isFiltered && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="text-xs text-rose-700 dark:text-rose-400 hover:underline transition-colors"
              >
                Reset filters
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Loading skeletons while a filter/sort needs the full dataset */}
      {showSkeletons && (
        <div aria-live="polite" aria-busy="true">
          <div className="flex items-center justify-center gap-3 py-6 text-sm text-ink-muted">
            <span className="inline-block w-5 h-5 border-2 border-accent border-t-transparent rounded-full animate-spin" aria-hidden="true" />
            Searching the full catalog…
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="glass-panel rounded-xl p-4 h-44 animate-pulse" aria-hidden="true">
                <div className="h-4 bg-surface-2 rounded w-3/4 mb-3" />
                <div className="h-3 bg-surface-2 rounded w-1/2 mb-6" />
                <div className="h-5 bg-surface-2 rounded-full w-24 mb-3" />
                <div className="h-3 bg-surface-2 rounded w-2/5" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Error state when a filter needs the full dataset */}
      {blockingError && (
        <div className="text-center py-20" role="alert">
          <p className="text-4xl mb-3" aria-hidden="true">🛰️</p>
          <h2 className="text-lg font-semibold text-ink">Couldn’t load the full catalog</h2>
          <p className="text-sm text-ink-muted mt-1 mb-5 max-w-md mx-auto">
            {loadError} Your connection may be offline.
          </p>
          <button
            type="button"
            onClick={() => fetchFullCatalog(true)}
            className="px-5 py-2.5 bg-emerald-500 text-slate-950 rounded-xl text-sm font-bold hover:bg-emerald-400 transition-colors"
          >
            Try again
          </button>
        </div>
      )}

      {/* Resource grid */}
      {!showSkeletons && !blockingError && visibleItems.length > 0 && (
        <div
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
          aria-busy={loading && !hasLoadedFull}
        >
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
                    className="text-sm font-semibold text-ink group-hover:text-accent transition-colors line-clamp-2 leading-snug flex-1"
                  >
                    {item.title}
                  </a>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                      type="button"
                      onClick={(event) => handleBookmarkToggle(item, event)}
                      title={bookmarked ? 'Remove from reading list' : 'Save to reading list'}
                      aria-label={bookmarked ? `Remove ${item.title} from reading list` : `Save ${item.title} to reading list`}
                      aria-pressed={bookmarked}
                      className={`p-2 rounded-lg border transition-colors ${
                        bookmarked
                          ? 'bg-accent/15 text-accent border-accent/40'
                          : 'bg-field/60 text-ink-muted border-line/70 hover:text-ink hover:border-line'
                      }`}
                    >
                      <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill={bookmarked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      onClick={(event) => handleCopyLink(item.url, event)}
                      title="Copy resource URL"
                      aria-label={`Copy URL for ${item.title}`}
                      className="p-2 rounded-lg bg-field/60 text-ink-muted border border-line/70 hover:text-ink hover:border-line transition-colors"
                    >
                      <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
                        <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
                      </svg>
                    </button>
                    <span className="text-lg ml-0.5" title={item.type} aria-hidden="true">
                      {TYPE_ICONS[item.type] || '📄'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <a href={categoryHref(item)} className="badge tone-accent hover:brightness-110 transition">
                    {item.category}
                  </a>
                  {item.subcategory && <span className="badge tone-cyan">{item.subcategory}</span>}
                  {item.langName && !item.langName.startsWith('English') && (
                    <span className="badge tone-purple">{item.langName}</span>
                  )}
                </div>

                <p className="text-xs text-ink-muted truncate" title={item.authors}>
                  {item.authors || 'Community Contributed'}
                </p>

                <div className="flex items-center justify-between mt-auto pt-2 border-t border-line/50">
                  <div className="flex flex-wrap gap-1">
                    {(item.formats || ['WEB']).slice(0, 3).map((format) => (
                      <span
                        key={format}
                        className={`badge ${FORMAT_TONES[format] || 'tone-neutral'} rounded-md font-mono text-[10px] px-1.5 py-0.5 leading-none`}
                      >
                        {format}
                      </span>
                    ))}
                  </div>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-accent hover:underline font-medium inline-flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 focus-visible:opacity-100 transition-opacity"
                    aria-label={`Open ${item.title} in a new tab`}
                  >
                    Open
                    <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M7 17L17 7M17 7H7M17 7v10" />
                    </svg>
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Empty state */}
      {!showSkeletons && !blockingError && visibleItems.length === 0 && (
        <div className="text-center py-20">
          <p className="text-4xl mb-3" aria-hidden="true">🔍</p>
          <h2 className="text-lg font-semibold text-ink">No resources match your filters</h2>
          <p className="text-sm text-ink-muted mt-1 mb-5">
            Try a different search term, or clear the filters to browse everything.
          </p>
          <button
            type="button"
            onClick={handleResetFilters}
            className="px-5 py-2.5 bg-emerald-500/10 hover:bg-emerald-500/20 text-accent border border-accent/30 rounded-xl text-sm font-semibold transition-colors"
          >
            Reset all filters
          </button>
        </div>
      )}

      {/* Inline load error when browsing the unfiltered first page */}
      {loadError && !hasLoadedFull && !isFiltered && !blockingError && (
        <div className="text-center mt-8 text-sm text-ink-muted" role="status">
          <p className="mb-3">{loadError}</p>
          <button
            type="button"
            onClick={() => fetchFullCatalog(true)}
            className="px-4 py-2 bg-field/70 hover:bg-surface-2 text-ink border border-line/70 rounded-xl text-xs font-semibold transition-colors"
          >
            Retry loading full catalog
          </button>
        </div>
      )}

      {/* Load more */}
      {!blockingLoader && !blockingError && remainingCount > 0 && (
        <div className="text-center mt-10">
          <button
            type="button"
            onClick={handleLoadMore}
            disabled={loading}
            className="px-8 py-3 bg-emerald-500/10 hover:bg-emerald-500/20 text-accent border border-accent/30 rounded-xl text-sm font-bold transition-colors disabled:opacity-50 disabled:pointer-events-none"
          >
            {loading ? 'Loading catalog…' : `Load more (${remainingCount.toLocaleString()} remaining)`}
          </button>
        </div>
      )}
    </div>
  );
}

export { ResourceCatalog };
