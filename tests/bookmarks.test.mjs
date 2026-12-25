import assert from 'node:assert';

// Mock localStorage and window environment for Node.js
let store = {};
let dispatchedEvents = [];

globalThis.window = {
  dispatchEvent: (event) => {
    dispatchedEvents.push(event);
    return true;
  },
};

globalThis.CustomEvent = class CustomEvent {
  constructor(name, opts = {}) {
    this.type = name;
    this.detail = opts.detail;
  }
};

globalThis.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => {
    store[k] = String(v);
  },
  removeItem: (k) => {
    delete store[k];
  },
  clear: () => {
    store = {};
  },
};

const {
  getBookmarks,
  isBookmarked,
  saveBookmarks,
  toggleBookmark,
  removeBookmark,
  clearBookmarks,
  dispatchBookmarkUpdate,
  exportBookmarksJSON,
  exportBookmarksMarkdown,
  importBookmarksJSON,
  isSafeResourceUrl,
  STORAGE_KEY,
  LEGACY_STORAGE_KEY,
} = await import('../src/utils/bookmarks.ts');

function resetEnv() {
  store = {};
  dispatchedEvents = [];
}

console.log('Running bookmarks unit tests...\n');

// -------------------------------------------------------------
// Test 1: toggleBookmark adding items
// -------------------------------------------------------------
resetEnv();
const sampleBook = {
  id: 'test-1',
  title: 'Learn Astro',
  url: 'https://astro.build',
  type: 'books',
  category: 'JavaScript',
  subcategory: 'Frameworks',
  authors: 'Fred K. Schott',
  formats: ['WEB', 'PDF'],
  langName: 'English',
};

const added = toggleBookmark(sampleBook);
assert.strictEqual(added, true, 'toggleBookmark should return true when adding item');
assert.strictEqual(isBookmarked('test-1'), true, 'isBookmarked should return true for added item');

const bookmarksAfterAdd = getBookmarks();
assert.strictEqual(bookmarksAfterAdd.length, 1, 'Should contain 1 bookmark after adding');
assert.strictEqual(bookmarksAfterAdd[0].id, 'test-1');
assert.strictEqual(bookmarksAfterAdd[0].title, 'Learn Astro');
assert.strictEqual(typeof bookmarksAfterAdd[0].savedAt, 'number', 'savedAt timestamp should be set');

// Verify legacy storage key sync
const legacyItems = JSON.parse(store[LEGACY_STORAGE_KEY]);
assert.deepStrictEqual(legacyItems, ['test-1'], 'Legacy reading-list key should contain item ID');

// Verify custom event dispatch
assert.strictEqual(dispatchedEvents.length, 1, 'Should dispatch reading-list-updated event');
assert.strictEqual(dispatchedEvents[0].type, 'reading-list-updated');
assert.strictEqual(dispatchedEvents[0].detail.count, 1);
assert.strictEqual(dispatchedEvents[0].detail.bookmarks.length, 1);
console.log('✓ toggleBookmark adds item and syncs storage + event dispatch');

// -------------------------------------------------------------
// Test 2: toggleBookmark removing items
// -------------------------------------------------------------
const removed = toggleBookmark(sampleBook);
assert.strictEqual(removed, false, 'toggleBookmark should return false when removing existing item');
assert.strictEqual(isBookmarked('test-1'), false, 'isBookmarked should return false after removal');
assert.strictEqual(getBookmarks().length, 0, 'Bookmarks array should be empty after removal');
assert.deepStrictEqual(JSON.parse(store[LEGACY_STORAGE_KEY]), [], 'Legacy storage should be empty array');
assert.strictEqual(dispatchedEvents.length, 2, 'Should dispatch event on removal');
assert.strictEqual(dispatchedEvents[1].detail.count, 0);
console.log('✓ toggleBookmark removes item and updates storage');

// -------------------------------------------------------------
// Test 3: isBookmarked accuracy and backward compatibility
// -------------------------------------------------------------
resetEnv();
assert.strictEqual(isBookmarked('non-existent'), false, 'isBookmarked should return false for missing id');
assert.strictEqual(isBookmarked(''), false, 'isBookmarked should return false for empty string');

// Backward compatibility: only legacy 'reading-list' present in localStorage
store[LEGACY_STORAGE_KEY] = JSON.stringify(['legacy-id-123']);
assert.strictEqual(isBookmarked('legacy-id-123'), true, 'isBookmarked should find IDs from legacy reading-list');
const migrated = getBookmarks();
assert.strictEqual(migrated.length, 1, 'getBookmarks should read legacy reading-list');
assert.strictEqual(migrated[0].id, 'legacy-id-123');
console.log('✓ isBookmarked accurately reports true/false and supports legacy storage');

// -------------------------------------------------------------
// Test 4: exportBookmarksMarkdown format, title, category, format
// -------------------------------------------------------------
resetEnv();
assert.ok(exportBookmarksMarkdown().includes('No bookmarks saved yet'), 'Empty export should show placeholder');

toggleBookmark(sampleBook);
const sampleCourse = {
  id: 'course-1',
  title: 'Fullstack Rust',
  url: 'https://rust-lang.org/course',
  type: 'courses',
  category: 'Rust',
  authors: 'Jane Doe',
  formats: ['VIDEO'],
};
toggleBookmark(sampleCourse);

const md = exportBookmarksMarkdown();
assert.ok(md.includes('# My DevFreeBooks Reading List'), 'Markdown should have main title');
assert.ok(md.includes('Learn Astro'), 'Markdown should contain book title');
assert.ok(md.includes('https://astro.build'), 'Markdown should contain url');
assert.ok(md.includes('(JavaScript)'), 'Markdown should contain category');
assert.ok(md.includes('`[WEB, PDF]`'), 'Markdown should contain formats');
assert.ok(md.includes('*Fred K. Schott*'), 'Markdown should contain authors');
assert.ok(md.includes('## BOOKS (1)'), 'Markdown should contain BOOKS group header');
assert.ok(md.includes('## COURSES (1)'), 'Markdown should contain COURSES group header');
assert.ok(md.includes('Fullstack Rust'), 'Markdown should contain course title');
console.log('✓ exportBookmarksMarkdown contains expected title, category, format, and groups');

// -------------------------------------------------------------
// Test 5: exportBookmarksJSON serialization
// -------------------------------------------------------------
const jsonExport = exportBookmarksJSON();
const parsedJSON = JSON.parse(jsonExport);
assert.strictEqual(Array.isArray(parsedJSON), true, 'Exported JSON should parse as array');
assert.strictEqual(parsedJSON.length, 2, 'Exported JSON should contain all items');
assert.strictEqual(parsedJSON[0].id, 'course-1');
assert.strictEqual(parsedJSON[1].id, 'test-1');
console.log('✓ exportBookmarksJSON serializes all bookmarks');

// -------------------------------------------------------------
// Test 6: importBookmarksJSON parsing, deduplicating, rejecting invalid
// -------------------------------------------------------------
resetEnv();

// Invalid JSON string
const invalidJSONRes = importBookmarksJSON('{ broken json');
assert.strictEqual(invalidJSONRes.success, false, 'Should fail on invalid JSON');
assert.strictEqual(invalidJSONRes.count, 0);
assert.ok(invalidJSONRes.error, 'Should return error message');

// Non-array JSON
const nonArrayRes = importBookmarksJSON(JSON.stringify({ not: 'an array' }));
assert.strictEqual(nonArrayRes.success, false, 'Should fail on non-array JSON');
assert.strictEqual(nonArrayRes.count, 0);
assert.ok(nonArrayRes.error, 'Should return error for non-array JSON');

// Valid array import
const validBatch = [
  {
    id: 'import-1',
    title: 'Clean Code',
    url: 'https://cleancode.example',
    type: 'books',
    category: 'Architecture',
    authors: 'Robert C. Martin',
    formats: ['PDF'],
  },
  {
    id: 'import-2',
    title: 'The Go Programming Language',
    url: 'https://gopl.io',
    type: 'books',
    category: 'Go',
    authors: 'Alan Donovan, Brian Kernighan',
    formats: ['PDF', 'EPUB'],
  },
];

const importRes1 = importBookmarksJSON(JSON.stringify(validBatch));
assert.strictEqual(importRes1.success, true, 'Should succeed on valid array');
assert.strictEqual(importRes1.count, 2, 'Should import 2 items');
assert.strictEqual(getBookmarks().length, 2, 'Store should have 2 items');

// Deduplication: import batch with existing ID and internal duplicates
const duplicateBatch = [
  {
    id: 'import-1', // already in store
    title: 'Clean Code (duplicate)',
    url: 'https://cleancode.example',
    type: 'books',
    category: 'Architecture',
    authors: 'Robert C. Martin',
    formats: ['PDF'],
  },
  {
    id: 'import-3', // new
    title: 'Designing Data-Intensive Applications',
    url: 'https://dataintensive.example',
    type: 'books',
    category: 'Databases',
    authors: 'Martin Kleppmann',
    formats: ['PDF'],
  },
  {
    id: 'import-3', // duplicate within same batch
    title: 'Designing Data-Intensive Applications (copy)',
    url: 'https://dataintensive.example',
    type: 'books',
    category: 'Databases',
    authors: 'Martin Kleppmann',
    formats: ['PDF'],
  },
];

const importRes2 = importBookmarksJSON(JSON.stringify(duplicateBatch));
assert.strictEqual(importRes2.success, true);
assert.strictEqual(importRes2.count, 1, 'Should only count the 1 newly added unique item');
assert.strictEqual(getBookmarks().length, 3, 'Store should now have 3 items in total');
assert.strictEqual(isBookmarked('import-3'), true);
console.log('✓ importBookmarksJSON parses valid arrays, deduplicates IDs, and rejects invalid input');

// -------------------------------------------------------------
// Test 7: removeBookmark and clearBookmarks
// -------------------------------------------------------------
removeBookmark('import-1');
assert.strictEqual(isBookmarked('import-1'), false, 'Item should be removed');
assert.strictEqual(getBookmarks().length, 2, 'Store should have 2 items left');

clearBookmarks();
assert.strictEqual(getBookmarks().length, 0, 'Store should be empty after clearBookmarks');
assert.strictEqual(isBookmarked('import-2'), false);
assert.strictEqual(isBookmarked('import-3'), false);
console.log('✓ removeBookmark and clearBookmarks work properly');

// -------------------------------------------------------------
// Test 8: SSR Guard when window or localStorage is undefined
// -------------------------------------------------------------
const originalWindow = globalThis.window;
const originalLocalStorage = globalThis.localStorage;

globalThis.window = undefined;
globalThis.localStorage = undefined;

assert.deepStrictEqual(getBookmarks(), [], 'getBookmarks should return empty array in SSR environment');
assert.strictEqual(isBookmarked('test-1'), false, 'isBookmarked should return false in SSR environment');
assert.doesNotThrow(() => {
  saveBookmarks([{ id: 'test-ssr', title: 'SSR Book', url: '', type: 'books', category: 'General', authors: '', formats: ['WEB'], savedAt: Date.now() }]);
}, 'saveBookmarks should not throw in SSR environment');

globalThis.window = originalWindow;
globalThis.localStorage = originalLocalStorage;
console.log('✓ SSR guards handle undefined window and localStorage safely');

// -------------------------------------------------------------
// Test 9: Import validation, URL safety and categorySlug preservation
// -------------------------------------------------------------
resetEnv();
assert.strictEqual(isSafeResourceUrl('https://example.com/book'), true);
assert.strictEqual(isSafeResourceUrl('http://example.com/book'), true);
assert.strictEqual(isSafeResourceUrl('javascript:alert(1)'), false);
assert.strictEqual(isSafeResourceUrl('data:text/html,<script>alert(1)</script>'), false);
assert.strictEqual(isSafeResourceUrl(''), false);

const dangerousImport = importBookmarksJSON(
  JSON.stringify([
    { id: 'xss', title: 'Bad', url: 'javascript:alert(1)', type: 'books', category: 'X', formats: ['WEB'] },
    { id: 'ok', title: 'Good', url: 'https://good.example/book', type: 'books', category: 'Rust', categorySlug: 'rust', formats: ['PDF'] },
  ])
);
assert.strictEqual(dangerousImport.success, true);
assert.strictEqual(dangerousImport.count, 1, 'Only the safe bookmark should be imported');
assert.strictEqual(getBookmarks().length, 1);
assert.strictEqual(getBookmarks()[0].url, 'https://good.example/book');
assert.strictEqual(getBookmarks()[0].categorySlug, 'rust');
assert.strictEqual(isSafeResourceUrl(getBookmarks()[0].url), true);
console.log('✓ Import rejects unsafe URLs and preserves categorySlug');

// -------------------------------------------------------------
// Test 10: Markdown export escapes parentheses in URLs
// -------------------------------------------------------------
resetEnv();
toggleBookmark({
  ...sampleBook,
  id: 'wiki-1',
  title: 'Wiki [Book]',
  url: 'https://en.wikipedia.org/wiki/Clipper(s)',
});
const wikiMd = exportBookmarksMarkdown();
assert.ok(wikiMd.includes('https://en.wikipedia.org/wiki/Clipper%28s%29'), 'Parentheses in URLs should be escaped for Markdown');
assert.ok(wikiMd.includes('Wiki \\[Book\\]'), 'Brackets in titles should be escaped for Markdown');
console.log('✓ Markdown export escapes brackets and parentheses');

console.log('\n✅ All bookmarks unit tests passed!');
