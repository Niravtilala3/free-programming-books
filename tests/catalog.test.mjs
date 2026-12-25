import assert from 'node:assert';

const { filterAndSortItems, groupLanguageNames } = await import('../src/utils/catalogFilters.ts');

console.log('Running catalog filter and sort unit tests...\n');

const testItems = [
  {
    id: 'item-1',
    title: 'Zero to Production in Rust',
    url: 'https://zero2prod.com',
    type: 'books',
    category: 'Rust',
    subcategory: 'Backend',
    authors: 'Luca Palmieri',
    formats: ['PDF', 'EPUB'],
    langName: 'English',
  },
  {
    id: 'item-2',
    title: 'Eloquent JavaScript',
    url: 'https://eloquentjavascript.net',
    type: 'books',
    category: 'JavaScript',
    subcategory: 'Web Development',
    authors: 'Marijn Haverbeke',
    formats: ['PDF', 'WEB', 'EPUB'],
    langName: 'English',
  },
  {
    id: 'item-3',
    title: 'Aprende Rust',
    url: 'https://rust-es.org',
    type: 'books',
    category: 'Rust',
    subcategory: 'Systems',
    authors: 'Comunidad Rust',
    formats: ['WEB'],
    langName: 'Spanish',
  },
  {
    id: 'item-4',
    title: 'Clean Architecture in Python',
    url: 'https://clean-python.example',
    type: 'books',
    category: 'Python',
    subcategory: 'Architecture',
    authors: 'Leonardo Giordani',
    formats: ['HTML'],
    langName: 'English',
  },
  {
    id: 'item-5',
    title: 'Algorithmic Thinking',
    url: 'https://algorithms.example',
    type: 'books',
    category: 'Algorithms',
    subcategory: 'Data Structures',
    authors: 'Daniel Zingaro',
    formats: ['PDF'],
    langName: 'English',
  },
];

// -------------------------------------------------------------
// Test 1: Search Filtering across fields
// -------------------------------------------------------------
// Match title
const searchByTitle = filterAndSortItems(testItems, { search: 'eloquent' });
assert.strictEqual(searchByTitle.length, 1);
assert.strictEqual(searchByTitle[0].id, 'item-2');

// Match author
const searchByAuthor = filterAndSortItems(testItems, { search: 'Palmieri' });
assert.strictEqual(searchByAuthor.length, 1);
assert.strictEqual(searchByAuthor[0].id, 'item-1');

// Match category
const searchByCategory = filterAndSortItems(testItems, { search: 'python' });
assert.strictEqual(searchByCategory.length, 1);
assert.strictEqual(searchByCategory[0].id, 'item-4');

// Match subcategory
const searchBySubcategory = filterAndSortItems(testItems, { search: 'data structures' });
assert.strictEqual(searchBySubcategory.length, 1);
assert.strictEqual(searchBySubcategory[0].id, 'item-5');

// Whitespace trimming and case insensitivity
const searchPadded = filterAndSortItems(testItems, { search: '  RUST  ' });
assert.strictEqual(searchPadded.length, 2);

// No match
const searchNoMatch = filterAndSortItems(testItems, { search: 'nonexistent-query-xyz' });
assert.strictEqual(searchNoMatch.length, 0);

console.log('✓ Search filtering matches title, author, category, subcategory (case-insensitive & trimmed)');

// -------------------------------------------------------------
// Test 2: Language Filtering
// -------------------------------------------------------------
const langSpanish = filterAndSortItems(testItems, { selectedLang: 'Spanish' });
assert.strictEqual(langSpanish.length, 1);
assert.strictEqual(langSpanish[0].id, 'item-3');

const langEnglish = filterAndSortItems(testItems, { selectedLang: 'English' });
assert.strictEqual(langEnglish.length, 4);

// Empty language filter does not restrict results
const langAll = filterAndSortItems(testItems, { selectedLang: '' });
assert.strictEqual(langAll.length, 5);

console.log('✓ Language filtering correctly isolates languages');

// -------------------------------------------------------------
// Test 3: Category Filtering
// -------------------------------------------------------------
const catRust = filterAndSortItems(testItems, { selectedCategory: 'Rust' });
assert.strictEqual(catRust.length, 2);
assert.ok(catRust.every((item) => item.category === 'Rust'));

const catJS = filterAndSortItems(testItems, { selectedCategory: 'JavaScript' });
assert.strictEqual(catJS.length, 1);
assert.strictEqual(catJS[0].id, 'item-2');

const catNone = filterAndSortItems(testItems, { selectedCategory: '' });
assert.strictEqual(catNone.length, 5);

console.log('✓ Category filtering correctly isolates categories');

// -------------------------------------------------------------
// Test 4: Format Filtering
// -------------------------------------------------------------
const formatPDF = filterAndSortItems(testItems, { selectedFormat: 'PDF' });
assert.strictEqual(formatPDF.length, 3);
assert.deepStrictEqual(formatPDF.map((i) => i.id).sort(), ['item-1', 'item-2', 'item-5']);

const formatHTML = filterAndSortItems(testItems, { selectedFormat: 'html' }); // case-insensitive
assert.strictEqual(formatHTML.length, 1);
assert.strictEqual(formatHTML[0].id, 'item-4');

// 'All' format should not filter out anything
const formatAll = filterAndSortItems(testItems, { selectedFormat: 'All' });
assert.strictEqual(formatAll.length, 5);

console.log('✓ Format filtering handles single formats and "All" correctly');

// -------------------------------------------------------------
// Test 5: Combined Filters
// -------------------------------------------------------------
const combined = filterAndSortItems(testItems, {
  search: 'Rust',
  selectedCategory: 'Rust',
  selectedLang: 'English',
  selectedFormat: 'PDF',
});
assert.strictEqual(combined.length, 1);
assert.strictEqual(combined[0].id, 'item-1');

console.log('✓ Combined filters intersect criteria correctly');

// -------------------------------------------------------------
// Test 6: Sorting Options
// -------------------------------------------------------------
// Title Ascending (A-Z)
const sortedAsc = filterAndSortItems(testItems, { sortBy: 'title-asc' });
const titlesAsc = sortedAsc.map((i) => i.title);
assert.deepStrictEqual(titlesAsc, [
  'Algorithmic Thinking',
  'Aprende Rust',
  'Clean Architecture in Python',
  'Eloquent JavaScript',
  'Zero to Production in Rust',
]);

// Title Descending (Z-A)
const sortedDesc = filterAndSortItems(testItems, { sortBy: 'title-desc' });
const titlesDesc = sortedDesc.map((i) => i.title);
assert.deepStrictEqual(titlesDesc, [
  'Zero to Production in Rust',
  'Eloquent JavaScript',
  'Clean Architecture in Python',
  'Aprende Rust',
  'Algorithmic Thinking',
]);

// Category Sorting (primary: category, secondary: title)
const sortedCat = filterAndSortItems(testItems, { sortBy: 'category' });
assert.strictEqual(sortedCat[0].category, 'Algorithms');
assert.strictEqual(sortedCat[1].category, 'JavaScript');
assert.strictEqual(sortedCat[2].category, 'Python');
// Rust items tie-break by title: "Aprende Rust" then "Zero to Production in Rust"
assert.strictEqual(sortedCat[3].title, 'Aprende Rust');
assert.strictEqual(sortedCat[4].title, 'Zero to Production in Rust');

console.log('✓ Sorting by title-asc, title-desc, and category works accurately with Intl.Collator');

// -------------------------------------------------------------
// Test 7: Edge Cases (null/empty inputs, missing fields)
// -------------------------------------------------------------
assert.deepStrictEqual(filterAndSortItems([]), []);
assert.deepStrictEqual(filterAndSortItems(null), []);
assert.deepStrictEqual(filterAndSortItems(undefined), []);

// Items with missing properties
const messyItems = [
  { id: 'm-1' },
  { id: 'm-2', title: 'Beta Book', category: 'B' },
  { id: 'm-3', title: 'Alpha Book', category: 'A' },
];
const handledMessy = filterAndSortItems(messyItems, { sortBy: 'title-asc' });
assert.strictEqual(handledMessy.length, 3);
assert.strictEqual(handledMessy[1].title, 'Alpha Book');
assert.strictEqual(handledMessy[2].title, 'Beta Book');

console.log('✓ Edge cases handle empty, null, and partial item objects gracefully');

// -------------------------------------------------------------
// Test 8: Sorting ignores leading punctuation
// -------------------------------------------------------------
const punctuationItems = [
  { id: 'p-1', title: '.NET Book Zero', url: 'https://a.example', type: 'books', category: 'C#', authors: '', formats: ['WEB'] },
  { id: 'p-2', title: '¡Aprende Python!', url: 'https://b.example', type: 'books', category: 'Python', authors: '', formats: ['WEB'] },
  { id: 'p-3', title: 'Zebra Guide', url: 'https://c.example', type: 'books', category: 'General', authors: '', formats: ['WEB'] },
  { id: 'p-4', title: 'Alpha Guide', url: 'https://d.example', type: 'books', category: 'General', authors: '', formats: ['WEB'] },
];
const punctuationSorted = filterAndSortItems(punctuationItems, { sortBy: 'title-asc' });
assert.deepStrictEqual(
  punctuationSorted.map((item) => item.title),
  ['Alpha Guide', '¡Aprende Python!', '.NET Book Zero', 'Zebra Guide']
);
console.log('✓ Sorting ignores leading punctuation so titles alphabetize naturally');

// -------------------------------------------------------------
// Test 9: Grouped language names & language search
// -------------------------------------------------------------
assert.deepStrictEqual(
  groupLanguageNames(['English', 'English (By Language)', 'Spanish', 'English (By Subject)', undefined, 'Spanish']),
  ['English', 'Spanish']
);
const englishVariants = [
  { id: 'e-1', title: 'Book A', url: 'https://a.example', type: 'books', category: 'X', authors: '', formats: ['WEB'], langName: 'English' },
  { id: 'e-2', title: 'Book B', url: 'https://b.example', type: 'books', category: 'X', authors: '', formats: ['WEB'], langName: 'English (By Language)' },
  { id: 'e-3', title: 'Book C', url: 'https://c.example', type: 'books', category: 'X', authors: '', formats: ['WEB'], langName: 'English (By Subject)' },
  { id: 'e-4', title: 'Libro D', url: 'https://d.example', type: 'books', category: 'X', authors: '', formats: ['WEB'], langName: 'Spanish' },
];
assert.strictEqual(filterAndSortItems(englishVariants, { selectedLang: 'English' }).length, 3);
assert.strictEqual(filterAndSortItems(englishVariants, { selectedLang: 'Spanish' }).length, 1);
assert.strictEqual(filterAndSortItems(englishVariants, { search: 'spanish' }).length, 1);
console.log('✓ English editions group together in language filters and language names are searchable');

console.log('\n✅ All catalog filter and sort tests passed!');
