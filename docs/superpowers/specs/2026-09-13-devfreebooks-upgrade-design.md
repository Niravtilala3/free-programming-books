# DevFreeBooks Usability & Performance Architecture Design Spec

- **Date:** 2026-09-13
- **Status:** Approved
- **Scope:** Frontend Usability, Bookmarking & Reading List, Performance Optimization, Data Partitioning, Search Modal & Filtering for DevFreeBooks

---

## 1. Overview & Goals

DevFreeBooks is an open tech knowledge web catalog built on top of the free-programming-books repository using Astro and React. Currently, the application processes a single monolithic `catalog.json` (~10,585 items, 2.9 MB uncompressed) and renders thousands of HTML DOM elements statically on listing pages (`/books`, `/courses`, etc.), using repetitive DOM-filtering scripts. Furthermore, bookmarking is only accessible via the Cmd+K search modal, resource cards lack quick bookmark/copy controls, and the reading list page re-downloads the entire catalog over the network.

### Primary Objectives:
1. **Performance & Rendering Optimization:** Replace bloated full-catalog DOM dumps with a hybrid SSR/client architecture. Render an initial slice (24–30 cards) for instant SEO and FCP, while a unified React island (`ResourceCatalog.tsx`) manages dynamic pagination, sorting, and filtering without degrading browser memory.
2. **Data Pipeline Partitioning:** Update `scripts/parse-repo.js` to produce type-specific JSON bundles (`books.json`, `courses.json`, `casts.json`, `more.json`) and an optimized `search-index.json`.
3. **Unified Reactive Bookmarking:** Add bookmark buttons directly to all resource cards, store rich metadata in `localStorage` for 100% offline-ready instant loading on `/reading-list`, and synchronize states across cards, search modal, and a dynamic Navbar badge via a `reading-list-updated` custom event bus.
4. **Rich Usability & Discovery:** Provide instant sorting (A–Z, Z–A, Category), format filter chips (PDF, EPUB, Web, Video, Kindle), active filter pills, reset controls, copy-link micro-interactions, toast notifications, and two-way URL query synchronization (`?q=...&lang=...&cat=...&format=...&sort=...`).
5. **Reading List Portability:** Support full JSON backup export & import, alongside formatted Markdown checklist generation for easy export to Notion, GitHub, and notes.

---

## 2. Architecture & Data Flow

```
[Markdown Repo Files]
        │
        ▼ (scripts/parse-repo.js)
┌────────────────────────────────────────────────────────────────────────┐
│  public/data/ & src/data/                                              │
│  ├── books.json        (~4,734 items)                                  │
│  ├── courses.json      (~4,487 items)                                  │
│  ├── casts.json        (~513 items)                                    │
│  ├── more.json         (~851 items)                                    │
│  ├── search-index.json (~10,585 stripped search records)               │
│  ├── catalog.json      (complete fallback catalog)                     │
│  └── meta.json         (category & language metadata)                  │
└────────────────────────────────────────────────────────────────────────┘
        │
        ├── Initial SSR (top 24-30 items) -> Fast HTML / Perfect SEO
        ▼
┌────────────────────────────────────────────────────────────────────────┐
│  React Island: <ResourceCatalog client:load />                         │
│  ├── On-demand fetch of type-specific JSON (/data/{type}.json)         │
│  ├── URL Query Param Two-Way Sync (?q=&lang=&cat=&format=&sort=)       │
│  ├── Fast Client Filtering, Sorting, and Batched Pagination            │
│  └── Interactive Cards with Bookmark, Copy Link & Toast Feedback       │
└────────────────────────────────────────────────────────────────────────┘
        │
        ▼ (Window CustomEvent: 'reading-list-updated')
┌───────────────────────────────────────┬────────────────────────────────┐
│ Navbar Badge (live count counter)     │ SearchModal (syncs bookmarks)  │
└───────────────────────────────────────┴────────────────────────────────┘
        │
        ▼ (Local storage: 'devfreebooks-bookmarks')
┌────────────────────────────────────────────────────────────────────────┐
│  /reading-list Page                                                    │
│  ├── 100% Offline / Zero Network Fetch rendering                       │
│  ├── Category Filter Pills & Remove Controls                           │
│  └── Export (JSON / Markdown) & Import (JSON)                          │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Detailed Component & Module Specifications

### 3.1 Data Pipeline: `scripts/parse-repo.js`
- Generate separate type files in `public/data/` and `src/data/`:
  - `books.json`: Filtered array of `{ type: 'books' }`.
  - `courses.json`: Filtered array of `{ type: 'courses' }`.
  - `casts.json`: Filtered array of `{ type: 'casts' }`.
  - `more.json`: Filtered array of `{ type: 'more' }`.
- Generate `search-index.json`: Minified objects containing only:
  `{ id, title, url, type, category, subcategory, authors, formats, langName }`.
- Retain full `catalog.json` and `meta.json` for backward compatibility.

### 3.2 Bookmarking & State Management: `src/utils/bookmarks.ts`
A centralized utility module managing bookmarks across vanilla scripts and React components:
- **Storage Key:** `'devfreebooks-bookmarks'` (with automatic migration from legacy `'reading-list'` string ID arrays).
- **Bookmark Schema:**
  ```typescript
  interface BookmarkItem {
    id: string;
    title: string;
    url: string;
    type: 'books' | 'courses' | 'casts' | 'more';
    category: string;
    subcategory?: string;
    authors: string;
    formats: string[];
    langName?: string;
    savedAt: number;
  }
  ```
- **Methods:**
  - `getBookmarks(): BookmarkItem[]`
  - `isBookmarked(id: string): boolean`
  - `toggleBookmark(item: Omit<BookmarkItem, 'savedAt'>): boolean`
  - `removeBookmark(id: string): void`
  - `clearBookmarks(): void`
  - `exportBookmarksJSON(): string`
  - `exportBookmarksMarkdown(): string`
  - `importBookmarksJSON(jsonString: string): { success: boolean; count: number; error?: string }`
  - `dispatchBookmarkUpdate(): void` (fires `window.dispatchEvent(new CustomEvent('reading-list-updated', { detail: { count, bookmarks } }))`)

### 3.3 Toast Notification System: `src/components/Toast.tsx` / `src/utils/toast.ts`
- Dispatches a lightweight DOM toast for user actions:
  - *"Saved to reading list"*
  - *"Removed from reading list"*
  - *"Link copied to clipboard"*
  - *"Exported reading list"*
  - *"Imported X resources"*
- Positioned in bottom-right/bottom-center, auto-dismisses after 2.5 seconds with fade/slide animation.

### 3.4 Reusable Interactive Catalog Island: `src/components/ResourceCatalog.tsx`
Replaces repetitive DOM scripts across listing pages.
- **Props:**
  - `type`: `'books' | 'courses' | 'casts' | 'more' | 'all'`
  - `initialItems`: Array of the first 24–30 items pre-rendered by Astro.
  - `categories`: List of unique category names for this type.
  - `languages`: List of unique languages for this type.
  - `initialTitle`: Page heading title.
  - `initialSubtitle`: Page subtitle.
- **Features:**
  1. **URL State Synchronization:** Automatically parses `window.location.search` on mount and pushes state via `history.replaceState` when filters change (`q`, `lang`, `cat`, `format`, `sort`).
  2. **Fast Filtering & Sorting:**
     - Text filter over title, authors, subcategory.
     - Language selector.
     - Category selector.
     - Format filter chips: `All`, `PDF`, `EPUB`, `Web`, `Video`, `Kindle`, `HTML`.
     - Sorting: `Title (A–Z)`, `Title (Z–A)`, `Category`.
  3. **Batched Pagination:**
     - Displays items in increments of 24–36.
     - "Load More" button displays remaining items count (e.g., *"Load More (420 remaining)"*).
  4. **Active Filter Bar:**
     - Displays active filter pills with dismiss buttons (`×`).
     - "Reset All" button when any filter or search query is applied.
  5. **Card Controls:**
     - Bookmark star button with active fill indicator.
     - Copy link button with toast feedback.
     - Format pills, category badges, and external link arrow.

### 3.5 Reading List Page: `src/pages/reading-list.astro` & `src/components/ReadingListView.tsx`
- Hydrates instantly from `localStorage` without any network request.
- Features:
  - Category filter pills (e.g. `All (12)`, `JavaScript (4)`, `Python (3)`).
  - Search filter within saved items.
  - Card view with direct remove button and copy-link button.
  - **Toolbar actions:**
    - **Export JSON:** Triggers download of `devfreebooks-reading-list.json`.
    - **Copy / Export Markdown:** Copies formatted Markdown checklist to clipboard or downloads `.md` file.
    - **Import Backup:** File input accepting JSON, validating schema, and merging with existing items.
    - **Clear All:** Confirmation prompt before clearing.
  - Empty state with direct link back to `/books` and search shortcut tip.

### 3.6 Search Modal: `src/components/SearchModal.tsx`
- Switched to fetching `/data/search-index.json` (smaller payload, faster initialization).
- Added Type Filter Tabs at top of modal: `All`, `📚 Books`, `🎓 Courses`, `🎧 Podcasts`, `📋 Cheat Sheets`.
- Integrated `bookmarks.ts` for unified bookmark toggling.
- Synced with `reading-list-updated` custom events.

### 3.7 Navigation: `src/components/Navbar.astro`
- Added live badge counter to the "My List" navigation link.
- Initializes on page load from `getBookmarks().length` and listens for `reading-list-updated` to reflect real-time count without page reloads.

### 3.8 Page Refactoring
- Refactor `src/pages/books.astro`, `courses.astro`, `casts.astro`, `more.astro`, and `category/[...slug].astro`:
  - Fetch initial 24–30 items from catalog for static SSG markup.
  - Mount `<ResourceCatalog client:load ... />`.
  - Remove all redundant vanilla JS `applyFilters()` and `document.querySelectorAll` blocks.

---

## 4. Testing & Verification Plan

1. **Build & Data Generation Verification:**
   - Execute `node scripts/parse-repo.js`.
   - Verify `public/data/books.json`, `courses.json`, `casts.json`, `more.json`, and `search-index.json` are properly created and valid JSON.
2. **TypeScript & Astro Build Verification:**
   - Run `npm run build` to ensure all pages compile cleanly with zero TypeScript errors or broken routes.
3. **Interactive Testing:**
   - Test filtering by language, category, format chips, search input, and sorting order on `/books` and `/courses`.
   - Verify URL query parameters update dynamically and deep-linking directly via URL (e.g. `?format=PDF&sort=title-asc`) populates the filters accurately.
   - Test bookmark toggles on cards, verify toast notifications appear, verify Navbar badge updates immediately, and verify items appear on `/reading-list`.
   - Test `/reading-list` offline capability (zero network requests for catalog).
   - Test Reading List Export JSON, Export Markdown, and Import JSON.
   - Test `SearchModal` type filter tabs and bookmark syncing.
