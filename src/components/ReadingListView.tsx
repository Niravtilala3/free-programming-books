import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  getBookmarks,
  removeBookmark,
  clearBookmarks,
  exportBookmarksJSON,
  exportBookmarksMarkdown,
  importBookmarksJSON,
  type BookmarkItem,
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

const TYPE_CONFIG: Record<string, { label: string; icon: string }> = {
  books: { label: 'Books', icon: '📚' },
  courses: { label: 'Courses', icon: '🎓' },
  casts: { label: 'Podcasts', icon: '🎧' },
  more: { label: 'Cheat Sheets', icon: '📋' },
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
    window.addEventListener('storage', loadList);
    return () => {
      window.removeEventListener('reading-list-updated', loadList);
      window.removeEventListener('storage', loadList);
    };
  }, []);

  const copyToClipboard = async (text: string): Promise<boolean> => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
      // Fallback if clipboard API is unavailable
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.left = '-9999px';
      textarea.style.top = '-9999px';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const success = document.execCommand('copy');
      document.body.removeChild(textarea);
      return success;
    } catch {
      return false;
    }
  };

  const handleRemove = (id: string, title: string) => {
    removeBookmark(id);
    const shortTitle = title.length > 30 ? `${title.slice(0, 30)}...` : title;
    showToast(`Removed "${shortTitle}"`);
    loadList();
  };

  const handleClearAll = () => {
    if (confirm('Are you sure you want to clear your entire reading list?')) {
      clearBookmarks();
      showToast('Reading list cleared');
      loadList();
    }
  };

  const handleExportJSON = () => {
    if (items.length === 0) {
      showToast('Reading list is empty');
      return;
    }
    const data = exportBookmarksJSON();
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'devfreebooks-reading-list.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Exported reading list to JSON');
  };

  const handleCopyMarkdown = async () => {
    if (items.length === 0) {
      showToast('Reading list is empty');
      return;
    }
    const md = exportBookmarksMarkdown();
    const ok = await copyToClipboard(md);
    if (ok) {
      showToast('Copied Markdown checklist to clipboard!');
    } else {
      showToast('Failed to copy to clipboard');
    }
  };

  const handleCopyLink = async (url: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!url) {
      showToast('No URL available to copy');
      return;
    }
    const ok = await copyToClipboard(url);
    if (ok) {
      showToast('Copied link to clipboard!');
    } else {
      showToast('Failed to copy link');
    }
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const content = event.target?.result as string;
        const res = importBookmarksJSON(content);
        if (res.success) {
          showToast(`Imported ${res.count} new bookmark(s)!`);
          loadList();
        } else {
          showToast(res.error || 'Failed to import bookmarks');
        }
      } catch {
        showToast('Failed to parse import file');
      }
      if (fileInputRef.current) fileInputRef.current.value = '';
    };
    reader.onerror = () => {
      showToast('Error reading selected file');
      if (fileInputRef.current) fileInputRef.current.value = '';
    };
    reader.readAsText(file);
  };

  // Count items per type
  const typeCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    items.forEach((item) => {
      const t = item.type || 'books';
      counts[t] = (counts[t] || 0) + 1;
    });
    return counts;
  }, [items]);

  // Standard ordered types, filtered to only those present in items
  const availableTypes = useMemo(() => {
    const standardOrder = ['books', 'courses', 'casts', 'more'];
    const presentKeys = Object.keys(typeCounts);
    const orderedPresent = standardOrder.filter((t) => presentKeys.includes(t));
    const extraPresent = presentKeys.filter((t) => !standardOrder.includes(t));
    return [...orderedPresent, ...extraPresent];
  }, [typeCounts]);

  // Auto-reset filterType if current selection no longer exists
  useEffect(() => {
    if (filterType !== 'All' && !availableTypes.includes(filterType)) {
      setFilterType('All');
    }
  }, [availableTypes, filterType]);

  // Filter items by type and search text
  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      const matchesType = filterType === 'All' || item.type === filterType;
      if (!matchesType) return false;

      if (!search.trim()) return true;
      const q = search.toLowerCase().trim();
      const titleMatch = item.title ? item.title.toLowerCase().includes(q) : false;
      const catMatch = item.category ? item.category.toLowerCase().includes(q) : false;
      const authorMatch = item.authors ? item.authors.toLowerCase().includes(q) : false;
      const subcatMatch = item.subcategory ? item.subcategory.toLowerCase().includes(q) : false;

      return titleMatch || catMatch || authorMatch || subcatMatch;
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
        <div className="flex flex-wrap justify-center items-center gap-3">
          <a
            href="/books"
            className="inline-flex items-center gap-2 px-6 py-2.5 bg-emerald-500 text-slate-950 font-bold rounded-xl hover:bg-emerald-400 transition-colors shadow-lg shadow-emerald-500/20"
          >
            Explore Books
          </a>
          <a
            href="/courses"
            className="inline-flex items-center gap-2 px-6 py-2.5 bg-slate-800 text-slate-200 font-semibold rounded-xl border border-slate-700 hover:bg-slate-700 transition-colors"
          >
            Explore Courses
          </a>
          <button
            onClick={() => fileInputRef.current?.click()}
            className="px-5 py-2.5 bg-slate-800/80 text-slate-300 font-medium rounded-xl border border-slate-700 hover:bg-slate-700 hover:text-white transition-colors"
          >
            Import Backup
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json"
            onChange={handleImportFile}
            className="hidden"
          />
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        {/* Search inside reading list */}
        <div className="flex items-center gap-2 bg-slate-900/80 px-3 py-2 rounded-xl border border-slate-700/60 focus-within:border-emerald-500 focus-within:ring-1 focus-within:ring-emerald-500/30 w-full sm:w-72">
          <svg className="w-4 h-4 text-emerald-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter saved items..."
            aria-label="Filter saved items"
            className="bg-transparent text-sm text-white placeholder-slate-500 outline-none flex-1"
          />
          {search && (
            <button
              onClick={() => setSearch('')}
              className="text-slate-500 hover:text-slate-300 text-xs px-1"
              title="Clear search"
              aria-label="Clear search"
            >
              ✕
            </button>
          )}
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
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            Export JSON
          </button>

          <button
            onClick={() => fileInputRef.current?.click()}
            className="px-3.5 py-1.5 text-xs font-semibold text-slate-300 bg-slate-800/80 border border-slate-700 hover:border-emerald-500/40 rounded-xl hover:bg-slate-800 transition-all flex items-center gap-1.5"
            title="Import JSON backup file"
          >
            <svg className="w-3.5 h-3.5 text-amber-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
            Import JSON
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json"
            onChange={handleImportFile}
            className="hidden"
          />

          <button
            onClick={handleClearAll}
            className="px-3.5 py-1.5 text-xs font-semibold text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl hover:bg-red-500/20 transition-all"
            title="Clear all saved bookmarks"
          >
            Clear All
          </button>
        </div>
      </div>

      {/* Type Filter Pills */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-6">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setFilterType('All')}
            aria-pressed={filterType === 'All'}
            className={`text-xs px-3 py-1.5 rounded-lg border font-medium transition-all ${
              filterType === 'All'
                ? 'bg-emerald-500 text-slate-950 font-bold border-emerald-400 shadow-md shadow-emerald-500/20'
                : 'bg-slate-900/60 text-slate-400 border-slate-800 hover:text-white hover:border-slate-700'
            }`}
          >
            All ({items.length})
          </button>
          {availableTypes.map((type) => {
            const config = TYPE_CONFIG[type] || {
              label: type.charAt(0).toUpperCase() + type.slice(1),
              icon: '📄',
            };
            const isActive = filterType === type;
            const count = typeCounts[type] || 0;
            return (
              <button
                key={type}
                onClick={() => setFilterType(type)}
                aria-pressed={isActive}
                className={`text-xs px-3 py-1.5 rounded-lg border font-medium transition-all flex items-center gap-1.5 ${
                  isActive
                    ? 'bg-emerald-500 text-slate-950 font-bold border-emerald-400 shadow-md shadow-emerald-500/20'
                    : 'bg-slate-900/60 text-slate-400 border-slate-800 hover:text-white hover:border-slate-700'
                }`}
              >
                <span>{config.icon}</span>
                <span>
                  {config.label} ({count})
                </span>
              </button>
            );
          })}
        </div>

        <span className="text-xs text-slate-400 font-mono">
          Showing {filteredItems.length.toLocaleString()} of {items.length.toLocaleString()} saved
        </span>
      </div>

      {/* Grid of Saved Resources or Filter Empty State */}
      {filteredItems.length === 0 ? (
        <div className="text-center py-16 text-slate-500">
          <p className="text-4xl mb-3">🔍</p>
          <p className="text-lg font-medium text-white">No saved resources match your filter</p>
          <p className="text-sm mt-1 mb-4">Try clearing your search query or selecting a different type</p>
          <button
            onClick={() => {
              setSearch('');
              setFilterType('All');
            }}
            className="px-4 py-2 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-xl text-sm font-semibold transition-colors"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredItems.map((item) => (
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
                  {/* Copy Link Button */}
                  <button
                    onClick={(e) => handleCopyLink(item.url, e)}
                    title="Copy resource URL"
                    aria-label={`Copy URL for ${item.title}`}
                    className="p-1.5 rounded-lg bg-slate-800/60 text-slate-500 border border-slate-700/60 hover:text-slate-200 hover:border-slate-600 transition-all"
                  >
                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
                      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
                    </svg>
                  </button>

                  {/* Remove Button */}
                  <button
                    onClick={() => handleRemove(item.id, item.title)}
                    title="Remove from reading list"
                    aria-label={`Remove "${item.title}" from reading list`}
                    className="p-1.5 rounded-lg bg-slate-800/60 text-slate-500 border border-slate-700/60 hover:text-red-400 hover:border-red-500/40 hover:bg-red-500/10 transition-all"
                  >
                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <line x1="18" y1="6" x2="6" y2="18" />
                      <line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button>

                  {/* Type Icon */}
                  <span className="text-lg ml-0.5" title={item.type}>
                    {TYPE_ICONS[item.type] || '📄'}
                  </span>
                </div>
              </div>

              {/* Category, Subcategory, Language pills */}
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

              {/* Author */}
              <p className="text-xs text-slate-400 truncate">{item.authors || 'Community Contributed'}</p>

              {/* Footer: Format badges & Open link */}
              <div className="flex items-center justify-between mt-auto pt-2 border-t border-slate-800/50">
                <div className="flex flex-wrap gap-1">
                  {(item.formats || ['WEB']).slice(0, 3).map((f, idx) => (
                    <span
                      key={`${f}-${idx}`}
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
                  aria-label={`Open "${item.title}" in new tab`}
                  className="text-xs text-emerald-400 hover:text-emerald-300 font-medium flex items-center gap-1 group-hover:underline transition-all"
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
      )}
    </div>
  );
}
