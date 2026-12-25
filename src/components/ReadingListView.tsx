import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  getBookmarks,
  removeBookmark,
  clearBookmarks,
  exportBookmarksJSON,
  exportBookmarksMarkdown,
  importBookmarksJSON,
  isSafeResourceUrl,
  type BookmarkItem,
} from '../utils/bookmarks';
import { showToast } from '../utils/toast';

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

const collator =
  typeof Intl !== 'undefined' && Intl.Collator
    ? new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })
    : null;

const compareTitles = (a: BookmarkItem, b: BookmarkItem) =>
  collator ? collator.compare(a.title || '', b.title || '') : (a.title || '').localeCompare(b.title || '');

export default function ReadingListView() {
  const [items, setItems] = useState<BookmarkItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState('All');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'title'>('recent');
  const [confirmClear, setConfirmClear] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const clearTimerRef = useRef<number | null>(null);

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
      if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
    };
  }, []);

  // If the last item disappears, leave the confirm state.
  useEffect(() => {
    if (items.length === 0 && confirmClear) setConfirmClear(false);
  }, [items.length, confirmClear]);

  const copyToClipboard = async (text: string): Promise<boolean> => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.left = '-9999px';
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
    const shortTitle = title.length > 30 ? `${title.slice(0, 30)}…` : title;
    showToast(`Removed “${shortTitle}”`, 'info');
    loadList();
  };

  const beginClearAll = () => {
    if (confirmClear) {
      if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
      clearBookmarks();
      setConfirmClear(false);
      showToast('Reading list cleared', 'info');
      loadList();
      return;
    }
    setConfirmClear(true);
    if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
    clearTimerRef.current = window.setTimeout(() => setConfirmClear(false), 5000);
  };

  const cancelClearAll = () => {
    if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
    setConfirmClear(false);
  };

  const handleExportJSON = () => {
    if (items.length === 0) {
      showToast('Reading list is empty', 'info');
      return;
    }
    const data = exportBookmarksJSON();
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'devfreebooks-reading-list.json';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
    showToast('Exported reading list to JSON', 'success');
  };

  const handleCopyMarkdown = async () => {
    if (items.length === 0) {
      showToast('Reading list is empty', 'info');
      return;
    }
    const ok = await copyToClipboard(exportBookmarksMarkdown());
    if (ok) showToast('Copied Markdown checklist to clipboard', 'success');
    else showToast('Failed to copy to clipboard', 'error');
  };

  const handleCopyLink = async (url: string, event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isSafeResourceUrl(url)) {
      showToast('No valid URL available to copy', 'error');
      return;
    }
    const ok = await copyToClipboard(url);
    if (ok) showToast('Link copied to clipboard', 'success');
    else showToast('Failed to copy link', 'error');
  };

  const handleImportFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > 2_000_000) {
      showToast('Backup file is too large (max 2 MB)', 'error');
      input.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = (loadEvent) => {
      try {
        const content = loadEvent.target?.result as string;
        const res = importBookmarksJSON(content);
        if (res.success) {
          if (res.count > 0) showToast(`Imported ${res.count} new bookmark${res.count === 1 ? '' : 's'}`, 'success');
          else showToast('No new bookmarks found in that file', 'info');
          loadList();
        } else {
          showToast(res.error || 'Failed to import bookmarks', 'error');
        }
      } catch {
        showToast('Failed to parse import file', 'error');
      }
      input.value = '';
    };
    reader.onerror = () => {
      showToast('Error reading selected file', 'error');
      input.value = '';
    };
    reader.readAsText(file);
  };

  const typeCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of items) {
      const type = item.type || 'books';
      counts[type] = (counts[type] || 0) + 1;
    }
    return counts;
  }, [items]);

  const availableTypes = useMemo(() => {
    const standardOrder = ['books', 'courses', 'casts', 'more'];
    const presentKeys = Object.keys(typeCounts);
    const orderedPresent = standardOrder.filter((type) => presentKeys.includes(type));
    const extraPresent = presentKeys.filter((type) => !standardOrder.includes(type));
    return [...orderedPresent, ...extraPresent];
  }, [typeCounts]);

  useEffect(() => {
    if (filterType !== 'All' && !availableTypes.includes(filterType)) setFilterType('All');
  }, [availableTypes, filterType]);

  const filteredItems = useMemo(() => {
    const query = search.toLowerCase().trim();
    const filtered = items.filter((item) => {
      if (filterType !== 'All' && item.type !== filterType) return false;
      if (!query) return true;
      return [item.title, item.category, item.authors, item.subcategory, item.langName]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query));
    });
    return [...filtered].sort((a, b) => {
      if (sortBy === 'title') return compareTitles(a, b);
      return (b.savedAt || 0) - (a.savedAt || 0) || compareTitles(a, b);
    });
  }, [items, filterType, search, sortBy]);

  const importInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept=".json,application/json"
      onChange={handleImportFile}
      className="hidden"
      aria-hidden="true"
      tabIndex={-1}
    />
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-ink-muted gap-3" role="status">
        <span className="w-5 h-5 border-2 border-accent border-t-transparent rounded-full animate-spin" aria-hidden="true" />
        Loading your reading list…
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="text-center py-16 sm:py-20 glass-panel rounded-2xl px-4">
        <p className="text-5xl sm:text-6xl mb-4" aria-hidden="true">📖</p>
        <h2 className="text-2xl font-bold text-ink mb-2">Your reading list is empty</h2>
        <p className="text-ink-muted mb-8 max-w-md mx-auto">
          Bookmark any book, course, podcast, or cheat sheet to keep it here for later — it works offline too.
        </p>
        <div className="flex flex-wrap justify-center items-center gap-3">
          <a href="/books" className="inline-flex items-center gap-2 px-6 py-2.5 bg-emerald-500 text-slate-950 font-bold rounded-xl hover:bg-emerald-400 transition-colors shadow-lg shadow-emerald-500/20">
            Explore Books
          </a>
          <a href="/courses" className="inline-flex items-center gap-2 px-6 py-2.5 bg-field/70 text-ink font-semibold rounded-xl border border-line/70 hover:bg-surface-2 transition-colors">
            Explore Courses
          </a>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-5 py-2.5 bg-field/70 text-ink-soft font-medium rounded-xl border border-line/70 hover:bg-surface-2 hover:text-ink transition-colors"
          >
            Import Backup
          </button>
          {importInput}
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Action bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          <div className="flex items-center gap-2 bg-field/80 px-3 py-2 rounded-xl border border-line/70 focus-within:border-accent transition-colors w-full sm:w-64">
            <svg className="w-4 h-4 text-accent flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              type="text"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Filter saved items..."
              aria-label="Filter saved items"
              className="bg-transparent text-sm text-ink placeholder:text-ink-faint outline-none flex-1 min-w-0"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="text-ink-muted hover:text-ink text-xs px-1"
                title="Clear search"
                aria-label="Clear search"
              >
                ✕
              </button>
            )}
          </div>

          <select
            value={sortBy}
            onChange={(event) => setSortBy(event.target.value as 'recent' | 'title')}
            aria-label="Sort reading list"
            className="bg-field/80 text-sm text-ink-soft border border-line/70 rounded-xl px-3 py-2 outline-none focus:border-accent transition-colors"
          >
            <option value="recent">Sort: Recently added</option>
            <option value="title">Sort: Title (A–Z)</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopyMarkdown}
            className="px-3.5 py-2 text-xs font-semibold text-ink-soft bg-field/70 border border-line/70 hover:border-accent/40 rounded-xl hover:bg-surface-2 transition-colors flex items-center gap-1.5"
            title="Copy formatted Markdown checklist"
          >
            <svg className="w-3.5 h-3.5 text-accent" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
              <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
            </svg>
            Copy Markdown
          </button>

          <button
            type="button"
            onClick={handleExportJSON}
            className="px-3.5 py-2 text-xs font-semibold text-ink-soft bg-field/70 border border-line/70 hover:border-accent/40 rounded-xl hover:bg-surface-2 transition-colors flex items-center gap-1.5"
            title="Download JSON backup file"
          >
            <svg className="w-3.5 h-3.5 text-accent" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            Export JSON
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-3.5 py-2 text-xs font-semibold text-ink-soft bg-field/70 border border-line/70 hover:border-accent/40 rounded-xl hover:bg-surface-2 transition-colors flex items-center gap-1.5"
            title="Import JSON backup file"
          >
            <svg className="w-3.5 h-3.5 text-accent" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
            Import JSON
          </button>
          {importInput}

          {confirmClear ? (
            <div className="flex items-center gap-1.5" role="group" aria-label="Confirm clearing reading list">
              <button
                type="button"
                onClick={beginClearAll}
                className="px-3.5 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-500 rounded-xl transition-colors"
              >
                Confirm clear ({items.length})
              </button>
              <button
                type="button"
                onClick={cancelClearAll}
                className="px-3 py-2 text-xs font-semibold text-ink-soft bg-field/70 border border-line/70 rounded-xl hover:bg-surface-2 transition-colors"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={beginClearAll}
              className="px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl hover:bg-rose-500/20 transition-colors"
              title="Clear all saved bookmarks"
            >
              Clear all
            </button>
          )}
        </div>
      </div>

      {/* Type filter pills */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setFilterType('All')}
            aria-pressed={filterType === 'All'}
            className={`text-xs px-3 py-1.5 rounded-lg border font-medium transition-colors ${
              filterType === 'All'
                ? 'bg-emerald-500 text-slate-950 font-bold border-emerald-400'
                : 'bg-field/60 text-ink-muted border-line/70 hover:text-ink hover:border-line'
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
                type="button"
                onClick={() => setFilterType(type)}
                aria-pressed={isActive}
                className={`text-xs px-3 py-1.5 rounded-lg border font-medium transition-colors flex items-center gap-1.5 ${
                  isActive
                    ? 'bg-emerald-500 text-slate-950 font-bold border-emerald-400'
                    : 'bg-field/60 text-ink-muted border-line/70 hover:text-ink hover:border-line'
                }`}
              >
                <span aria-hidden="true">{config.icon}</span>
                <span>
                  {config.label} ({count})
                </span>
              </button>
            );
          })}
        </div>

        <span className="text-xs text-ink-muted font-mono" aria-live="polite">
          Showing {filteredItems.length.toLocaleString()} of {items.length.toLocaleString()} saved
        </span>
      </div>

      {/* Saved resource grid or empty-filter state */}
      {filteredItems.length === 0 ? (
        <div className="text-center py-16">
          <p className="text-4xl mb-3" aria-hidden="true">🔍</p>
          <h2 className="text-lg font-semibold text-ink">No saved resources match your filter</h2>
          <p className="text-sm text-ink-muted mt-1 mb-5">
            Try clearing your search query or choosing a different type.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setFilterType('All');
            }}
            className="px-5 py-2.5 bg-emerald-500/10 hover:bg-emerald-500/20 text-accent border border-accent/30 rounded-xl text-sm font-semibold transition-colors"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredItems.map((item) => {
            const safeUrl = isSafeResourceUrl(item.url);
            const categoryLink = `/category/${encodeURIComponent(item.categorySlug || item.category)}`;
            return (
              <article
                key={item.id}
                className="group glass-panel glass-panel-hover rounded-xl p-4 flex flex-col gap-3 h-full relative"
              >
                <div className="flex items-start justify-between gap-2">
                  {safeUrl ? (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm font-semibold text-ink group-hover:text-accent transition-colors line-clamp-2 leading-snug flex-1"
                    >
                      {item.title}
                    </a>
                  ) : (
                    <span className="text-sm font-semibold text-ink line-clamp-2 leading-snug flex-1">
                      {item.title}
                    </span>
                  )}
                  <div className="flex items-center gap-1 flex-shrink-0">
                    {safeUrl && (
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
                    )}

                    <button
                      type="button"
                      onClick={() => handleRemove(item.id, item.title)}
                      title="Remove from reading list"
                      aria-label={`Remove ${item.title} from reading list`}
                      className="p-2 rounded-lg bg-field/60 text-ink-muted border border-line/70 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-500/40 transition-colors"
                    >
                      <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                        <line x1="18" y1="6" x2="6" y2="18" />
                        <line x1="6" y1="6" x2="18" y2="18" />
                      </svg>
                    </button>

                    <span className="text-lg ml-0.5" title={item.type} aria-hidden="true">
                      {TYPE_ICONS[item.type] || '📄'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <a href={categoryLink} className="badge tone-accent hover:brightness-110 transition">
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
                  {safeUrl ? (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open ${item.title} in a new tab`}
                      className="text-xs text-accent hover:underline font-medium flex items-center gap-1 transition-colors"
                    >
                      Open
                      <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M7 17L17 7M17 7H7M17 7v10" />
                      </svg>
                    </a>
                  ) : (
                    <span className="text-[11px] text-ink-faint font-mono">No URL saved</span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
