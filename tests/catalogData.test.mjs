import assert from 'node:assert';

import {
  packCatalog,
  unpackCatalog,
  decodeCatalog,
  fetchCatalog,
  clearCatalogCache,
} from '../src/utils/catalogData.ts';

console.log('Running catalog data wire-format tests...\n');

const sample = [
  {
    id: 'books-en-abc',
    title: 'Learn JS',
    url: 'https://example.com/js',
    type: 'books',
    category: 'JavaScript',
    subcategory: 'Frameworks',
    authors: 'Jane Doe',
    formats: ['PDF', 'EPUB'],
    langName: 'English',
    categorySlug: 'javascript',
  },
  {
    id: 'courses-es-def',
    title: 'Curso de Python',
    url: 'https://example.com/py',
    type: 'courses',
    category: 'Python',
    authors: 'Comunidad',
    formats: ['VIDEO'],
    langName: 'Spanish',
    categorySlug: 'python',
  },
];

// Round-trip packing
const packed = packCatalog(sample);
assert.strictEqual(packed.v, 1);
assert.deepStrictEqual(packed.s, { JavaScript: 'javascript', Python: 'python' });
assert.strictEqual(packed.r.length, 2);
const roundTrip = unpackCatalog(packed);
assert.strictEqual(roundTrip.length, 2);
assert.deepStrictEqual(roundTrip[0], {
  id: 'books-en-abc',
  title: 'Learn JS',
  url: 'https://example.com/js',
  type: 'books',
  category: 'JavaScript',
  subcategory: 'Frameworks',
  authors: 'Jane Doe',
  formats: ['PDF', 'EPUB'],
  langName: 'English',
  categorySlug: 'javascript',
});
assert.strictEqual(roundTrip[1].subcategory, undefined);
assert.deepStrictEqual(roundTrip[1].formats, ['VIDEO']);
assert.strictEqual(roundTrip[1].categorySlug, 'python');
console.log('✓ Pack/unpack round-trips all catalog fields');

// Legacy array-of-objects payloads are still decoded
const legacy = decodeCatalog(sample);
assert.strictEqual(legacy.length, 2);
assert.strictEqual(legacy[0].categorySlug, 'javascript');
assert.throws(() => unpackCatalog({ v: 2, r: [] }), /Unsupported catalog bundle/);
assert.throws(() => decodeCatalog({ nope: true }), /Unsupported catalog bundle/);
console.log('✓ Legacy arrays work and malformed payloads throw');

// fetchCatalog caches in-flight/successful requests and evicts failures
let fetchCalls = 0;
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  fetchCalls++;
  assert.strictEqual(url, '/data/test.json');
  return {
    ok: true,
    status: 200,
    json: async () => packed,
  };
};
clearCatalogCache();
const [a, b] = await Promise.all([fetchCatalog('/data/test.json'), fetchCatalog('/data/test.json')]);
assert.strictEqual(a.length, 2);
assert.strictEqual(b[0].title, 'Learn JS');
assert.strictEqual(fetchCalls, 1, 'concurrent calls should share one request');
await fetchCatalog('/data/test.json');
assert.strictEqual(fetchCalls, 1, 'successful responses should stay cached');

clearCatalogCache('/data/test.json');
globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
await assert.rejects(() => fetchCatalog('/data/test.json'), /HTTP 503/);
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => packed });
const retried = await fetchCatalog('/data/test.json');
assert.strictEqual(retried.length, 2, 'failed requests should not stay cached');
globalThis.fetch = originalFetch;
clearCatalogCache();
console.log('✓ fetchCatalog dedupes, caches and evicts failed requests');

console.log('\n✅ All catalog data tests passed!');
