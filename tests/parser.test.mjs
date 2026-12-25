import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  cleanText,
  cleanAuthorText,
  decodeEntities,
  detectLanguageCode,
  extractFormats,
  extractMarkdownLink,
  normalizeUrl,
  parseMarkdownContent,
  slugifyCategory,
  stableHash,
} from '../scripts/parse-repo.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

console.log('Running repository parser unit tests...\n');

// -------------------------------------------------------------
// Entity decoding & text cleaning
// -------------------------------------------------------------
assert.strictEqual(decodeEntities('A &amp; B &lt;tag&gt; &#169; &#x1F600; &rlm;'), 'A & B <tag> © 😀 ');
assert.strictEqual(cleanText('AVR&rlm; ببساطة: من تشغيل دايود'), 'AVR ببساطة: من تشغيل دايود');
assert.strictEqual(cleanText('C#&lrm;'), 'C#');
assert.strictEqual(cleanText('Aprenda Go :brazil:'), 'Aprenda Go 🇧🇷');
assert.strictEqual(cleanText('C Tutorial \\| Hindi'), 'C Tutorial | Hindi');
assert.strictEqual(cleanText('Learn Modern ColdFusion \\<CFML>'), 'Learn Modern ColdFusion <CFML>');
assert.strictEqual(cleanText('Culture \\& Empire'), 'Culture & Empire');
assert.strictEqual(cleanText('See [LaTeX](https://example.com/a(b)) docs'), 'See LaTeX docs');
assert.strictEqual(cleanText('  spaced   out  '), 'spaced out');
console.log('✓ Entity decoding, markdown escapes, links and bidi marks are cleaned');

// -------------------------------------------------------------
// Markdown link extraction with balanced brackets/parentheses
// -------------------------------------------------------------
{
  const line =
    '* [Clipper Tutorial: a Guide to Open Source Clipper(s)](https://en.wikibooks.org/wiki/Clipper_Tutorial%3A_a_Guide_to_Open_Source_Clipper(s)) - Wikibooks';
  const parsed = extractMarkdownLink(line);
  assert.ok(parsed);
  assert.strictEqual(parsed.title, 'Clipper Tutorial: a Guide to Open Source Clipper(s)');
  assert.strictEqual(
    parsed.url,
    'https://en.wikibooks.org/wiki/Clipper_Tutorial%3A_a_Guide_to_Open_Source_Clipper(s)'
  );
  assert.strictEqual(parsed.rest.trim(), '- Wikibooks');
}
{
  const parsed = extractMarkdownLink(
    '* [Exploring CQRS](https://docs.microsoft.com/en-us/previous-versions/msp-n-p/jj554200(v=pandp.10)) - Dominic Betts'
  );
  assert.ok(parsed);
  assert.strictEqual(
    parsed.url,
    'https://docs.microsoft.com/en-us/previous-versions/msp-n-p/jj554200(v=pandp.10)'
  );
  assert.strictEqual(extractMarkdownLink('Not a list item [x](https://a.com)'), null);
}
console.log('✓ Markdown link parser keeps balanced parentheses in URLs and titles');

// -------------------------------------------------------------
// URL normalization and validation
// -------------------------------------------------------------
assert.strictEqual(
  normalizeUrl('youtube.com/playlist?list=PLOoZRfEtk6kWSM_l9xMjDh-_MJXl03-pf'),
  'https://youtube.com/playlist?list=PLOoZRfEtk6kWSM_l9xMjDh-_MJXl03-pf'
);
assert.strictEqual(normalizeUrl('https://example.com/book'), 'https://example.com/book');
assert.strictEqual(normalizeUrl('http://example.com/book'), 'http://example.com/book');
assert.strictEqual(normalizeUrl('#anchor'), '');
assert.strictEqual(normalizeUrl('ftp://example.com/book'), '');
assert.strictEqual(normalizeUrl('mailto:a@example.com'), '');
assert.strictEqual(normalizeUrl('free-programming-books.md'), '');
assert.strictEqual(normalizeUrl(''), '');
console.log('✓ URLs are validated and scheme-less domains normalized');

// -------------------------------------------------------------
// Format extraction
// -------------------------------------------------------------
assert.deepStrictEqual(
  extractFormats(' - Tasmeem Reza, Mamnoon Siam (PDF, [LaTeX](https://github.com/Bruteforceman/dynamic-programming-book))'),
  ['PDF']
);
assert.deepStrictEqual(
  extractFormats(' - Rakibul Hassan (HTML, [Jupyter Notebook](https://github.com/raqueeb/ml-python)) (gitbook)'),
  ['HTML', 'IPYNB']
);
assert.deepStrictEqual(extractFormats(' - Peter Kropff [Online, PDF]'), ['PDF']);
assert.deepStrictEqual(extractFormats(' - Author (ODT, PDF&rlm;)'), ['PDF', 'ODT']);
assert.deepStrictEqual(extractFormats(' - Author (EPUB + exercises)'), ['EPUB']);
assert.deepStrictEqual(extractFormats(' - Author (KINDLE; email address requested)'), ['KINDLE']);
assert.deepStrictEqual(extractFormats(' - Author (video length 7:13:56)'), ['VIDEO']);
assert.deepStrictEqual(extractFormats(' - Author', 'https://example.com/book.pdf'), ['PDF']);
assert.deepStrictEqual(extractFormats(' - Author', 'https://youtube.com/watch?v=abc'), ['VIDEO']);
assert.deepStrictEqual(extractFormats(' - Author', 'https://example.com/watch', 'casts'), ['VIDEO']);
assert.deepStrictEqual(extractFormats(' - Author', 'https://example.com/book'), ['WEB']);
// Ensure URL fragments never leak into formats
for (const line of [
  ' - Author ([PDF](https://example.com/releases/download/v1/book.pdf))',
  ' - Author ([:package: examples](https://github.com/org/repo/tree/master/examples))',
]) {
  const formats = extractFormats(line);
  assert.ok(formats.every((f) => /^[A-Z]+$/.test(f) && f.length <= 8), `bad format in ${formats}`);
}
console.log('✓ Format extraction uses canonical labels and never leaks URLs');

// -------------------------------------------------------------
// Author cleanup
// -------------------------------------------------------------
assert.strictEqual(
  cleanAuthorText(' - Karl Seguin, `trl.:` Aaron Ebnöther ([HTML](https://example.com/x))'),
  'Karl Seguin, trl.: Aaron Ebnöther'
);
assert.strictEqual(cleanAuthorText(' - Working Group&rlm; (ODT, PDF&rlm;)'), 'Working Group');
assert.strictEqual(cleanAuthorText(' - Stack Learners *( :card_file_box: archived)*'), 'Stack Learners');
assert.strictEqual(cleanAuthorText(' - ( :card_file_box: archived)'), '');
assert.strictEqual(cleanAuthorText(' - Cassio Zen (screencast, code sources'), 'Cassio Zen');
assert.strictEqual(
  cleanAuthorText(' - Juan Palacio, Scrum Manager  [](https://scrumlevel.com/files/scrumlevel.epub)'),
  'Juan Palacio, Scrum Manager'
);
assert.strictEqual(cleanAuthorText(' - Author (howtocode.dev)'), 'Author');
console.log('✓ Author cleanup strips format notes, archive flags and markdown noise');

// -------------------------------------------------------------
// Markdown content parsing
// -------------------------------------------------------------
{
  const content = [
    '# Title',
    '### Index',
    '* [Skip me](#skip)',
    '## JavaScript',
    '* [Learn JS](https://example.com/js) - Jane Doe (PDF, [EPUB](https://example.com/js.epub))',
    '* [Broken scheme](youtube.com/watch?v=1) - Video Author (Video)',
    '* [Anchor only](#anchor) - Nobody',
    '#### Frameworks',
    '* [JS Framework Guide&rlm;](https://example.com/fw) - John Smith ([HTML](https://example.com/fw))',
    '## License',
    '* [Not a resource](https://example.com/license) - Someone (PDF)',
  ].join('\n');

  const items = parseMarkdownContent(content, { dirName: 'books', langCode: 'en' });
  assert.strictEqual(items.length, 3);

  const [js, video, fw] = items;
  assert.strictEqual(js.title, 'Learn JS');
  assert.strictEqual(js.url, 'https://example.com/js');
  assert.strictEqual(js.type, 'books');
  assert.strictEqual(js.lang, 'en');
  assert.strictEqual(js.langName, 'English');
  assert.strictEqual(js.category, 'JavaScript');
  assert.strictEqual(js.subcategory, undefined);
  assert.strictEqual(js.authors, 'Jane Doe');
  assert.deepStrictEqual(js.formats, ['PDF', 'EPUB']);
  assert.strictEqual(js.categorySlug, undefined, 'slug is assigned during processAll');

  assert.strictEqual(video.url, 'https://youtube.com/watch?v=1');
  assert.deepStrictEqual(video.formats, ['VIDEO']);
  assert.strictEqual(video.authors, 'Video Author');

  assert.strictEqual(fw.title, 'JS Framework Guide');
  assert.strictEqual(fw.category, 'JavaScript');
  assert.strictEqual(fw.subcategory, 'Frameworks');
  assert.deepStrictEqual(fw.formats, ['HTML']);

  assert.notStrictEqual(js.id, fw.id);
  assert.strictEqual(
    js.id,
    `books-en-${stableHash(`${js.url.toLowerCase()}|${js.title.toLowerCase()}`)}`
  );
}
console.log('✓ Markdown content parsing handles sections, filters non-resources and creates stable IDs');

// -------------------------------------------------------------
// Language detection & category slugs
// -------------------------------------------------------------
assert.strictEqual(detectLanguageCode('free-programming-books-langs.md'), 'langs');
assert.strictEqual(detectLanguageCode('free-programming-books-subjects.md'), 'subjects');
assert.strictEqual(detectLanguageCode('free-podcasts-screencasts-pt_BR.md'), 'pt_BR');
assert.strictEqual(detectLanguageCode('free-courses-kk.md'), 'kk');
assert.strictEqual(detectLanguageCode('free-courses-pa.md'), 'pa');
assert.strictEqual(detectLanguageCode('free-programming-cheatsheets.md'), 'en');
assert.strictEqual(detectLanguageCode('free-programming-playgrounds.md'), 'en');

assert.strictEqual(slugifyCategory('C++'), 'c-plusplus');
assert.strictEqual(slugifyCategory('C#'), 'c-sharp');
assert.strictEqual(slugifyCategory('C / C++'), 'c-c-plusplus');
assert.strictEqual(slugifyCategory('HTML and CSS'), 'html-and-css');
assert.strictEqual(slugifyCategory('Node.js'), 'node-js');
assert.strictEqual(slugifyCategory('Chaîne de blocs / Blockchain'), 'chaine-de-blocs-blockchain');
assert.strictEqual(slugifyCategory('Веб-разработка'), 'веб-разработка');
assert.strictEqual(slugifyCategory('日本語'), '日本語');
assert.strictEqual(slugifyCategory('   '), 'topic');
console.log('✓ Language detection and category slugs behave as expected');

// -------------------------------------------------------------
// Generated catalog invariants
// -------------------------------------------------------------
{
  const catalog = JSON.parse(fs.readFileSync(path.join(rootDir, 'src/data/catalog.json'), 'utf-8'));
  const meta = JSON.parse(fs.readFileSync(path.join(rootDir, 'src/data/meta.json'), 'utf-8'));
  const allowedFormats = new Set(['PDF', 'EPUB', 'HTML', 'KINDLE', 'IPYNB', 'VIDEO', 'ODT', 'DOCX', 'PPTX', 'MARKDOWN', 'WEB']);

  assert.ok(catalog.length > 10000, 'catalog should contain all resources');
  assert.strictEqual(meta.totalResources, catalog.length);
  assert.strictEqual(meta.categoryCount, Object.keys(meta.categorySlugs).length);
  assert.strictEqual(new Set(Object.values(meta.categorySlugs)).size, meta.categoryCount, 'category slugs must be unique');

  const ids = new Set();
  const categoriesWithItems = new Set();
  for (const item of catalog) {
    assert.ok(item.id && !ids.has(item.id), `duplicate or empty id: ${item.id}`);
    ids.add(item.id);
    assert.ok(/^https?:\/\//.test(item.url), `invalid url: ${item.url}`);
    assert.ok(item.title && !/&[a-z#0-9]+;/i.test(item.title), `unclean title: ${item.title}`);
    assert.ok(!/&[a-z#0-9]+;/i.test(item.authors), `unclean authors: ${item.authors}`);
    assert.ok(!/[\\]/.test(item.title), `escaped title: ${item.title}`);
    assert.ok(Array.isArray(item.formats) && item.formats.length > 0);
    for (const format of item.formats) {
      assert.ok(allowedFormats.has(format), `unexpected format ${format}`);
    }
    assert.strictEqual(item.categorySlug, meta.categorySlugs[item.category]);
    categoriesWithItems.add(item.category);
  }
  assert.strictEqual(categoriesWithItems.size, meta.categoryCount);
  assert.ok(!Object.values(meta.categorySlugs).some((slug) => /[\/\\?#%]/.test(slug)), 'slugs must be path-safe');

  const exportedCategories = fs.readdirSync(path.join(rootDir, 'public/data/categories'));
  assert.strictEqual(exportedCategories.length, meta.categoryCount, 'every category needs a client bundle');

  // Language landing page bundles (English editions are grouped under "English")
  assert.ok(Array.isArray(meta.languages) && meta.languages.length === meta.languageCount);
  assert.strictEqual(new Set(meta.languages.map((l) => l.slug)).size, meta.languageCount, 'language slugs must be unique');
  assert.ok(meta.languages.every((l) => /^[\p{L}\p{N}-]+$/u.test(l.slug)), 'language slugs must be path-safe');
  assert.strictEqual(meta.languages.reduce((sum, l) => sum + l.count, 0), catalog.length, 'language counts must cover every resource');
  assert.strictEqual(
    meta.languages.find((l) => l.name === 'English').count,
    catalog.filter((item) => (item.langName || '').startsWith('English')).length,
    'English editions should be grouped'
  );
  const exportedLanguages = fs.readdirSync(path.join(rootDir, 'public/data/languages'));
  assert.strictEqual(exportedLanguages.length, meta.languageCount, 'every language needs a client bundle');
  for (const language of meta.languages) {
    const packed = JSON.parse(fs.readFileSync(path.join(rootDir, `public/data/languages/${language.slug}.json`), 'utf-8'));
    assert.strictEqual(packed.r.length, language.count, `language bundle mismatch for ${language.name}`);
  }

  // Packed public files decode to the same number of items
  for (const [file, expected] of [
    ['books', meta.typeCounts.books],
    ['courses', meta.typeCounts.courses],
    ['casts', meta.typeCounts.casts],
    ['more', meta.typeCounts.more],
    ['catalog', catalog.length],
    ['search-index', catalog.length],
  ]) {
    const packed = JSON.parse(fs.readFileSync(path.join(rootDir, `public/data/${file}.json`), 'utf-8'));
    assert.strictEqual(packed.v, 1);
    assert.strictEqual(packed.r.length, expected, `${file} row count mismatch`);
  }
}
console.log('✓ Generated catalog bundles satisfy data invariants');

console.log('\n✅ All parser tests passed!');
