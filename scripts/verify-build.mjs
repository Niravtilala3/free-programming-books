#!/usr/bin/env node
/**
 * scripts/verify-build.mjs
 *
 * End-to-end verification for DevFreeBooks:
 *  - validates generated catalog data & packed client bundles
 *  - runs the unit test suite
 *  - builds (optionally with --build) and inspects dist/
 *  - checks every static category route, SEO tags, sitemap, robots and PWA assets
 *  - audits generated data for leftovers from the upstream markdown lists
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const colors = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
};
const c = {
  green: (t) => `${colors.green}${t}${colors.reset}`,
  red: (t) => `${colors.red}${t}${colors.reset}`,
  yellow: (t) => `${colors.yellow}${t}${colors.reset}`,
  cyan: (t) => `${colors.cyan}${t}${colors.reset}`,
  bold: (t) => `${colors.bold}${t}${colors.reset}`,
  dim: (t) => `${colors.dim}${t}${colors.reset}`,
};

const MAX_HTML_SIZE_BYTES = 500 * 1024;
const ALLOWED_FORMATS = new Set([
  'PDF',
  'EPUB',
  'HTML',
  'KINDLE',
  'IPYNB',
  'VIDEO',
  'ODT',
  'DOCX',
  'PPTX',
  'MARKDOWN',
  'WEB',
]);

let totalChecks = 0;
let passedChecks = 0;
let failedChecks = 0;
const failures = [];

function checkPass(msg, details = '') {
  totalChecks++;
  passedChecks++;
  console.log(`  ${c.green('✓')} ${msg}${details ? c.dim(` (${details})`) : ''}`);
}
function checkFail(msg, errorMsg = '') {
  totalChecks++;
  failedChecks++;
  console.log(`  ${c.red('✖')} ${msg}${errorMsg ? c.red(`: ${errorMsg}`) : ''}`);
  failures.push(`${msg}${errorMsg ? `: ${errorMsg}` : ''}`);
}
function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
}
function unpackCount(packed) {
  if (!packed || packed.v !== 1 || !packed.s || !Array.isArray(packed.r)) return null;
  return packed.r.length;
}
function directorySize(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    total += entry.isDirectory() ? directorySize(full) : fs.statSync(full).size;
  }
  return total;
}
function findHtmlFiles(dir) {
  let results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results = results.concat(findHtmlFiles(full));
    else if (entry.isFile() && entry.name === 'index.html') results.push(full);
  }
  return results;
}
function checkSEO(fullPath, relName) {
  if (!fs.existsSync(fullPath)) return { ok: false, error: `${relName} does not exist` };
  const html = fs.readFileSync(fullPath, 'utf-8');
  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  if (!titleMatch || !titleMatch[1].trim()) return { ok: false, error: `${relName}: Missing or empty <title>` };
  const metaDescMatch =
    html.match(/<meta\b[^>]*\bname=["']description["'][^>]*\bcontent=["']([^"']+)["']/i) ||
    html.match(/<meta\b[^>]*\bcontent=["']([^"']+)["'][^>]*\bname=["']description["']/i);
  if (!metaDescMatch || !metaDescMatch[1].trim()) return { ok: false, error: `${relName}: Missing or empty description` };
  const canonicalMatch = html.match(/<link\b[^>]*\brel=["']canonical["'][^>]*\bhref=["'](https?:\/\/[^"']+)["']/i);
  if (!canonicalMatch) return { ok: false, error: `${relName}: Missing absolute canonical URL` };
  if (!/property=["']og:image["']\s+content=["']https?:\/\//i.test(html)) {
    return { ok: false, error: `${relName}: Missing absolute og:image` };
  }
  if (!/application\/ld\+json/i.test(html)) return { ok: false, error: `${relName}: Missing JSON-LD structured data` };
  return { ok: true, title: titleMatch[1].trim(), description: metaDescMatch[1].trim() };
}

async function run() {
  const startTime = Date.now();
  console.log(c.bold('\n============================================================'));
  console.log(c.bold('🔍  DevFreeBooks End-to-End Build & Output Verification'));
  console.log(c.bold('============================================================\n'));

  // -------------------------------------------------------------
  // 1. Build-time data
  // -------------------------------------------------------------
  console.log(c.cyan(c.bold('1. Checking src/data build bundles:')));
  const srcDataDir = path.join(ROOT_DIR, 'src/data');
  const pubDataDir = path.join(ROOT_DIR, 'public/data');
  const metaPath = path.join(srcDataDir, 'meta.json');
  if (!fs.existsSync(metaPath)) {
    checkFail('src/data/meta.json exists', 'File not found');
  }
  const meta = fs.existsSync(metaPath) ? readJson(metaPath) : {};
  const srcBundles = {};
  for (const name of ['books', 'courses', 'casts', 'more', 'catalog']) {
    const file = path.join(srcDataDir, `${name}.json`);
    if (!fs.existsSync(file)) {
      checkFail(`src/data/${name}.json exists`, 'File not found');
      continue;
    }
    try {
      const parsed = readJson(file);
      if (!Array.isArray(parsed)) throw new Error('Expected JSON array');
      srcBundles[name] = parsed;
      checkPass(`src/data/${name}.json is valid`, `${parsed.length.toLocaleString()} items, ${formatBytes(fs.statSync(file).size)}`);
    } catch (err) {
      checkFail(`src/data/${name}.json`, err.message);
    }
  }
  const catalog = srcBundles.catalog || [];
  if (meta.totalResources === catalog.length) {
    checkPass('meta.totalResources matches catalog', `${catalog.length.toLocaleString()} resources`);
  } else {
    checkFail('meta.totalResources matches catalog', `${meta.totalResources} vs ${catalog.length}`);
  }
  for (const name of ['books', 'courses', 'casts', 'more']) {
    if (srcBundles[name] && meta.typeCounts && srcBundles[name].length === meta.typeCounts[name]) {
      checkPass(`type count for ${name} matches meta`, `${meta.typeCounts[name]}`);
    } else {
      checkFail(`type count for ${name} matches meta`, `${srcBundles[name]?.length} vs ${meta.typeCounts?.[name]}`);
    }
  }

  // Data quality invariants
  {
    const allowed = ALLOWED_FORMATS;
    const ids = new Set();
    let badUrl = 0;
    let badFormat = 0;
    let artefact = 0;
    let badSlug = 0;
    let dupId = 0;
    for (const item of catalog) {
      if (!item.id || ids.has(item.id)) dupId++;
      ids.add(item.id);
      if (!/^https?:\/\/\S+$/.test(item.url || '')) badUrl++;
      for (const f of item.formats || []) if (!allowed.has(f)) badFormat++;
      if (!item.title || /&(?:[a-z][a-z0-9]+|#\d+|#x[0-9a-f]+);/i.test(`${item.title} ${item.authors}`) || /\\[|&<>=]/.test(item.title)) {
        artefact++;
      }
      if (meta.categorySlugs?.[item.category] !== item.categorySlug) badSlug++;
    }
    if (dupId === 0) checkPass('All resource IDs are unique', `${ids.size.toLocaleString()} IDs`);
    else checkFail('Resource IDs unique', `${dupId} duplicates`);
    if (badUrl === 0) checkPass('All resource URLs are valid http(s)');
    else checkFail('Resource URLs valid', `${badUrl} invalid`);
    if (badFormat === 0) checkPass('All formats use canonical labels');
    else checkFail('Formats canonical', `${badFormat} invalid labels`);
    if (artefact === 0) checkPass('No HTML entity or markdown escape artefacts in titles/authors');
    else checkFail('Text cleanup', `${artefact} items contain artefacts`);
    if (badSlug === 0) checkPass('Every item carries its canonical category slug');
    else checkFail('Category slugs', `${badSlug} mismatches`);
    if (meta.categoryCount === Object.keys(meta.categorySlugs || {}).length) {
      checkPass('Category count matches slug map', `${meta.categoryCount} topics`);
    } else {
      checkFail('Category count matches slug map');
    }
    const slugValues = Object.values(meta.categorySlugs || {});
    if (new Set(slugValues).size === slugValues.length && slugValues.every((s) => /^[\p{L}\p{N}-]+$/u.test(s))) {
      checkPass('Category slugs are unique and path-safe');
    } else {
      checkFail('Category slugs are unique and path-safe');
    }
  }

  // -------------------------------------------------------------
  // 2. Client-facing packed bundles
  // -------------------------------------------------------------
  console.log(c.cyan(c.bold('\n2. Checking public/data packed bundles & category bundles:')));
  const expectedPublic = [
    ['books', meta.typeCounts?.books],
    ['courses', meta.typeCounts?.courses],
    ['casts', meta.typeCounts?.casts],
    ['more', meta.typeCounts?.more],
    ['catalog', meta.totalResources],
    ['search-index', meta.totalResources],
  ];
  for (const [name, expected] of expectedPublic) {
    const file = path.join(pubDataDir, `${name}.json`);
    if (!fs.existsSync(file)) {
      checkFail(`public/data/${name}.json exists`, 'File not found');
      continue;
    }
    try {
      const packed = readJson(file);
      const count = unpackCount(packed);
      if (count === null) throw new Error('Expected packed format { v: 1, s, r }');
      if (count !== expected) throw new Error(`Expected ${expected} rows, got ${count}`);
      checkPass(`public/data/${name}.json`, `${count.toLocaleString()} rows, ${formatBytes(fs.statSync(file).size)}`);
    } catch (err) {
      checkFail(`public/data/${name}.json`, err.message);
    }
  }
  {
    const catDir = path.join(pubDataDir, 'categories');
    const slugs = Object.values(meta.categorySlugs || {});
    if (!fs.existsSync(catDir)) {
      checkFail('public/data/categories/ exists', 'Directory not found');
    } else {
      const files = fs.readdirSync(catDir).filter((f) => f.endsWith('.json'));
      let missing = 0;
      let totalRows = 0;
      let invalid = 0;
      for (const slug of slugs) {
        const file = path.join(catDir, `${slug}.json`);
        if (!fs.existsSync(file)) {
          missing++;
          continue;
        }
        try {
          const packed = readJson(file);
          const count = unpackCount(packed);
          if (count === null || count === 0) invalid++;
          else totalRows += count;
        } catch {
          invalid++;
        }
      }
      if (files.length === slugs.length && missing === 0 && invalid === 0) {
        checkPass('Every category has a decodable client bundle', `${files.length.toLocaleString()} files, ${totalRows.toLocaleString()} rows`);
      } else {
        checkFail('Category bundle coverage', `${missing} missing, ${invalid} invalid of ${slugs.length}`);
      }
      if (totalRows === catalog.length) {
        checkPass('Category bundles contain exactly the full catalog');
      } else {
        checkFail('Category bundle total rows', `${totalRows} vs ${catalog.length}`);
      }
    }
  }
  {
    const langDir = path.join(pubDataDir, 'languages');
    const languages = meta.languages || [];
    if (!fs.existsSync(langDir)) {
      checkFail('public/data/languages/ exists', 'Directory not found');
    } else {
      const files = fs.readdirSync(langDir).filter((f) => f.endsWith('.json'));
      let missing = 0;
      let invalid = 0;
      let totalRows = 0;
      for (const language of languages) {
        const file = path.join(langDir, `${language.slug}.json`);
        if (!fs.existsSync(file)) {
          missing++;
          continue;
        }
        try {
          const packed = readJson(file);
          const count = unpackCount(packed);
          if (count !== language.count) invalid++;
          else totalRows += count;
        } catch {
          invalid++;
        }
      }
      if (files.length === languages.length && missing === 0 && invalid === 0) {
        checkPass('Every language has a decodable client bundle', `${files.length.toLocaleString()} files, ${totalRows.toLocaleString()} rows`);
      } else {
        checkFail('Language bundle coverage', `${missing} missing, ${invalid} invalid of ${languages.length}`);
      }
      if (totalRows === catalog.length) {
        checkPass('Language bundles partition the full catalog');
      } else {
        checkFail('Language bundle total rows', `${totalRows} vs ${catalog.length}`);
      }
    }
  }

  // -------------------------------------------------------------
  // 3. Unit tests
  // -------------------------------------------------------------
  console.log(c.cyan(c.bold('\n3. Running unit tests (npm test):')));
  const testProc = spawnSync(npmCmd, ['test'], { cwd: ROOT_DIR, stdio: 'pipe', encoding: 'utf-8' });
  if (testProc.status === 0) {
    const checkmarks = (testProc.stdout.match(/✓/g) || []).length;
    checkPass('Unit tests passed (bookmarks, catalog filters, parser, data wire format)', `${checkmarks} assertions groups`);
  } else {
    checkFail('Unit tests failed', `Exit ${testProc.status}: ${(testProc.stderr || testProc.stdout || '').slice(-600)}`);
  }

  // -------------------------------------------------------------
  // 4. Build output
  // -------------------------------------------------------------
  console.log(c.cyan(c.bold('\n4. Inspecting dist/ output:')));
  const distDir = path.join(ROOT_DIR, 'dist');
  if (!fs.existsSync(distDir) || process.argv.includes('--build')) {
    console.log(c.yellow('  ℹ dist/ missing or --build passed — running npm run build…'));
    const buildProc = spawnSync(npmCmd, ['run', 'build'], { cwd: ROOT_DIR, stdio: 'inherit' });
    if (buildProc.status !== 0) checkFail('npm run build', `Exit code ${buildProc.status}`);
  }
  if (!fs.existsSync(distDir)) {
    checkFail('dist/ directory exists', 'Build did not produce dist/');
  } else {
    checkPass('dist/ directory exists', formatBytes(directorySize(distDir)));

    // Static pages, size limits & pre-rendered cards
    const pageSpecs = [
      { rel: 'index.html', name: 'Home', path: 'index.html' },
      { rel: 'books/index.html', name: 'Books', path: 'books/index.html' },
      { rel: 'courses/index.html', name: 'Courses', path: 'courses/index.html' },
      { rel: 'casts/index.html', name: 'Casts', path: 'casts/index.html' },
      { rel: 'more/index.html', name: 'More', path: 'more/index.html' },
      { rel: 'languages/index.html', name: 'Languages', path: 'languages/index.html' },
      { rel: 'reading-list/index.html', name: 'Reading list', path: 'reading-list/index.html' },
      { rel: '404.html', name: '404', path: '404.html' },
    ];
    for (const page of pageSpecs) {
      const full = path.join(distDir, page.path);
      if (!fs.existsSync(full)) {
        checkFail(`${page.rel} exists`, 'File not found');
        continue;
      }
      const size = fs.statSync(full).size;
      if (page.rel !== '404.html' && size >= MAX_HTML_SIZE_BYTES) {
        checkFail(`${page.rel} size`, `${formatBytes(size)} exceeds 500 KB`);
      } else {
        checkPass(`${page.rel} exists`, formatBytes(size));
      }
    }

    const booksHtml = fs.existsSync(path.join(distDir, 'books/index.html'))
      ? fs.readFileSync(path.join(distDir, 'books/index.html'), 'utf-8')
      : '';
    const cardCount = (booksHtml.match(/<article\b/g) || []).length;
    if (cardCount >= 12 && /ResourceCatalog/.test(booksHtml)) {
      checkPass('Books page pre-renders resource cards for SEO/FCP', `${cardCount} cards in HTML`);
    } else {
      checkFail('Books page pre-renders resource cards', `${cardCount} cards found`);
    }
    if (/class="skip-link"/.test(booksHtml) && /data-theme-toggle/.test(booksHtml) && /id="main-content"/.test(booksHtml)) {
      checkPass('Layout includes skip link, theme toggle and main landmark');
    } else {
      checkFail('Layout accessibility hooks missing');
    }
    if (!/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(booksHtml) && /\/fonts\/inter-latin\.woff2/.test(booksHtml)) {
      checkPass('Fonts are self-hosted and preloaded');
    } else {
      checkFail('Fonts not self-hosted/preloaded correctly');
    }
    if (!/&rlm;|&lrm;/.test(booksHtml)) {
      checkPass('Rendered HTML has no RLM/LRM entity leftovers');
    } else {
      checkFail('Rendered HTML contains RLM/LRM entities');
    }

    // Category routes — every slug must exist as a built page
    const categoryHtmlFiles = findHtmlFiles(path.join(distDir, 'category'));
    const missingCategoryRoutes = [];
    for (const slug of Object.values(meta.categorySlugs || {})) {
      const full = path.join(distDir, 'category', slug, 'index.html');
      if (!fs.existsSync(full)) missingCategoryRoutes.push(slug);
    }
    if (missingCategoryRoutes.length === 0 && categoryHtmlFiles.length === (meta.categoryCount || 0)) {
      checkPass('Every category slug has its own static route', `${categoryHtmlFiles.length.toLocaleString()} pages`);
    } else {
      checkFail(
        'Category route coverage',
        `${missingCategoryRoutes.length} missing; ${categoryHtmlFiles.length} built for ${meta.categoryCount} categories`
      );
    }

    // Language routes
    const languages = meta.languages || [];
    const missingLanguageRoutes = [];
    for (const language of languages) {
      if (!fs.existsSync(path.join(distDir, 'language', language.slug, 'index.html'))) {
        missingLanguageRoutes.push(language.slug);
      }
    }
    if (missingLanguageRoutes.length === 0 && languages.length > 0) {
      checkPass('Every language has its own static route', `${languages.length} pages`);
    } else {
      checkFail('Language route coverage', `${missingLanguageRoutes.length} missing of ${languages.length}`);
    }

    // SEO across primary pages and every category page
    console.log(c.cyan(c.bold('\n5. Verifying SEO tags, canonical URLs & structured data:')));
    for (const page of pageSpecs) {
      if (page.rel === '404.html') continue;
      const seo = checkSEO(path.join(distDir, page.path), page.rel);
      if (seo.ok) checkPass(`SEO tags for ${page.name}`, seo.title.slice(0, 48));
      else checkFail(`SEO tags for ${page.name}`, seo.error);
    }
    let categorySeoFailures = 0;
    for (const catFile of categoryHtmlFiles) {
      const seo = checkSEO(catFile, path.relative(distDir, catFile));
      if (!seo.ok) {
        categorySeoFailures++;
        if (categorySeoFailures <= 3) checkFail(`SEO tags on ${path.relative(distDir, catFile)}`, seo.error);
      }
    }
    if (categorySeoFailures === 0) {
      checkPass('SEO tags + canonical + JSON-LD on every category page', `${categoryHtmlFiles.length.toLocaleString()} routes`);
    } else {
      checkFail('Category route SEO', `${categorySeoFailures} pages failed`);
    }
    let languageSeoFailures = 0;
    for (const language of languages) {
      const seo = checkSEO(path.join(distDir, 'language', language.slug, 'index.html'), `language/${language.slug}`);
      if (!seo.ok) {
        languageSeoFailures++;
        if (languageSeoFailures <= 3) checkFail(`SEO tags on language/${language.slug}`, seo.error);
      }
    }
    if (languageSeoFailures === 0 && languages.length > 0) {
      checkPass('SEO tags + canonical + JSON-LD on every language page', `${languages.length} routes`);
    } else {
      checkFail('Language route SEO', `${languageSeoFailures} pages failed`);
    }
    const categorySample = fs.existsSync(path.join(distDir, 'category/javascript/index.html'))
      ? fs.readFileSync(path.join(distDir, 'category/javascript/index.html'), 'utf-8')
      : '';
    if (/BreadcrumbList/.test(categorySample) && /CollectionPage/.test(categorySample)) {
      checkPass('Category pages include CollectionPage + BreadcrumbList JSON-LD');
    } else {
      checkFail('Category pages missing breadcrumb/collection JSON-LD');
    }
    const notFoundHtml = fs.existsSync(path.join(distDir, '404.html'))
      ? fs.readFileSync(path.join(distDir, '404.html'), 'utf-8')
      : '';
    if (/name=["']robots["'][^>]*content=["']noindex/i.test(notFoundHtml)) {
      checkPass('404 page is noindex');
    } else {
      checkFail('404 page should be noindex');
    }

    // Sitemap / robots / PWA assets
    console.log(c.cyan(c.bold('\n6. Checking sitemap, robots, manifest & PWA assets:')));
    const sitemapPath = path.join(distDir, 'sitemap.xml');
    if (fs.existsSync(sitemapPath)) {
      const sitemap = fs.readFileSync(sitemapPath, 'utf-8');
      const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
      const expectedCount = 6 + (meta.categoryCount || 0) + (meta.languageCount || 0);
      if (locs.length === expectedCount && locs.every((loc) => /^https?:\/\//.test(loc))) {
        checkPass('sitemap.xml lists every public route', `${locs.length.toLocaleString()} URLs`);
      } else {
        checkFail('sitemap.xml URL count', `${locs.length} vs expected ${expectedCount}`);
      }
    } else {
      checkFail('dist/sitemap.xml exists', 'File not found');
    }
    const robotsPath = path.join(distDir, 'robots.txt');
    if (fs.existsSync(robotsPath) && /Sitemap: https?:\/\/\S+\/sitemap\.xml/.test(fs.readFileSync(robotsPath, 'utf-8'))) {
      checkPass('robots.txt references the sitemap');
    } else {
      checkFail('robots.txt missing sitemap reference');
    }
    const requiredAssets = [
      'favicon.ico',
      'favicon.svg',
      'apple-touch-icon.png',
      'icon-192.png',
      'icon-512.png',
      'og-image.png',
      'site.webmanifest',
      'sw.js',
      'fonts/inter-latin.woff2',
      'fonts/inter-latin-ext.woff2',
      'fonts/jetbrains-mono-latin.woff2',
      'fonts/jetbrains-mono-latin-ext.woff2',
    ];
    const missingAssets = requiredAssets.filter((asset) => !fs.existsSync(path.join(distDir, asset)));
    if (missingAssets.length === 0) {
      checkPass('All icons, fonts, manifest, service worker and OG image are built', `${requiredAssets.length} assets`);
    } else {
      checkFail('Missing built assets', missingAssets.join(', '));
    }
    try {
      const manifest = readJson(path.join(distDir, 'site.webmanifest'));
      if (manifest.name && manifest.short_name && Array.isArray(manifest.icons) && manifest.icons.length >= 2 && manifest.start_url) {
        checkPass('site.webmanifest is valid', `${manifest.icons.length} icons`);
      } else {
        checkFail('site.webmanifest missing required fields');
      }
    } catch (err) {
      checkFail('site.webmanifest parses', err.message);
    }
    const swPath = path.join(distDir, 'sw.js');
    if (fs.existsSync(swPath)) {
      const sw = fs.readFileSync(swPath, 'utf-8');
      const hasPlaceholder = sw.includes('__BUILD_VERSION__') || /const BUILD_ASSETS = \[\];/.test(sw);
      if (!hasPlaceholder && /const BUILD_ASSETS = \["\/_astro\//.test(sw)) {
        checkPass('Service worker precache manifest injected with hashed island chunks');
      } else {
        checkFail('Service worker precache manifest missing', 'dist/sw.js was not patched at build time');
      }
    } else {
      checkFail('dist/sw.js exists', 'File not found');
    }
    if (fs.existsSync(path.join(distDir, 'data/categories'))) {
      const builtCategoryBundles = fs.readdirSync(path.join(distDir, 'data/categories')).filter((f) => f.endsWith('.json')).length;
      if (builtCategoryBundles === meta.categoryCount) {
        checkPass('Category data bundles copied to dist/data', `${builtCategoryBundles.toLocaleString()} files`);
      } else {
        checkFail('Category data bundles in dist', `${builtCategoryBundles} vs ${meta.categoryCount}`);
      }
    } else {
      checkFail('dist/data/categories exists', 'Directory not found');
    }
    if (fs.existsSync(path.join(distDir, 'data/languages'))) {
      const builtLanguageBundles = fs.readdirSync(path.join(distDir, 'data/languages')).filter((f) => f.endsWith('.json')).length;
      if (builtLanguageBundles === meta.languageCount) {
        checkPass('Language data bundles copied to dist/data', `${builtLanguageBundles} files`);
      } else {
        checkFail('Language data bundles in dist', `${builtLanguageBundles} vs ${meta.languageCount}`);
      }
    } else {
      checkFail('dist/data/languages exists', 'Directory not found');
    }
  }

  // -------------------------------------------------------------
  // Summary
  // -------------------------------------------------------------
  const duration = ((Date.now() - startTime) / 1000).toFixed(2);
  console.log(c.bold('\n============================================================'));
  console.log(c.bold('📊  Verification Summary Report'));
  console.log(c.bold('============================================================'));
  console.log(`  Total Checks : ${c.bold(totalChecks)}`);
  console.log(`  Passed       : ${c.green(c.bold(passedChecks))}`);
  console.log(`  Failed       : ${failedChecks > 0 ? c.red(c.bold(failedChecks)) : c.green(c.bold(failedChecks))}`);
  console.log(`  Time Elapsed : ${c.dim(`${duration}s`)}`);

  if (failedChecks === 0) {
    console.log(c.green(c.bold('\n🎉  ALL CHECKS PASSED SUCCESSFULLY!\n')));
    process.exit(0);
  } else {
    console.log(c.red(c.bold(`\n❌  VERIFICATION FAILED (${failedChecks} failures):\n`)));
    for (const failure of failures) console.log(`   - ${failure}`);
    console.log('');
    process.exit(1);
  }
}

run().catch((err) => {
  console.error(c.red(`Fatal error during verification: ${err.stack || err}`));
  process.exit(1);
});
