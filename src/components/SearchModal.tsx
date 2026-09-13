import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import Fuse from 'fuse.js';
import { toggleBookmark, getBookmarks } from '../utils/bookmarks';
import { showToast } from '../utils/toast';

interface Resource {
  id: string;
  title: string;
  url: string;
  type: string;
  lang?: string;
  langName?: string;
  category: string;
  subcategory?: string;
  authors: string;
  formats: string[];
}

type TabType = 'all' | 'books' | 'courses' | 'casts' | 'more';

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

const FORMAT_COLORS: Record<string, string> = {
  PDF: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  VIDEO: 'bg-purple-500/20 text-purple-300 border-purple-500/30',
  WEB: 'bg-slate-600/30 text-slate-300 border-slate-600/40',
  HTML: 'bg-teal-500/20 text-teal-300 border-teal-500/30',
  EPUB: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  IPYNB: 'bg-orange-500/20 text-orange-300 border-orange-500/30',
};

const TYPE_LABELS: Record<string, string> = {
  books: '📚 Books',
  courses: '🎓 Courses',
  casts: '🎧 Podcasts',
  more: '📋 Cheat Sheets',
};

const POPULAR_CATEGORIES = [
  'JavaScript', 'Python', 'Java', 'HTML and CSS', 'Machine Learning',
  'Git', 'Go', 'Ruby', 'TypeScript', 'Android', 'PHP', 'C',
];

export default function SearchModal() {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState<TabType>('all');
  const [catalog, setCatalog] = useState<Resource[]>([]);
  const [allResults, setAllResults] = useState<Resource[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(() => {
    if (typeof window === 'undefined') return new Set();
    return new Set(getBookmarks().map((b) => b.id));
  });
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  const inputRef = useRef<HTMLInputElement>(null);
  const fuseRef = useRef<Fuse<Resource> | null>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const isKeyboardNavRef = useRef(false);

  // Sync bookmarks with localStorage & external events
  useEffect(() => {
    const syncBookmarks = () => {
      const items = getBookmarks();
      setBookmarkedIds(new Set(items.map((b) => b.id)));
    };

    syncBookmarks();
    window.addEventListener('reading-list-updated', syncBookmarks);
    window.addEventListener('storage', syncBookmarks);
    return () => {
      window.removeEventListener('reading-list-updated', syncBookmarks);
      window.removeEventListener('storage', syncBookmarks);
    };
  }, []);

  // Load recent searches from localStorage
  useEffect(() => {
    try {
      const recent = localStorage.getItem('recent-searches');
      if (recent) setRecentSearches(JSON.parse(recent));
    } catch {
      /* ignore */
    }
  }, []);

  const close = useCallback(() => {
    setIsOpen(false);
    setQuery('');
    setAllResults([]);
    setActiveTab('all');
    setSelectedIndex(0);
  }, []);

  // Listen for open-search-modal and global shortcuts (Cmd+K, Ctrl+K, Escape)
  useEffect(() => {
    const handleOpen = () => setIsOpen(true);
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        if (isOpen) close(); else setIsOpen(true);
      } else if (e.key === 'Escape' && isOpen) {
        e.preventDefault();
        close();
      }
    };

    window.addEventListener('open-search-modal', handleOpen);
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => {
      window.removeEventListener('open-search-modal', handleOpen);
      window.removeEventListener('keydown', handleGlobalKeyDown);
    };
  }, [isOpen, close]);

  // Fetch catalog on first open: search-index.json with fallback to catalog.json
  const fetchCatalogData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/data/search-index.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: Resource[] = await res.json();
      setCatalog(data);
      fuseRef.current = new Fuse(data, {
        keys: [
          { name: 'title', weight: 0.4 },
          { name: 'category', weight: 0.3 },
          { name: 'authors', weight: 0.15 },
          { name: 'subcategory', weight: 0.15 },
        ],
        threshold: 0.35,
        includeScore: true,
      });
    } catch (err) {
      console.warn('Failed to load search-index.json, falling back to catalog.json', err);
      try {
        const fallbackRes = await fetch('/data/catalog.json');
        if (!fallbackRes.ok) throw new Error(`HTTP ${fallbackRes.status}`);
        const fallbackData: Resource[] = await fallbackRes.json();
        setCatalog(fallbackData);
        fuseRef.current = new Fuse(fallbackData, {
          keys: [
            { name: 'title', weight: 0.4 },
            { name: 'category', weight: 0.3 },
            { name: 'authors', weight: 0.15 },
            { name: 'subcategory', weight: 0.15 },
          ],
          threshold: 0.35,
          includeScore: true,
        });
      } catch (fallbackErr) {
        console.error('Failed to load catalog fallback', fallbackErr);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen && catalog.length === 0 && !loading) {
      fetchCatalogData();
    }
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 80);
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen, catalog.length, loading, fetchCatalogData]);

  // Search
  useEffect(() => {
    if (!fuseRef.current || !query.trim()) {
      setAllResults([]);
      setSelectedIndex(0);
      return;
    }
    const res = fuseRef.current.search(query.trim(), { limit: 120 });
    setAllResults(res.map((r) => r.item));
    setSelectedIndex(0);
  }, [query, catalog]);

  const saveSearch = useCallback((q: string) => {
    if (!q.trim()) return;
    const updated = [q, ...recentSearches.filter((s) => s !== q)].slice(0, 5);
    setRecentSearches(updated);
    try {
      localStorage.setItem('recent-searches', JSON.stringify(updated));
    } catch {
      /* ignore */
    }
  }, [recentSearches]);

  const clearRecentSearches = useCallback(() => {
    setRecentSearches([]);
    try {
      localStorage.removeItem('recent-searches');
    } catch {
      /* ignore */
    }
  }, []);

  // Bookmark toggle using unified bookmarks utility and reactive sync
  const handleBookmarkToggle = useCallback((item: Resource, e: React.MouseEvent) => {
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
    setBookmarkedIds((prev) => {
      const next = new Set(prev);
      if (added) next.add(item.id);
      else next.delete(item.id);
      return next;
    });
    showToast(added ? `Saved "${item.title.slice(0, 30)}..."` : 'Removed from Reading List');
  }, []);

  // Copy link using navigator.clipboard
  const handleCopyLink = useCallback(async (item: Resource, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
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
        document.execCommand('copy');
        document.body.removeChild(textArea);
      }
      showToast('Resource link copied to clipboard!');
    } catch (err) {
      console.error('Failed to copy link', err);
      showToast('Failed to copy link');
    }
  }, []);

  // Compute matching item count per tab for badges
  const tabCounts = useMemo(() => {
    const counts: Record<TabType, number> = {
      all: allResults.length,
      books: 0,
      courses: 0,
      casts: 0,
      more: 0,
    };
    for (const item of allResults) {
      if (item.type in counts) {
        counts[item.type as TabType]++;
      }
    }
    return counts;
  }, [allResults]);

  // Compute displayed results based on active tab
  const displayedResults = useMemo(() => {
    if (activeTab === 'all') {
      const ordered: Resource[] = [];
      for (const type of ['books', 'courses', 'casts', 'more']) {
        const matching = allResults.filter((r) => r.type === type);
        ordered.push(...matching.slice(0, 10));
      }
      const other = allResults.filter((r) => !['books', 'courses', 'casts', 'more'].includes(r.type));
      ordered.push(...other.slice(0, 10));
      return ordered;
    }
    return allResults.filter((r) => r.type === activeTab).slice(0, 40);
  }, [allResults, activeTab]);

  // Keyboard navigation
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      isKeyboardNavRef.current = true;
      setSelectedIndex((i) => Math.min(i + 1, Math.max(0, displayedResults.length - 1)));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      isKeyboardNavRef.current = true;
      setSelectedIndex((i) => Math.max(i - 1, 0));
      return;
    }
    if (e.key === 'Enter' && e.target === inputRef.current && displayedResults[selectedIndex]) {
      e.preventDefault();
      saveSearch(query);
      window.open(displayedResults[selectedIndex].url, '_blank', 'noopener,noreferrer');
    }
  }, [displayedResults, selectedIndex, query, close, saveSearch]);

  // Scroll selected item into view
  useEffect(() => {
    if (!isKeyboardNavRef.current) return;
    const el = resultsRef.current?.querySelector(`[data-result-index="${selectedIndex}"]`) as HTMLElement;
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedIndex]);

  if (!isOpen) return null;

  const hasQueryResults = query.trim().length > 0 && allResults.length > 0;

  const renderResultItem = (item: Resource, globalIdx: number) => {
    const isSelected = globalIdx === selectedIndex;
    const isBookmarkedItem = bookmarkedIds.has(item.id);

    return (
      <div
        key={item.id}
        data-result-index={globalIdx}
        className={`group flex items-start gap-3 px-3 py-2.5 rounded-xl cursor-pointer transition-all ${
          isSelected
            ? 'bg-emerald-500/10 border border-emerald-500/30 shadow-sm shadow-emerald-500/5'
            : 'hover:bg-slate-800/60 border border-transparent'
        }`}
        onClick={() => {
          saveSearch(query);
          window.open(item.url, '_blank', 'noopener,noreferrer');
        }}
        onMouseEnter={() => {
          isKeyboardNavRef.current = false;
          setSelectedIndex(globalIdx);
        }}
      >
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-white truncate group-hover:text-emerald-300 transition-colors">
            {item.title}
          </p>
          <div className="flex items-center gap-2 mt-1 flex-wrap">
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/20">
              {item.category}
            </span>
            {item.subcategory && (
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-400 border border-cyan-500/20">
                {item.subcategory}
              </span>
            )}
            {item.authors && (
              <span className="text-[11px] text-slate-500 truncate max-w-[220px]">
                {item.authors}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0 mt-0.5">
          {item.formats &&
            item.formats.slice(0, 2).map((f) => (
              <span
                key={f}
                className={`text-[10px] px-1.5 py-0.5 rounded-md border font-mono ${
                  FORMAT_COLORS[f] || FORMAT_COLORS.WEB
                }`}
              >
                {f}
              </span>
            ))}
          {/* Copy Link Button */}
          <button
            type="button"
            onClick={(e) => handleCopyLink(item, e)}
            title="Copy link"
            aria-label={`Copy link for ${item.title}`}
            className="p-1.5 rounded-md text-slate-500 hover:text-emerald-400 hover:bg-slate-800 transition-colors"
          >
            <svg
              className="w-4 h-4"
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
          {/* Bookmark Button */}
          <button
            type="button"
            onClick={(e) => handleBookmarkToggle(item, e)}
            className={`p-1.5 rounded-md transition-colors ${
              isBookmarkedItem
                ? 'text-emerald-400 bg-emerald-500/15'
                : 'text-slate-600 hover:text-emerald-400 hover:bg-slate-800'
            }`}
            title={isBookmarkedItem ? 'Remove from Reading List' : 'Save to Reading List'}
            aria-label={isBookmarkedItem ? `Remove ${item.title} from Reading List` : `Save ${item.title} to Reading List`}
          >
            <svg
              className="w-4 h-4"
              viewBox="0 0 24 24"
              fill={isBookmarkedItem ? 'currentColor' : 'none'}
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
            </svg>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-[9999] flex items-start justify-center pt-[10vh]" onClick={close}>
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm animate-fade-in" />

      {/* Modal Dialog */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search Catalog"
        className="relative w-full max-w-2xl mx-4 rounded-2xl bg-slate-900/95 backdrop-blur-2xl border border-slate-700/60 shadow-2xl shadow-emerald-500/5 animate-slide-up flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Search Input */}
        <div className="flex items-center gap-3 px-5 py-4 border-b border-slate-800/80">
          <svg
            className="w-5 h-5 text-emerald-400 flex-shrink-0"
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
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search books, courses, topics..."
            aria-label="Search resources"
            className="flex-1 bg-transparent text-lg text-white placeholder-slate-500 outline-none font-medium"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search input"
              className="text-slate-500 hover:text-slate-300 p-1 text-xs rounded-md"
            >
              ✕
            </button>
          )}
          <button
            type="button"
            onClick={close}
            aria-label="Close search dialog"
            className="p-1.5 text-slate-500 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Type Filter Tabs */}
        <div className="flex items-center gap-1.5 px-5 py-2.5 border-b border-slate-800/80 bg-slate-900/40 overflow-x-auto no-scrollbar">
          {TABS.map((tab) => {
            const isSelected = activeTab === tab.id;
            const count = tabCounts[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                aria-label={`Filter by ${tab.label}`}
                aria-pressed={isSelected}
                onClick={() => {
                  setActiveTab(tab.id);
                  setSelectedIndex(0);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  isSelected
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 shadow-sm shadow-emerald-500/10'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border-slate-700/50 bg-slate-800/30'
                }`}
              >
                <span>{tab.label}</span>
                {hasQueryResults && (
                  <span
                    className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full ${
                      isSelected
                        ? 'bg-emerald-500/30 text-emerald-200'
                        : 'bg-slate-800 text-slate-400 border border-slate-700/50'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Content Area */}
        <div ref={resultsRef} className="max-h-[60vh] overflow-y-auto p-3">
          {loading && (
            <div className="flex items-center justify-center py-16 text-slate-400 gap-3">
              <div className="w-5 h-5 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
              Loading catalog...
            </div>
          )}

          {!loading && !query && (
            <div className="space-y-5 p-2">
              {/* Recent Searches */}
              {recentSearches.length > 0 && (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-xs font-semibold uppercase text-slate-500 tracking-wider">Recent Searches</p>
                    <button
                      type="button"
                      onClick={clearRecentSearches}
                      className="text-[11px] text-slate-500 hover:text-slate-300 transition-colors"
                    >
                      Clear
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {recentSearches.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setQuery(s)}
                        className="px-3 py-1.5 text-sm rounded-lg bg-slate-800/80 text-slate-300 hover:text-emerald-400 hover:bg-slate-800 border border-slate-700/50 transition-colors"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {/* Popular Topics */}
              <div>
                <p className="text-xs font-semibold uppercase text-slate-500 mb-2 tracking-wider">Popular Topics</p>
                <div className="flex flex-wrap gap-2">
                  {POPULAR_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setQuery(cat)}
                      className="px-3 py-1.5 text-sm rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500/20 hover:border-emerald-500/40 transition-colors font-medium"
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-center text-xs text-slate-600 pt-4">
                Press <kbd className="px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-slate-400 font-mono text-[10px]">ESC</kbd> to close
              </p>
            </div>
          )}

          {!loading && query && displayedResults.length === 0 && (
            <div className="text-center py-16 text-slate-500">
              <p className="text-4xl mb-3">🔍</p>
              <p className="text-lg font-medium">
                No results for "{query}"{activeTab !== 'all' ? ` in ${TYPE_LABELS[activeTab] || activeTab}` : ''}
              </p>
              <p className="text-sm mt-1">Try a different search term or category tab</p>
            </div>
          )}

          {!loading && displayedResults.length > 0 && (
            activeTab === 'all' ? (
              <>
                {(['books', 'courses', 'casts', 'more'] as const).map((type) => {
                  const typeItems = displayedResults.filter((item) => item.type === type);
                  if (typeItems.length === 0) return null;
                  return (
                    <div key={type} className="mb-4">
                      <p className="text-xs font-bold uppercase text-slate-500 tracking-wider px-2 py-1.5 flex items-center justify-between">
                        <span>{TYPE_LABELS[type] || type}</span>
                        <span className="text-[11px] font-mono text-slate-600">
                          {tabCounts[type] || typeItems.length}
                        </span>
                      </p>
                      {typeItems.map((item) => {
                        const globalIdx = displayedResults.indexOf(item);
                        return renderResultItem(item, globalIdx);
                      })}
                    </div>
                  );
                })}
                {displayedResults.filter((item) => !['books', 'courses', 'casts', 'more'].includes(item.type)).length > 0 && (
                  <div className="mb-4">
                    <p className="text-xs font-bold uppercase text-slate-500 tracking-wider px-2 py-1.5">
                      Other ({displayedResults.filter((item) => !['books', 'courses', 'casts', 'more'].includes(item.type)).length})
                    </p>
                    {displayedResults
                      .filter((item) => !['books', 'courses', 'casts', 'more'].includes(item.type))
                      .map((item) => {
                        const globalIdx = displayedResults.indexOf(item);
                        return renderResultItem(item, globalIdx);
                      })}
                  </div>
                )}
              </>
            ) : (
              <div className="mb-4">
                <p className="text-xs font-bold uppercase text-slate-500 tracking-wider px-2 py-1.5 flex items-center justify-between">
                  <span>{TYPE_LABELS[activeTab] || activeTab}</span>
                  <span className="text-[11px] font-mono text-slate-600">
                    {displayedResults.length}
                  </span>
                </p>
                {displayedResults.map((item, idx) => renderResultItem(item, idx))}
              </div>
            )
          )}
        </div>

        {/* Footer */}
        {displayedResults.length > 0 && (
          <div className="px-5 py-2.5 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-500">
            <span>
              {displayedResults.length} {displayedResults.length === 1 ? 'result' : 'results'}
              {activeTab !== 'all' && allResults.length !== displayedResults.length && ` (${allResults.length} total)`}
            </span>
            <div className="flex items-center gap-3">
              <span>
                <kbd className="px-1 py-0.5 bg-slate-800 border border-slate-700 rounded font-mono text-[10px]">↑↓</kbd> Navigate
              </span>
              <span>
                <kbd className="px-1 py-0.5 bg-slate-800 border border-slate-700 rounded font-mono text-[10px]">↵</kbd> Open
              </span>
              <span>
                <kbd className="px-1 py-0.5 bg-slate-800 border border-slate-700 rounded font-mono text-[10px]">esc</kbd> Close
              </span>
            </div>
          </div>
        )}
      </div>

      <style>{`
        @keyframes fade-in { from { opacity: 0; } to { opacity: 1; } }
        @keyframes slide-up { from { opacity: 0; transform: translateY(20px) scale(0.98); } to { opacity: 1; transform: translateY(0) scale(1); } }
        .animate-fade-in { animation: fade-in 0.15s ease-out; }
        .animate-slide-up { animation: slide-up 0.2s ease-out; }
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
      `}</style>
    </div>
  );
}
