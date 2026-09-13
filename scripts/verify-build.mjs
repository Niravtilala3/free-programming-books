#!/usr/bin/env node
/**
 * scripts/verify-build.mjs
 *
 * Automated End-to-End Build & Data Output Verification
 * Validates data bundles, executes unit test assertions, inspects
 * build output for monolithic DOM elimination (<500 KB), category routes,
 * and SEO title & meta description tags.
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

// Terminal ANSI colors
const colors = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
  magenta: '\x1b[35m',
};

const c = {
  green: (t) => `${colors.green}${t}${colors.reset}`,
  red: (t) => `${colors.red}${t}${colors.reset}`,
  yellow: (t) => `${colors.yellow}${t}${colors.reset}`,
  cyan: (t) => `${colors.cyan}${t}${colors.reset}`,
  bold: (t) => `${colors.bold}${t}${colors.reset}`,
  dim: (t) => `${colors.dim}${t}${colors.reset}`,
};

const MAX_HTML_SIZE_BYTES = 500 * 1024; // 500 KB limit for monolithic DOM elimination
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
  const formatted = `  ${c.red('✖')} ${msg}${errorMsg ? c.red(`: ${errorMsg}`) : ''}`;
  console.log(formatted);
  failures.push(`${msg}${errorMsg ? `: ${errorMsg}` : ''}`);
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function verifyJsonFile(relPath, isArrayExpected = true) {
  const fullPath = path.join(ROOT_DIR, relPath);
  if (!fs.existsSync(fullPath)) {
    checkFail(`Check ${relPath} exists`, 'File not found');
    return null;
  }

  const stat = fs.statSync(fullPath);
  if (stat.size === 0) {
    checkFail(`Validate ${relPath} size`, 'File is empty (0 bytes)');
    return null;
  }

  try {
    const raw = fs.readFileSync(fullPath, 'utf-8');
    const parsed = JSON.parse(raw);
    const sizeStr = formatBytes(stat.size);

    if (isArrayExpected) {
      if (!Array.isArray(parsed)) {
        checkFail(`Validate ${relPath} structure`, 'Expected JSON array');
        return null;
      }
      checkPass(`${relPath} is valid JSON`, `${parsed.length.toLocaleString()} items, ${sizeStr}`);
      return parsed;
    } else {
      if (typeof parsed !== 'object' || parsed === null) {
        checkFail(`Validate ${relPath} structure`, 'Expected JSON object');
        return null;
      }
      const keysCount = Object.keys(parsed).length;
      checkPass(`${relPath} is valid JSON`, `${keysCount} keys, ${sizeStr}`);
      return parsed;
    }
  } catch (err) {
    checkFail(`Parse ${relPath} as valid JSON`, err.message);
    return null;
  }
}

function findHtmlFiles(dir) {
  let results = [];
  if (!fs.existsSync(dir)) return results;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results = results.concat(findHtmlFiles(full));
    } else if (entry.isFile() && entry.name === 'index.html') {
      results.push(full);
    }
  }
  return results;
}

function checkSEO(fullPath, relName) {
  if (!fs.existsSync(fullPath)) {
    return { ok: false, error: `${relName} does not exist` };
  }
  const html = fs.readFileSync(fullPath, 'utf-8');
  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  if (!titleMatch || !titleMatch[1].trim()) {
    return { ok: false, error: `${relName}: Missing or empty <title>` };
  }

  const metaDescMatch =
    html.match(/<meta\b[^>]*\bname=["']description["'][^>]*\bcontent=["']([^"']+)["']/i) ||
    html.match(/<meta\b[^>]*\bcontent=["']([^"']+)["'][^>]*\bname=["']description["']/i);

  if (!metaDescMatch || !metaDescMatch[1].trim()) {
    return { ok: false, error: `${relName}: Missing or empty <meta name="description">` };
  }

  return {
    ok: true,
    title: titleMatch[1].trim(),
    description: metaDescMatch[1].trim(),
  };
}

// -------------------------------------------------------------
// MAIN VERIFICATION FLOW
// -------------------------------------------------------------
async function run() {
  const startTime = Date.now();
  console.log(c.bold('\n============================================================'));
  console.log(c.bold(`🔍  DevFreeBooks End-to-End Build & Output Verification`));
  console.log(c.bold('============================================================\n'));

  // 1. Verify public/data/ JSON bundles
  console.log(c.cyan(c.bold('1. Checking public/data/ JSON bundles:')));
  const requiredPublicBundles = [
    { file: 'public/data/books.json', isArray: true },
    { file: 'public/data/courses.json', isArray: true },
    { file: 'public/data/casts.json', isArray: true },
    { file: 'public/data/more.json', isArray: true },
    { file: 'public/data/search-index.json', isArray: true },
    { file: 'public/data/catalog.json', isArray: true },
    { file: 'public/data/meta.json', isArray: false },
  ];

  for (const bundle of requiredPublicBundles) {
    verifyJsonFile(bundle.file, bundle.isArray);
  }

  // 2. Verify src/data/ JSON bundles
  console.log(c.cyan(c.bold('\n2. Checking src/data/ JSON bundles:')));
  const requiredSrcBundles = [
    { file: 'src/data/books.json', isArray: true },
    { file: 'src/data/courses.json', isArray: true },
    { file: 'src/data/casts.json', isArray: true },
    { file: 'src/data/more.json', isArray: true },
    { file: 'src/data/catalog.json', isArray: true },
    { file: 'src/data/meta.json', isArray: false },
  ];

  for (const bundle of requiredSrcBundles) {
    verifyJsonFile(bundle.file, bundle.isArray);
  }

  // 3. Run npm test assertions
  console.log(c.cyan(c.bold('\n3. Running unit test assertions (npm test):')));
  const testProc = spawnSync(npmCmd, ['test'], {
    cwd: ROOT_DIR,
    stdio: 'pipe',
    encoding: 'utf-8',
  });

  if (testProc.status === 0) {
    checkPass('Unit tests passed (bookmarks.test.mjs & catalog.test.mjs)');
  } else {
    checkFail(
      'Unit tests failed',
      `Exit code ${testProc.status}\n${testProc.error?.message || testProc.stderr || testProc.stdout}`
    );
  }

  // 4. Inspect dist/ directory
  console.log(c.cyan(c.bold('\n4. Inspecting dist/ directory output:')));
  const distDir = path.join(ROOT_DIR, 'dist');
  const forceBuild = process.argv.includes('--build');

  if (!fs.existsSync(distDir) || forceBuild) {
    console.log(c.yellow('  ℹ dist/ missing or --build flag passed, executing npm run build...'));
    const buildProc = spawnSync(npmCmd, ['run', 'build'], {
      cwd: ROOT_DIR,
      stdio: 'inherit',
    });
    if (buildProc.status !== 0) {
      checkFail('npm run build', `Exit code ${buildProc.status}`);
    }
  }

  if (fs.existsSync(distDir)) {
    checkPass('dist/ directory exists');

    // 4a. dist/books/index.html (< 500 KB)
    const booksHtmlPath = path.join(distDir, 'books', 'index.html');
    if (fs.existsSync(booksHtmlPath)) {
      const booksStat = fs.statSync(booksHtmlPath);
      const sizeStr = formatBytes(booksStat.size);
      if (booksStat.size < MAX_HTML_SIZE_BYTES) {
        checkPass(
          'dist/books/index.html DOM elimination',
          `${sizeStr} < 500 KB limit`
        );
      } else {
        checkFail(
          'dist/books/index.html size check',
          `Size ${sizeStr} exceeds 500 KB limit`
        );
      }

      const booksHtml = fs.readFileSync(booksHtmlPath, 'utf-8');
      const hasPreRenderedCards = booksHtml.includes('ResourceCatalog') && booksHtml.includes('initialItems');
      if (hasPreRenderedCards) {
        checkPass('dist/books/index.html pre-rendered content', 'ResourceCatalog island with pre-rendered items verified');
      } else {
        checkFail('dist/books/index.html pre-rendered content', 'Missing ResourceCatalog or pre-rendered cards');
      }
    } else {
      checkFail('dist/books/index.html exists', 'File not found');
    }

    // 4b. dist/courses/index.html (< 500 KB)
    const coursesHtmlPath = path.join(distDir, 'courses', 'index.html');
    if (fs.existsSync(coursesHtmlPath)) {
      const coursesStat = fs.statSync(coursesHtmlPath);
      const sizeStr = formatBytes(coursesStat.size);
      if (coursesStat.size < MAX_HTML_SIZE_BYTES) {
        checkPass(
          'dist/courses/index.html DOM elimination',
          `${sizeStr} < 500 KB limit`
        );
      } else {
        checkFail(
          'dist/courses/index.html size check',
          `Size ${sizeStr} exceeds 500 KB limit`
        );
      }
    } else {
      checkFail('dist/courses/index.html exists', 'File not found');
    }

    // 4c. dist/reading-list/index.html
    const readingListPath = path.join(distDir, 'reading-list', 'index.html');
    if (fs.existsSync(readingListPath)) {
      const rlStat = fs.statSync(readingListPath);
      checkPass('dist/reading-list/index.html exists', formatBytes(rlStat.size));
    } else {
      checkFail('dist/reading-list/index.html exists', 'File not found');
    }

    // 4d. dist/category/ generated routes
    const categoryDir = path.join(distDir, 'category');
    if (fs.existsSync(categoryDir) && fs.statSync(categoryDir).isDirectory()) {
      const categoryHtmlFiles = findHtmlFiles(categoryDir);
      if (categoryHtmlFiles.length > 0) {
        checkPass(
          'dist/category/ generated routes exist',
          `${categoryHtmlFiles.length.toLocaleString()} static category routes generated`
        );
      } else {
        checkFail('dist/category/ generated routes', 'No index.html files found in dist/category');
      }
    } else {
      checkFail('dist/category/ directory exists', 'Directory not found');
    }

    // 4e. SEO meta descriptions and title tags
    console.log(c.cyan(c.bold('\n5. Verifying SEO title tags & meta descriptions:')));
    const primaryPages = [
      { path: path.join(distDir, 'index.html'), name: 'Home page (dist/index.html)' },
      { path: path.join(distDir, 'books', 'index.html'), name: 'Books page (dist/books/index.html)' },
      { path: path.join(distDir, 'courses', 'index.html'), name: 'Courses page (dist/courses/index.html)' },
      { path: path.join(distDir, 'reading-list', 'index.html'), name: 'Reading list (dist/reading-list/index.html)' },
      { path: path.join(distDir, 'casts', 'index.html'), name: 'Casts page (dist/casts/index.html)' },
      { path: path.join(distDir, 'more', 'index.html'), name: 'More page (dist/more/index.html)' },
    ];

    for (const page of primaryPages) {
      const seo = checkSEO(page.path, page.name);
      if (seo.ok) {
        checkPass(`SEO tags for ${page.name}`, `Title: "${seo.title.slice(0, 40)}..."`);
      } else {
        checkFail(`SEO tags for ${page.name}`, seo.error);
      }
    }

    // Check all category pages for valid title & meta description
    const catHtmlFiles = findHtmlFiles(path.join(distDir, 'category'));
    let categorySeoFailures = 0;
    for (const catFile of catHtmlFiles) {
      const relCat = path.relative(distDir, catFile);
      const seo = checkSEO(catFile, relCat);
      if (!seo.ok) {
        categorySeoFailures++;
        if (categorySeoFailures <= 3) {
          checkFail(`SEO tag check on ${relCat}`, seo.error);
        }
      }
    }

    if (categorySeoFailures === 0 && catHtmlFiles.length > 0) {
      checkPass(
        'SEO tags on all category routes',
        `All ${catHtmlFiles.length.toLocaleString()} routes have valid title & description`
      );
    } else if (categorySeoFailures > 0) {
      checkFail(
        'Category route SEO tags',
        `${categorySeoFailures} category pages missing valid title or description`
      );
    }
  }

  // -------------------------------------------------------------
  // SUMMARY REPORT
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
    for (const fail of failures) {
      console.log(`   - ${fail}`);
    }
    console.log('');
    process.exit(1);
  }
}

run().catch((err) => {
  console.error(c.red(`Fatal error during verification: ${err.stack || err}`));
  process.exit(1);
});
