import assert from 'node:assert';

import {
  normalizeSearchText,
  rankSearchResults,
  titleRelevanceTier,
} from '../src/utils/searchRanking.ts';

console.log('Running search relevance ranking tests...\n');

assert.strictEqual(normalizeSearchText('  Clean   CODE  '), 'clean code');

assert.strictEqual(titleRelevanceTier('Python', 'python'), 0);
assert.strictEqual(titleRelevanceTier('Python: The Hard Way', 'python'), 1);
assert.strictEqual(titleRelevanceTier('Pythonista Notes', 'python'), 3);
assert.strictEqual(titleRelevanceTier('The Python Programming Language', 'python'), 2);
assert.strictEqual(titleRelevanceTier('Learning CPython Internals', 'python'), 3);
assert.strictEqual(titleRelevanceTier('Clean Code', 'clean code'), 0);
assert.strictEqual(titleRelevanceTier('The Clean Code Handbook', 'clean code'), 2);
assert.strictEqual(titleRelevanceTier('JavaScript: The Good Parts', 'javascript'), 1);
assert.strictEqual(titleRelevanceTier('Eloquent JavaScript', 'javascript'), 2);
assert.strictEqual(titleRelevanceTier('Rust', 'c++'), 4);
assert.strictEqual(titleRelevanceTier('C++ Primer', 'c++'), 1);
assert.strictEqual(titleRelevanceTier('', 'python'), 4);
assert.strictEqual(titleRelevanceTier('Python', ''), 4);
console.log('✓ Title relevance tiers rank exact, prefix, word-boundary and substring matches');

const candidates = [
  { item: { title: 'Python-ohjelmointi' }, score: 0.01 },
  { item: { title: 'Trusted Systems' }, score: 0.02 },
  { item: { title: 'The Rust Programming Language' }, score: 0.12 },
  { item: { title: 'Rust' }, score: 0.15 },
  { item: { title: 'Rust Primer' }, score: 0.11 },
  { item: { title: 'Rusty Tools' }, score: 0.05 },
  { item: { title: 'Learning Rust' }, score: 0.03 },
];
const ranked = rankSearchResults(candidates, 'rust').map((item) => item.title);
assert.deepStrictEqual(ranked, [
  'Rust', // exact title
  'Rust Primer', // title starts with the query word
  'Learning Rust', // word-boundary match, better Fuse score
  'The Rust Programming Language', // word-boundary match
  'Trusted Systems', // substring inside "Trusted", better Fuse score
  'Rusty Tools', // substring inside another word
  'Python-ohjelmointi', // non-title match, Fuse score decides
]);
console.log('✓ rankSearchResults promotes exact/prefix title matches and keeps Fuse order within tiers');

// Preserves Fuse score order within a single tier and breaks ties by shorter title.
const sameTierRanked = rankSearchResults(
  [
    { item: { title: 'The Python Handbook' }, score: 0.3 },
    { item: { title: 'Python Guide' }, score: 0.2 },
    { item: { title: 'Python Handbook' }, score: 0.2 },
  ],
  'python'
).map((item) => item.title);
assert.deepStrictEqual(sameTierRanked, ['Python Guide', 'Python Handbook', 'The Python Handbook']);
assert.deepStrictEqual(rankSearchResults(candidates, '   '), []);
console.log('✓ Ties prefer higher Fuse score, then shorter titles, and empty queries return []');

console.log('\n✅ All search ranking tests passed!');
