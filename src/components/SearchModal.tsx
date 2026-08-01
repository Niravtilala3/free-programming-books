import React, { useState, useEffect, useRef, useCallback } from 'react';
import Fuse from 'fuse.js';

interface Resource {
  id: string;
  title: string;
  url: string;
  type: string;
  lang: string;
  langName: string;
  category: string;
  subcategory: string;
  authors: string;
  formats: string[];
}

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
  more: '📋 More',
};

const POPULAR_CATEGORIES = [
  'JavaScript', 'Python', 'Java', 'HTML and CSS', 'Machine Learning',
  'Git', 'Go', 'Ruby', 'TypeScript', 'Android', 'PHP', 'C',
];

export default function SearchModal() {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [catalog, setCatalog] = useState<Resource[]>([]);
  const [results, setResults] = useState<Resource[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [readingList, setReadingList] = useState<Set<string>>(new Set());
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const fuseRef = useRef<Fuse<Resource> | null>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  // Load reading list and recent searches from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem('reading-list');
      if (saved) setReadingList(new Set(JSON.parse(saved)));
      const recent = localStorage.getItem('recent-searches');
      if (recent) setRecentSearches(JSON.parse(recent));
    } catch { /* ignore */ }
  }, []);

  // Listen for open-search-modal event
  useEffect(() => {
    const handler = () => setIsOpen(true);
    window.addEventListener('open-search-modal', handler);
    return () => window.removeEventListener('open-search-modal', handler);
  }, []);

  // Fetch catalog on first open
  useEffect(() => {
    if (isOpen && catalog.length === 0) {
      setLoading(true);
      fetch('/data/catalog.json')
        .then((r) => r.json())
        .then((data: Resource[]) => {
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
          setLoading(false);
        })
        .catch(() => setLoading(false));
    }
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 100);
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
  }, [isOpen]);

  // Search
  useEffect(() => {
    if (!fuseRef.current || !query.trim()) {
      setResults([]);
      setSelectedIndex(0);
      return;
    }
    const res = fuseRef.current.search(query.trim(), { limit: 40 });
    setResults(res.map((r) => r.item));
    setSelectedIndex(0);
  }, [query]);

  const close = useCallback(() => {
    setIsOpen(false);
    setQuery('');
    setResults([]);
  }, []);

  const saveSearch = useCallback((q: string) => {
    if (!q.trim()) return;
    const updated = [q, ...recentSearches.filter((s) => s !== q)].slice(0, 5);
    setRecentSearches(updated);
    try { localStorage.setItem('recent-searches', JSON.stringify(updated)); } catch { /* */ }
  }, [recentSearches]);

  const toggleBookmark = useCallback((id: string) => {
    setReadingList((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      try { localStorage.setItem('reading-list', JSON.stringify([...next])); } catch { /* */ }
      return next;
    });
  }, []);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    const items = results.length > 0 ? results : [];
    if (e.key === 'Escape') { close(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setSelectedIndex((i) => Math.min(i + 1, items.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setSelectedIndex((i) => Math.max(i - 1, 0)); }
    if (e.key === 'Enter' && items[selectedIndex]) {
      saveSearch(query);
      window.open(items[selectedIndex].url, '_blank');
    }
  }, [results, selectedIndex, query, close, saveSearch]);

  // Scroll selected item into view
  useEffect(() => {
    const el = resultsRef.current?.children[selectedIndex] as HTMLElement;
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedIndex]);

  if (!isOpen) return null;

  const grouped = results.reduce<Record<string, Resource[]>>((acc, item) => {
    (acc[item.type] = acc[item.type] || []).push(item);
    return acc;
  }, {});

  return (
    <div className="fixed inset-0 z-[9999] flex items-start justify-center pt-[10vh]" onClick={close}>
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm animate-fade-in" />

      {/* Modal */}
      <div
        className="relative w-full max-w-2xl mx-4 rounded-2xl bg-slate-900/95 backdrop-blur-2xl border border-slate-700/60 shadow-2xl shadow-emerald-500/5 animate-slide-up"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Search Input */}
        <div className="flex items-center gap-3 px-5 py-4 border-b border-slate-800/80">
          <svg className="w-5 h-5 text-emerald-400 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search books, courses, topics..."
            className="flex-1 bg-transparent text-lg text-white placeholder-slate-500 outline-none font-medium"
          />
          <button onClick={close} className="p-1.5 text-slate-500 hover:text-white rounded-lg hover:bg-slate-800 transition-colors">
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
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
                  <p className="text-xs font-semibold uppercase text-slate-500 mb-2 tracking-wider">Recent Searches</p>
                  <div className="flex flex-wrap gap-2">
                    {recentSearches.map((s) => (
                      <button key={s} onClick={() => setQuery(s)} className="px-3 py-1.5 text-sm rounded-lg bg-slate-800/80 text-slate-300 hover:text-emerald-400 hover:bg-slate-800 border border-slate-700/50 transition-colors">
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {/* Popular Categories */}
              <div>
                <p className="text-xs font-semibold uppercase text-slate-500 mb-2 tracking-wider">Popular Topics</p>
                <div className="flex flex-wrap gap-2">
                  {POPULAR_CATEGORIES.map((cat) => (
                    <button key={cat} onClick={() => setQuery(cat)} className="px-3 py-1.5 text-sm rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500/20 hover:border-emerald-500/40 transition-colors font-medium">
                      {cat}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-center text-xs text-slate-600 pt-4">Press <kbd className="px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-slate-400 font-mono text-[10px]">ESC</kbd> to close</p>
            </div>
          )}

          {!loading && query && results.length === 0 && (
            <div className="text-center py-16 text-slate-500">
              <p className="text-4xl mb-3">🔍</p>
              <p className="text-lg font-medium">No results for "{query}"</p>
              <p className="text-sm mt-1">Try a different search term</p>
            </div>
          )}

          {!loading && results.length > 0 && Object.entries(grouped).map(([type, items]) => (
            <div key={type} className="mb-4">
              <p className="text-xs font-bold uppercase text-slate-500 tracking-wider px-2 py-1.5">{TYPE_LABELS[type] || type} ({items.length})</p>
              {items.slice(0, 8).map((item, idx) => {
                const globalIdx = results.indexOf(item);
                const isSelected = globalIdx === selectedIndex;
                const isBookmarked = readingList.has(item.id);
                return (
                  <div
                    key={item.id}
                    className={`group flex items-start gap-3 px-3 py-2.5 rounded-xl cursor-pointer transition-all ${isSelected ? 'bg-emerald-500/10 border border-emerald-500/30' : 'hover:bg-slate-800/60 border border-transparent'}`}
                    onClick={() => { saveSearch(query); window.open(item.url, '_blank'); }}
                    onMouseEnter={() => setSelectedIndex(globalIdx)}
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-white truncate group-hover:text-emerald-300 transition-colors">{item.title}</p>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/20">{item.category}</span>
                        {item.subcategory && <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-400 border border-cyan-500/20">{item.subcategory}</span>}
                        <span className="text-[11px] text-slate-500 truncate">{item.authors}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 flex-shrink-0 mt-0.5">
                      {item.formats.slice(0, 2).map((f) => (
                        <span key={f} className={`text-[10px] px-1.5 py-0.5 rounded-md border font-mono ${FORMAT_COLORS[f] || FORMAT_COLORS.WEB}`}>{f}</span>
                      ))}
                      <button
                        onClick={(e) => { e.stopPropagation(); toggleBookmark(item.id); }}
                        className={`p-1 rounded-md transition-colors ${isBookmarked ? 'text-emerald-400 bg-emerald-500/15' : 'text-slate-600 hover:text-emerald-400'}`}
                        title={isBookmarked ? 'Remove from Reading List' : 'Save to Reading List'}
                      >
                        <svg className="w-4 h-4" viewBox="0 0 24 24" fill={isBookmarked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" /></svg>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        {/* Footer */}
        {results.length > 0 && (
          <div className="px-5 py-2.5 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-500">
            <span>{results.length} results</span>
            <div className="flex items-center gap-3">
              <span><kbd className="px-1 py-0.5 bg-slate-800 border border-slate-700 rounded font-mono text-[10px]">↑↓</kbd> Navigate</span>
              <span><kbd className="px-1 py-0.5 bg-slate-800 border border-slate-700 rounded font-mono text-[10px]">↵</kbd> Open</span>
              <span><kbd className="px-1 py-0.5 bg-slate-800 border border-slate-700 rounded font-mono text-[10px]">esc</kbd> Close</span>
            </div>
          </div>
        )}
      </div>

      <style>{`
        @keyframes fade-in { from { opacity: 0; } to { opacity: 1; } }
        @keyframes slide-up { from { opacity: 0; transform: translateY(20px) scale(0.98); } to { opacity: 1; transform: translateY(0) scale(1); } }
        .animate-fade-in { animation: fade-in 0.15s ease-out; }
        .animate-slide-up { animation: slide-up 0.2s ease-out; }
      `}</style>
    </div>
  );
}
