import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { isBookmarked, toggleBookmark, getBookmarks } from '../utils/bookmarks';
import { showToast } from '../utils/toast';
import {
  filterAndSortItems,
  type CatalogItem,
  type CatalogSortOption,
} from '../utils/catalogFilters';

export type { CatalogItem, CatalogSortOption };

export interface ResourceCatalogProps {
  type: 'books' | 'courses' | 'casts' | 'more' | 'all';
  initialItems: CatalogItem[];
  categories: string[];
  languages: string[];
  totalCount?: number;
  typeLabel?: string;
  dataUrl?: string;
  fixedCategory?: string;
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
  initialItems = [],
  categories = [],
  languages = [],
  totalCount,
  typeLabel,
  dataUrl,
  fixedCategory,
}: ResourceCatalogProps) {
  const [allItems, setAllItems] = useState<CatalogItem[]>(initialItems || []);
  const [hasLoadedFull, setHasLoadedFull] = useState(false);
  const [loading, setLoading] = useState(false);

  // Filters & Sorting state
  const [search, setSearch] = useState('');
  const [selectedLang, setSelectedLang] = useState('');
  const [selectedCategory, setSelectedCategory] = useState(fixedCategory || '');
  const [selectedFormat, setSelectedFormat] = useState('All');
  const [sortBy, setSortBy] = useState<'title-asc' | 'title-desc' | 'category'>('title-asc');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Bookmarks reactive set
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(new Set());

  // Guards and refs to prevent race conditions during URL syncing
  const isMountedRef = useRef(false);
  const loadingRef = useRef(false);
  const hasLoadedFullRef = useRef(false);

  const resolvedDataUrl = dataUrl || (type === 'all' ? '/data/catalog.json' : `/data/${type}.json`);

  // Sync bookmarks from storage and custom event listener
  useEffect(() => {
    const updateBookmarks = () => {
      const items = getBookmarks();
      setBookmarkedIds(new Set(items.map((b) => b.id)));
    };

    updateBookmarks();
    window.addEventListener('reading-list-updated', updateBookmarks);
    window.addEventListener('storage', updateBookmarks);
    return () => {
      window.removeEventListener('reading-list-updated', updateBookmarks);
      window.removeEventListener('storage', updateBookmarks);
    };
  }, []);

  // Fetch full dataset on-demand
  const fetchFullCatalog = useCallback(async () => {
    if (hasLoadedFullRef.current || loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    try {
      const res = await fetch(resolvedDataUrl);
      if (!res.ok) throw new Error(`HTTP error ${res.status}`);
      const data: CatalogItem[] = await res.json();
      setAllItems(data);
      hasLoadedFullRef.current = true;
      setHasLoadedFull(true);
    } catch (e) {
      console.error('Failed to load full catalog', e);
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, [resolvedDataUrl]);

  // Read URL params on initial mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const q = params.get('q') || '';
    const lang = params.get('lang') || '';
    const cat = params.get('cat') || '';
    const format = params.get('format') || 'All';
    const sort = params.get('sort');

    let hasFilter = false;
    if (q) {
      setSearch(q);
      hasFilter = true;
    }
    if (lang) {
      setSelectedLang(lang);
      hasFilter = true;
    }
    if (!fixedCategory && cat) {
      setSelectedCategory(cat);
      hasFilter = true;
    }
    if (format && format !== 'All') {
      setSelectedFormat(format);
      hasFilter = true;
    }
    if (sort === 'title-asc' || sort === 'title-desc' || sort === 'category') {
      setSortBy(sort);
    }

    // If query parameters exist, fetch full dataset immediately to satisfy filters
    if (hasFilter) {
      fetchFullCatalog();
    }

    // Delay enabling URL synchronization until initial params are safely populated
    const timer = setTimeout(() => {
      isMountedRef.current = true;
    }, 50);

    return () => clearTimeout(timer);
  }, [fetchFullCatalog, fixedCategory]);

  // Update URL params when filters change (debounced 200ms + try/catch for Safari rate limits)
  useEffect(() => {
    if (!isMountedRef.current || typeof window === 'undefined') return;

    const timer = setTimeout(() => {
      try {
        const params = new URLSearchParams();
        if (search.trim()) params.set('q', search.trim());
        if (selectedLang) params.set('lang', selectedLang);
        if (!fixedCategory && selectedCategory) params.set('cat', selectedCategory);
        if (selectedFormat && selectedFormat !== 'All') params.set('format', selectedFormat);
        if (sortBy && sortBy !== 'title-asc') params.set('sort', sortBy);

        const queryString = params.toString();
        const newUrl = queryString ? `${window.location.pathname}?${queryString}` : window.location.pathname;
        window.history.replaceState(window.history.state, '', newUrl);
      } catch (err) {
        // Safari rate limits replaceState (max 100 calls per 30 seconds) or SecurityError
        console.warn('Failed to update URL history state:', err);
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [search, selectedLang, selectedCategory, selectedFormat, sortBy, fixedCategory]);

  // Handle browser popstate navigation (back/forward)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const q = params.get('q') || '';
      const lang = params.get('lang') || '';
      const cat = params.get('cat') || '';
      const format = params.get('format') || 'All';
      const sort = params.get('sort');

      setSearch(q);
      setSelectedLang(lang);
      if (!fixedCategory) {
        setSelectedCategory(cat);
      }
      setSelectedFormat(format);
      if (sort === 'title-asc' || sort === 'title-desc' || sort === 'category') {
        setSortBy(sort);
      } else {
        setSortBy('title-asc');
      }

      if (q || lang || (!fixedCategory && cat) || (format && format !== 'All')) {
        fetchFullCatalog();
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [fetchFullCatalog, fixedCategory]);

  // Filter change handlers that automatically trigger catalog fetch if needed
  const handleSearchChange = (val: string) => {
    setSearch(val);
    setVisibleCount(PAGE_SIZE);
    if (!hasLoadedFullRef.current) fetchFullCatalog();
  };

  const handleLangChange = (val: string) => {
    setSelectedLang(val);
    setVisibleCount(PAGE_SIZE);
    if (!hasLoadedFullRef.current) fetchFullCatalog();
  };

  const handleCategoryChange = (val: string) => {
    setSelectedCategory(val);
    setVisibleCount(PAGE_SIZE);
    if (!hasLoadedFullRef.current) fetchFullCatalog();
  };

  const handleFormatChange = (val: string) => {
    setSelectedFormat(val);
    setVisibleCount(PAGE_SIZE);
    if (!hasLoadedFullRef.current) fetchFullCatalog();
  };

  const handleSortChange = (val: 'title-asc' | 'title-desc' | 'category') => {
    setSortBy(val);
    setVisibleCount(PAGE_SIZE);
  };

  const handleResetFilters = () => {
    setSearch('');
    setSelectedLang('');
    setSelectedCategory(fixedCategory || '');
    setSelectedFormat('All');
    setSortBy('title-asc');
    setVisibleCount(PAGE_SIZE);
  };

  // Filter and sort items
  const filteredItems = useMemo(() => {
    return filterAndSortItems(allItems, {
      search,
      selectedLang,
      selectedCategory: fixedCategory || selectedCategory,
      selectedFormat,
      sortBy,
    });
  }, [allItems, search, selectedLang, selectedCategory, selectedFormat, sortBy, fixedCategory]);

  const visibleItems = useMemo(() => {
    return filteredItems.slice(0, visibleCount);
  }, [filteredItems, visibleCount]);

  const handleBookmarkToggle = (item: CatalogItem, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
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
    });
    showToast(
      added
        ? `Saved "${item.title.length > 32 ? item.title.slice(0, 32) + '...' : item.title}"`
        : 'Removed from Reading List'
    );
  };

  const handleCopyLink = async (url: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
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
        document.execCommand('copy');
        document.body.removeChild(textArea);
      }
      showToast('Resource link copied to clipboard!');
    } catch (err) {
      console.error('Failed to copy link', err);
      showToast('Failed to copy link to clipboard');
    }
  };

  const isFiltered = Boolean(
    search.trim() ||
    selectedLang ||
    (!fixedCategory && selectedCategory) ||
    (selectedFormat && selectedFormat !== 'All') ||
    sortBy !== 'title-asc'
  );

  const displayTotal = isFiltered || hasLoadedFull ? filteredItems.length : (totalCount ?? filteredItems.length);
  const remainingCount = Math.max(0, displayTotal - visibleItems.length);

  const handleLoadMore = () => {
    if (!hasLoadedFullRef.current) {
      fetchFullCatalog();
    }
    setVisibleCount((prev) => prev + PAGE_SIZE);
  };

  return (
    <div>
      {/* Sticky Filter Bar */}
      <div className="sticky top-16 z-30 glass-panel rounded-2xl p-4 mb-8 shadow-xl shadow-black/20 backdrop-blur-xl border border-slate-700/60 flex flex-col gap-3">
        {/* Top Controls: Search + Selects */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Search Input */}
          <div className="flex items-center gap-2 flex-1 min-w-[220px] bg-slate-900/80 px-3 py-2 rounded-xl border border-slate-700/60 focus-within:border-emerald-500 transition-colors">
            <svg
              className="w-4 h-4 text-emerald-400 flex-shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              type="text"
              value={search}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Search by title, author, topic..."
              aria-label="Search resources by title, author, or topic"
              className="bg-transparent text-sm text-white placeholder-slate-500 outline-none flex-1 font-medium"
            />
            {search && (
              <button
                type="button"
                onClick={() => handleSearchChange('')}
                className="text-slate-500 hover:text-white text-xs px-1"
                aria-label="Clear search"
              >
                ✕
              </button>
            )}
          </div>

          {/* Language Selector */}
          <select
            value={selectedLang}
            onChange={(e) => handleLangChange(e.target.value)}
            className="bg-slate-900/80 text-sm text-slate-300 border border-slate-700/60 rounded-xl px-3 py-2 outline-none focus:border-emerald-500 transition-colors"
            aria-label="Filter by language"
          >
            <option value="">All Languages</option>
            {languages.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>

          {/* Category Selector */}
          {!fixedCategory && (
            <select
              value={selectedCategory}
              onChange={(e) => handleCategoryChange(e.target.value)}
              className="bg-slate-900/80 text-sm text-slate-300 border border-slate-700/60 rounded-xl px-3 py-2 outline-none focus:border-emerald-500 transition-colors max-w-[200px]"
              aria-label="Filter by category"
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          )}

          {/* Sort Selector */}
          <select
            value={sortBy}
            onChange={(e) => handleSortChange(e.target.value as any)}
            className="bg-slate-900/80 text-sm text-slate-300 border border-slate-700/60 rounded-xl px-3 py-2 outline-none focus:border-emerald-500 transition-colors"
            aria-label="Sort resources"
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
                  type="button"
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
              Showing {visibleItems.length.toLocaleString()} of {displayTotal.toLocaleString()}
            </span>
            {isFiltered && (
              <button
                type="button"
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
                      type="button"
                      onClick={(e) => handleBookmarkToggle(item, e)}
                      title={bookmarked ? 'Remove from reading list' : 'Save to reading list'}
                      className={`p-1.5 rounded-lg border transition-all ${
                        bookmarked
                          ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40 shadow-sm shadow-emerald-500/20'
                          : 'bg-slate-800/60 text-slate-500 border-slate-700/60 hover:text-slate-200 hover:border-slate-600'
                      }`}
                      aria-label={bookmarked ? 'Remove from reading list' : 'Save to reading list'}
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
                      type="button"
                      onClick={(e) => handleCopyLink(item.url, e)}
                      title="Copy resource URL"
                      className="p-1.5 rounded-lg bg-slate-800/60 text-slate-500 border border-slate-700/60 hover:text-slate-200 hover:border-slate-600 transition-all"
                      aria-label="Copy URL"
                    >
                      <svg
                        className="w-3.5 h-3.5"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
                        <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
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
                    <svg
                      className="w-3 h-3"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M7 17L17 7M17 7H7M17 7v10" />
                    </svg>
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      ) : loading ? (
        <div className="text-center py-20 text-slate-400">
          <div className="inline-block w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mb-4" />
          <p className="text-lg font-medium text-white">Searching full catalog...</p>
          <p className="text-sm mt-1 text-slate-400">Loading comprehensive resource database</p>
        </div>
      ) : (
        <div className="text-center py-20 text-slate-500">
          <p className="text-4xl mb-3">🔍</p>
          <p className="text-lg font-medium text-white">No resources match your filters</p>
          <p className="text-sm mt-1 mb-4">Try clearing filters or adjusting your search term</p>
          <button
            type="button"
            onClick={handleResetFilters}
            className="px-4 py-2 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-xl text-sm font-semibold transition-colors"
          >
            Reset All Filters
          </button>
        </div>
      )}

      {/* Load More Button */}
      {remainingCount > 0 && (
        <div className="text-center mt-10">
          <button
            type="button"
            onClick={handleLoadMore}
            disabled={loading}
            className="px-8 py-3 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-xl text-sm font-bold transition-all shadow-lg shadow-emerald-500/5 hover:scale-105 disabled:opacity-50 disabled:pointer-events-none"
          >
            {loading ? 'Loading catalog...' : `Load More (${remainingCount.toLocaleString()} remaining)`}
          </button>
        </div>
      )}
    </div>
  );
}
export { ResourceCatalog };
