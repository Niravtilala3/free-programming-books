import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import Fuse from 'fuse.js';
import { toggleBookmark, getBookmarks } from '../utils/bookmarks';
import { showToast } from '../utils/toast';
import { fetchCatalog, clearCatalogCache } from '../utils/catalogData';
import { rankSearchResults } from '../utils/searchRanking';
import type { CatalogItem } from '../utils/catalogFilters';

type TabType = 'all' | 'books' | 'courses' | 'casts' | 'more';
type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

interface TabItem {
  id: TabType;
  label: string;
}

const TABS: TabItem[] = [
  { id: 'all', label: 'All' },
  { id: 'books', label: '📚 Books' },
  { id: 'courses', label: '🎓 Courses' },
  { id: 'casts', label: '🎧 Podcasts' },
  { id: 'more', label: '📋 Cheat Sheets' },
];

const TYPE_ORDER = ['books', 'courses', 'casts', 'more'] as const;

const TYPE_LABELS: Record<string, string> = {
  books: '📚 Books',
  courses: '🎓 Courses',
  casts: '🎧 Podcasts',
  more: '📋 Cheat Sheets',
};

const FORMAT_TONES: Record<string, string> = {
  PDF: 'tone-blue',
  VIDEO: 'tone-purple',
  WEB: 'tone-neutral',
  HTML: 'tone-teal',
  EPUB: 'tone-amber',
  IPYNB: 'tone-orange',
  KINDLE: 'tone-amber',
  MARKDOWN: 'tone-neutral',
};

const POPULAR_CATEGORIES = [
  'JavaScript', 'Python', 'Java', 'HTML and CSS', 'Machine Learning',
  'Git', 'Go', 'Ruby', 'TypeScript', 'Android', 'PHP', 'C++',
];

const ALL_PER_TYPE = 8;
const PER_TAB = 40;
const SEARCH_LIMIT = 500;

export default function SearchModal() {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState<TabType>('all');
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [status, setStatus] = useState<LoadStatus>('idle');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(() => {
    if (typeof window === 'undefined') return new Set();
    return new Set(getBookmarks().map((b) => b.id));
  });
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);
  const isKeyboardNavRef = useRef(false);
  const statusRef = useRef<LoadStatus>('idle');

  const updateStatus = useCallback((next: LoadStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const loadCatalog = useCallback(
    async (force = false) => {
      if (statusRef.current === 'loading') return;
      if (!force && statusRef.current === 'ready') return;
      updateStatus('loading');
      try {
        const data = await fetchCatalog('/data/search-index.json');
        setCatalog(data);
        updateStatus('ready');
      } catch {
        try {
          const data = await fetchCatalog('/data/catalog.json');
          setCatalog(data);
          updateStatus('ready');
        } catch {
          updateStatus('error');
        }
      }
    },
    [updateStatus]
  );

  // Build the search index once the catalog payload is available
  const fuse = useMemo(() => {
    if (catalog.length === 0) return null;
    return new Fuse(catalog, {
      keys: [
        { name: 'title', weight: 0.4 },
        { name: 'category', weight: 0.24 },
        { name: 'authors', weight: 0.15 },
        { name: 'subcategory', weight: 0.11 },
        { name: 'langName', weight: 0.1 },
      ],
      threshold: 0.35,
      ignoreLocation: true,
      includeScore: true,
    });
  }, [catalog]);

  const allResults = useMemo<CatalogItem[]>(() => {
    const q = query.trim();
    if (!fuse || !q) return [];
    return rankSearchResults(fuse.search(q, { limit: SEARCH_LIMIT }), q);
  }, [fuse, query]);

  // Sync bookmarks with storage and other components
  useEffect(() => {
    const syncBookmarks = () => {
      setBookmarkedIds(new Set(getBookmarks().map((b) => b.id)));
    };
    syncBookmarks();
    window.addEventListener('reading-list-updated', syncBookmarks);
    window.addEventListener('storage', syncBookmarks);
    return () => {
      window.removeEventListener('reading-list-updated', syncBookmarks);
      window.removeEventListener('storage', syncBookmarks);
    };
  }, []);

  // Load recent searches
  useEffect(() => {
    try {
      const recent = localStorage.getItem('recent-searches');
      if (recent) {
        const parsed = JSON.parse(recent);
        if (Array.isArray(parsed)) setRecentSearches(parsed.filter((s) => typeof s === 'string').slice(0, 6));
      }
    } catch {
      /* ignore corrupted storage */
    }
  }, []);

  const rememberSearch = useCallback((value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    setRecentSearches((previous) => {
      const updated = [trimmed, ...previous.filter((item) => item !== trimmed)].slice(0, 6);
      try {
        localStorage.setItem('recent-searches', JSON.stringify(updated));
      } catch {
        /* ignore */
      }
      return updated;
    });
  }, []);

  const clearRecentSearches = useCallback(() => {
    setRecentSearches([]);
    try {
      localStorage.removeItem('recent-searches');
    } catch {
      /* ignore */
    }
  }, []);

  const open = useCallback((trigger?: HTMLElement | null) => {
    const active = trigger || document.activeElement;
    if (active instanceof HTMLElement && !active.closest('[role="dialog"]')) {
      lastFocusedRef.current = active;
    }
    setIsOpen(true);
  }, []);

  const close = useCallback(() => {
    setIsOpen(false);
    setQuery('');
    setActiveTab('all');
    setSelectedIndex(0);
    const trigger = lastFocusedRef.current;
    if (trigger && document.contains(trigger)) {
      window.setTimeout(() => trigger.focus(), 0);
    }
  }, []);

  // Global open event + keyboard shortcuts
  useEffect(() => {
    const handleOpenEvent = (event: Event) => {
      const trigger = (event as CustomEvent<{ trigger?: HTMLElement }>).detail?.trigger ?? null;
      open(trigger);
    };
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && (event.key === 'k' || event.key === 'K')) {
        event.preventDefault();
        if (isOpen) close();
        else open();
      } else if (event.key === 'Escape' && isOpen) {
        event.preventDefault();
        close();
      }
    };
    window.addEventListener('open-search-modal', handleOpenEvent);
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => {
      window.removeEventListener('open-search-modal', handleOpenEvent);
      window.removeEventListener('keydown', handleGlobalKeyDown);
    };
  }, [isOpen, open, close]);

  // Modal lifecycle: fetch on demand, focus, body scroll lock
  useEffect(() => {
    if (!isOpen) return;

    if (statusRef.current === 'idle') loadCatalog();

    const body = document.body;
    const previousOverflow = body.style.overflow;
    const previousPaddingRight = body.style.paddingRight;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) body.style.paddingRight = `${scrollbarWidth}px`;

    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 30);

    return () => {
      window.clearTimeout(focusTimer);
      body.style.overflow = previousOverflow;
      body.style.paddingRight = previousPaddingRight;
    };
  }, [isOpen, loadCatalog]);

  // Prefetch the index while idle so the first open is instant
  useEffect(() => {
    let idleId: number | undefined;
    let timeoutId: number | undefined;
    const connection = (navigator as any).connection;
    if (connection && (connection.saveData || connection.effectiveType === 'slow-2g' || connection.effectiveType === '2g')) {
      return;
    }
    const run = () => {
      if (statusRef.current === 'idle') loadCatalog();
    };
    if (typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(run, { timeout: 3000 });
    } else {
      timeoutId = window.setTimeout(run, 1800);
    }
    return () => {
      if (idleId !== undefined && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId);
      }
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    };
  }, [loadCatalog]);

  // Clean up cached failure when the modal unmounts (e.g. during navigation)
  useEffect(
    () => () => {
      if (statusRef.current === 'error') clearCatalogCache();
    },
    []
  );

  // Reset selection whenever the effective query or tab changes
  useEffect(() => {
    setSelectedIndex(0);
  }, [query, activeTab]);

  const tabCounts = useMemo(() => {
    const counts: Record<TabType, number> = {
      all: allResults.length,
      books: 0,
      courses: 0,
      casts: 0,
      more: 0,
    };
    for (const item of allResults) {
      if (item.type in counts && item.type !== 'all') counts[item.type as TabType]++;
    }
    return counts;
  }, [allResults]);

  const groupedResults = useMemo(() => {
    if (activeTab === 'all') {
      const groups: Array<{ type: string; label: string; total: number; items: CatalogItem[] }> = [];
      for (const type of TYPE_ORDER) {
        const matches = allResults.filter((item) => item.type === type);
        if (matches.length) {
          groups.push({
            type,
            label: TYPE_LABELS[type] || type,
            total: matches.length,
            items: matches.slice(0, ALL_PER_TYPE),
          });
        }
      }
      const others = allResults.filter((item) => !TYPE_ORDER.includes(item.type as (typeof TYPE_ORDER)[number]));
      if (others.length) {
        groups.push({ type: 'other', label: 'Other', total: others.length, items: others.slice(0, ALL_PER_TYPE) });
      }
      return groups;
    }
    const matches = allResults.filter((item) => item.type === activeTab);
    return matches.length
      ? [
          {
            type: activeTab,
            label: TYPE_LABELS[activeTab] || activeTab,
            total: matches.length,
            items: matches.slice(0, PER_TAB),
          },
        ]
      : [];
  }, [allResults, activeTab]);

  const displayedResults = useMemo(
    () => groupedResults.flatMap((group) => group.items),
    [groupedResults]
  );

  const selectedResult = displayedResults[selectedIndex];

  // Keep the highlighted result visible during keyboard navigation
  useEffect(() => {
    if (!isKeyboardNavRef.current || !isOpen) return;
    const node = resultsRef.current?.querySelector<HTMLElement>(`[data-result-index="${selectedIndex}"]`);
    node?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex, isOpen]);

  const handleBookmarkToggle = useCallback((item: CatalogItem, event: React.MouseEvent) => {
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
    setBookmarkedIds((previous) => {
      const next = new Set(previous);
      if (added) next.add(item.id);
      else next.delete(item.id);
      return next;
    });
    const shortTitle = item.title.length > 32 ? `${item.title.slice(0, 32)}…` : item.title;
    if (added) showToast(`Saved “${shortTitle}” to your reading list`, 'success');
    else showToast('Removed from reading list', 'info');
  }, []);

  const handleCopyLink = useCallback(async (item: CatalogItem, event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(item.url);
      } else {
        const textArea = document.createElement('textarea');
        textArea.value = item.url;
        textArea.style.position = 'fixed';
        textArea.style.opacity = '0';
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        const copied = document.execCommand('copy');
        document.body.removeChild(textArea);
        if (!copied) throw new Error('Copy failed');
      }
      showToast('Link copied to clipboard', 'success');
    } catch {
      showToast('Failed to copy link', 'error');
    }
  }, []);

  const openResult = useCallback(
    (item: CatalogItem) => {
      rememberSearch(query);
      window.open(item.url, '_blank', 'noopener,noreferrer');
      close();
    },
    [query, rememberSearch, close]
  );

  const applySuggestedQuery = useCallback((value: string) => {
    setQuery(value);
    setActiveTab('all');
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }, []);

  const handleDialogKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        isKeyboardNavRef.current = true;
        if (displayedResults.length) {
          setSelectedIndex((index) => Math.min(index + 1, displayedResults.length - 1));
        }
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        isKeyboardNavRef.current = true;
        setSelectedIndex((index) => Math.max(index - 1, 0));
        return;
      }
      if (event.key === 'Tab') {
        const dialog = dialogRef.current;
        if (!dialog) return;
        const focusable = Array.from(
          dialog.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]):not([tabindex="-1"]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((element) => element.getClientRects().length > 0);
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const current = document.activeElement;
        if (!event.shiftKey && current === last) {
          event.preventDefault();
          first.focus();
        } else if (event.shiftKey && (current === first || !dialog.contains(current))) {
          event.preventDefault();
          last.focus();
        }
        return;
      }
      if (event.key === 'Enter') {
        const target = event.target as HTMLElement;
        const isInput = target === inputRef.current;
        if (isInput && selectedResult) {
          event.preventDefault();
          openResult(selectedResult);
        }
      }
    },
    [displayedResults.length, selectedResult, close, openResult]
  );

  if (!isOpen) return null;

  const trimmedQuery = query.trim();
  const hasQuery = trimmedQuery.length > 0;
  const isLoading = status === 'loading' || status === 'idle';
  const hasResults = displayedResults.length > 0;
  const matchesCapped = allResults.length >= SEARCH_LIMIT;
  const matchesLabel = matchesCapped ? `${allResults.length}+` : String(allResults.length);

  const renderResultItem = (item: CatalogItem, index: number) => {
    const isSelected = index === selectedIndex;
    const isBookmarkedItem = bookmarkedIds.has(item.id);
    return (
      <div
        key={item.id}
        data-result-index={index}
        className={`group relative flex items-start gap-3 px-3 py-2.5 rounded-xl border transition-colors cursor-pointer ${
          isSelected
            ? 'bg-accent/10 border-accent/30'
            : 'border-transparent hover:bg-surface-2/70'
        }`}
        onClick={() => openResult(item)}
        onMouseEnter={() => {
          isKeyboardNavRef.current = false;
          setSelectedIndex(index);
        }}
      >
        <div className="flex-1 min-w-0">
          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              openResult(item);
            }}
            aria-current={isSelected ? 'true' : undefined}
            className="text-sm font-semibold text-ink group-hover:text-accent transition-colors line-clamp-2 leading-snug"
          >
            {item.title}
          </a>
          <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
            <span className="badge tone-accent">{item.category}</span>
            {item.subcategory && <span className="badge tone-cyan">{item.subcategory}</span>}
            {item.langName && !item.langName.startsWith('English') && (
              <span className="badge tone-purple">{item.langName}</span>
            )}
            {item.authors && (
              <span className="text-[11px] text-ink-muted truncate max-w-[200px]">{item.authors}</span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0 mt-0.5">
          {(item.formats || []).slice(0, 2).map((format) => (
            <span
              key={format}
              className={`badge ${FORMAT_TONES[format] || 'tone-neutral'} rounded-md font-mono text-[10px] px-1.5 py-0.5 leading-none hidden sm:inline-flex`}
            >
              {format}
            </span>
          ))}
          <button
            type="button"
            tabIndex={-1}
            onClick={(event) => handleCopyLink(item, event)}
            title="Copy link"
            aria-label={`Copy link for ${item.title}`}
            className="p-1.5 rounded-lg text-ink-muted hover:text-accent hover:bg-surface-2 transition-colors"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
              <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
            </svg>
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={(event) => handleBookmarkToggle(item, event)}
            className={`p-1.5 rounded-lg transition-colors ${
              isBookmarkedItem
                ? 'text-accent bg-accent/15'
                : 'text-ink-faint hover:text-accent hover:bg-surface-2'
            }`}
            title={isBookmarkedItem ? 'Remove from reading list' : 'Save to reading list'}
            aria-label={
              isBookmarkedItem
                ? `Remove ${item.title} from reading list`
                : `Save ${item.title} to reading list`
            }
            aria-pressed={isBookmarkedItem}
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill={isBookmarkedItem ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
            </svg>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-start justify-center px-4 pt-[7vh] sm:pt-[10vh]"
      onClick={close}
    >
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-fade-in" aria-hidden="true" />

      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="search-modal-title"
        className="relative w-full max-w-2xl max-h-[84vh] rounded-2xl bg-surface/95 text-ink border border-line/70 shadow-2xl shadow-black/40 backdrop-blur-xl flex flex-col overflow-hidden animate-pop-in"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={handleDialogKeyDown}
      >
        <h2 id="search-modal-title" className="sr-only">
          Search DevFreeBooks
        </h2>

        {/* Search input */}
        <div className="flex items-center gap-3 px-4 sm:px-5 py-4 border-b border-line/60">
          <svg className="w-5 h-5 text-accent flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search books, courses, topics, languages..."
            aria-label="Search resources"
            aria-controls="search-results"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="go"
            className="flex-1 min-w-0 bg-transparent text-base sm:text-lg text-ink placeholder:text-ink-faint outline-none font-medium"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              aria-label="Clear search input"
              className="text-xs font-medium text-ink-muted hover:text-ink px-2 py-1 rounded-lg hover:bg-surface-2 transition-colors"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={close}
            aria-label="Close search dialog"
            className="p-1.5 text-ink-muted hover:text-ink rounded-lg hover:bg-surface-2 transition-colors"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Type tabs */}
        <div
          role="tablist"
          aria-label="Filter results by resource type"
          className="flex items-center gap-1.5 px-4 sm:px-5 py-2.5 border-b border-line/60 bg-canvas-soft/40 overflow-x-auto no-scrollbar"
        >
          {TABS.map((tab) => {
            const isSelected = activeTab === tab.id;
            const count = tabCounts[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => {
                  setActiveTab(tab.id);
                  setSelectedIndex(0);
                  inputRef.current?.focus();
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                  isSelected
                    ? 'bg-accent/15 text-accent border-accent/40'
                    : 'text-ink-muted hover:text-ink hover:bg-surface-2 border-line/60 bg-field/50'
                }`}
              >
                <span>{tab.label}</span>
                {hasQuery && (
                  <span
                    className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full leading-none ${
                      isSelected
                        ? 'bg-accent/20 text-accent'
                        : 'bg-surface-2 text-ink-muted border border-line/50'
                    }`}
                  >
                    {count}
                    {matchesCapped ? '+' : ''}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Results / empty state */}
        <div ref={resultsRef} id="search-results" role="region" aria-label="Search results" className="flex-1 overflow-y-auto p-2 sm:p-3 min-h-[160px]">
          <p className="sr-only" aria-live="polite">
            {status === 'ready' && hasQuery
              ? `${matchesLabel} results for ${trimmedQuery}${selectedResult ? `. Selected: ${selectedResult.title}` : ''}`
              : ''}
          </p>
          {isLoading && (
            <div className="flex items-center justify-center gap-3 py-16 text-sm text-ink-muted">
              <span className="inline-block w-5 h-5 border-2 border-accent border-t-transparent rounded-full animate-spin" aria-hidden="true" />
              Loading search index…
            </div>
          )}

          {status === 'error' && (
            <div className="text-center py-14 px-4" role="alert">
              <p className="text-3xl mb-3" aria-hidden="true">📡</p>
              <p className="text-base font-semibold text-ink">Search index unavailable</p>
              <p className="text-sm text-ink-muted mt-1 mb-5">
                Check your connection and try again.
              </p>
              <button
                type="button"
                onClick={() => {
                  clearCatalogCache();
                  loadCatalog(true);
                }}
                className="px-4 py-2 bg-emerald-500 text-slate-950 rounded-xl text-sm font-bold hover:bg-emerald-400 transition-colors"
              >
                Retry
              </button>
            </div>
          )}

          {status === 'ready' && !hasQuery && (
            <div className="space-y-5 p-2 sm:p-3">
              {recentSearches.length > 0 && (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-[11px] font-semibold uppercase text-ink-faint tracking-wider">
                      Recent searches
                    </p>
                    <button
                      type="button"
                      onClick={clearRecentSearches}
                      className="text-[11px] text-ink-muted hover:text-ink transition-colors"
                    >
                      Clear
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {recentSearches.map((term) => (
                      <button
                        key={term}
                        type="button"
                        onClick={() => applySuggestedQuery(term)}
                        className="px-3 py-1.5 text-sm rounded-lg bg-field/70 text-ink-soft hover:text-accent hover:border-accent/40 border border-line/60 transition-colors"
                      >
                        {term}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <p className="text-[11px] font-semibold uppercase text-ink-faint mb-2 tracking-wider">
                  Popular topics
                </p>
                <div className="flex flex-wrap gap-2">
                  {POPULAR_CATEGORIES.map((category) => (
                    <button
                      key={category}
                      type="button"
                      onClick={() => applySuggestedQuery(category)}
                      className="badge tone-accent text-sm px-3 py-1.5 rounded-full hover:brightness-110 transition-all font-medium cursor-pointer"
                    >
                      {category}
                    </button>
                  ))}
                </div>
              </div>

              <p className="text-center text-xs text-ink-faint pt-2">
                Tip: search by title, author, topic, or language. Press{' '}
                <kbd className="px-1.5 py-0.5 bg-surface-2 border border-line/60 rounded text-ink-muted font-mono text-[10px]">Esc</kbd>{' '}
                to close.
              </p>
            </div>
          )}

          {status === 'ready' && hasQuery && !hasResults && (
            <div className="text-center py-14 px-4">
              <p className="text-3xl mb-3" aria-hidden="true">🔍</p>
              <p className="text-base font-medium text-ink">
                No results for “{trimmedQuery}”
                {activeTab !== 'all' ? ` in ${TYPE_LABELS[activeTab] || activeTab}` : ''}
              </p>
              <p className="text-sm text-ink-muted mt-1">
                Try a different keyword{activeTab !== 'all' ? ' or switch to the All tab' : ''}.
              </p>
            </div>
          )}

          {status === 'ready' && hasQuery && groupedResults.length > 0 && (
            <>
              {groupedResults.map((group) => (
                <div key={group.type} className="mb-3 last:mb-0">
                  <p className="text-[11px] font-bold uppercase text-ink-faint tracking-wider px-2 py-1.5 flex items-center justify-between">
                    <span>{group.label}</span>
                    <span className="text-[11px] font-mono text-ink-faint normal-case">
                      {group.items.length < group.total
                        ? `top ${group.items.length} of ${group.total}${matchesCapped ? '+' : ''}`
                        : `${group.total}${matchesCapped ? '+' : ''} ${group.total === 1 && !matchesCapped ? 'match' : 'matches'}`}
                    </span>
                  </p>
                  {group.items.map((item) => {
                    const globalIndex = displayedResults.indexOf(item);
                    return renderResultItem(item, globalIndex);
                  })}
                </div>
              ))}
            </>
          )}
        </div>

        {/* Footer hints */}
        <div className="px-4 sm:px-5 py-2.5 border-t border-line/60 flex items-center justify-between text-[11px] text-ink-faint gap-3">
          <span>
            {hasQuery && status === 'ready'
              ? `${matchesLabel} ${matchesCapped || allResults.length !== 1 ? 'matches' : 'match'}`
              : 'Smart search across the full catalog'}
          </span>
          <div className="hidden sm:flex items-center gap-3">
            <span>
              <kbd className="px-1 py-0.5 bg-surface-2 border border-line/60 rounded font-mono text-[10px]">↑↓</kbd> Navigate
            </span>
            <span>
              <kbd className="px-1 py-0.5 bg-surface-2 border border-line/60 rounded font-mono text-[10px]">↵</kbd> Open
            </span>
            <span>
              <kbd className="px-1 py-0.5 bg-surface-2 border border-line/60 rounded font-mono text-[10px]">esc</kbd> Close
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
