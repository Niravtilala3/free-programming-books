#!/usr/bin/env node
/**
 * scripts/e2e-browser.mjs
 *
 * Zero-dependency browser verification for DevFreeBooks. Requires a built
 * `dist/` directory (run `npm run build` first) and a local Chrome/Chromium.
 *
 * Exercises the real app over the Chrome DevTools Protocol:
 *  - theme toggle + persistence (and light-mode contrast)
 *  - catalog search, format filters, URL sync, reset and load-more
 *  - command-palette search (keyboard, tabs, escape, focus restore)
 *  - bookmarks → navbar badge → reading list, removal
 *  - category page data loading
 *  - mobile 320px layout (no horizontal overflow)
 *  - service worker offline reload of the reading list and books page
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const results = [];
let failed = 0;
function check(name, condition, detail = '') {
  const ok = Boolean(condition);
  results.push({ name, ok, detail });
  console.log(`  ${ok ? '\x1b[32m✓\x1b[0m' : '\x1b[31m✖\x1b[0m'} ${name}${detail ? ` \x1b[2m(${detail})\x1b[0m` : ''}`);
  if (!ok) failed++;
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitForHttp(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {
      /* retry */
    }
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CdpClient {
  constructor(url) {
    this.url = url;
    this.id = 1;
    this.pending = new Map();
    this.handlers = new Map();
    this.eventWaiters = new Map();
    this.errors = [];
  }
  async connect() {
    this.ws = new WebSocket(this.url);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
        return;
      }
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        this.errors.push(message.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
      }
      if (message.method === 'Runtime.exceptionThrown') {
        const d = message.params.exceptionDetails;
        this.errors.push(`EXCEPTION: ${d.text} ${d.exception?.description || ''}`);
      }
      const waiters = this.eventWaiters.get(message.method);
      if (waiters && waiters.length) {
        this.eventWaiters.set(message.method, []);
        waiters.forEach((waiter) => waiter.resolve(message.params));
      }
    });
  }
  waitForEvent(method, timeout = 15000) {
    return new Promise((resolve, reject) => {
      const list = this.eventWaiters.get(method) || [];
      const timer = setTimeout(() => reject(new Error(`Timed out waiting for event ${method}`)), timeout);
      list.push({
        resolve: (params) => {
          clearTimeout(timer);
          resolve(params);
        },
      });
      this.eventWaiters.set(method, list);
    });
  }
  send(method, params = {}) {
    const id = this.id++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() {
    try {
      this.ws.close();
    } catch {
      /* ignore */
    }
  }
}

async function main() {
  if (!fs.existsSync(path.join(ROOT, 'dist/index.html'))) {
    console.log('dist/ missing — building first…');
    const build = spawnSync(npmCmd, ['run', 'build'], { cwd: ROOT, stdio: 'inherit' });
    if (build.status !== 0) throw new Error('Build failed');
  }
  const chromePath = findChrome();
  if (!chromePath) {
    console.error('No local Chrome/Chromium found. Set CHROME_PATH and rerun.');
    process.exit(2);
  }

  const previewPort = await getFreePort();
  const debugPort = await getFreePort();
  const base = `http://localhost:${previewPort}`;
  const server = spawn(npmCmd, ['run', 'preview', '--', '--port', String(previewPort)], {
    cwd: ROOT,
    stdio: 'ignore',
    detached: process.platform !== 'win32',
  });
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fpb-e2e-'));
  const chrome = spawn(
    chromePath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-background-networking',
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  let cdp;
  const cleanup = () => {
    try {
      cdp?.close();
    } catch {
      /* ignore */
    }
    try {
      chrome.kill('SIGKILL');
    } catch {
      /* ignore */
    }
    try {
      if (process.platform === 'win32') server.kill();
      else process.kill(-server.pid, 'SIGTERM');
    } catch {
      /* ignore */
    }
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  };
  process.on('exit', cleanup);

  try {
    await waitForHttp(`${base}/`);
    let target;
    for (let attempt = 0; attempt < 50; attempt++) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
        target = list.find((entry) => entry.type === 'page');
        if (target) break;
      } catch {
        /* retry */
      }
      await sleep(200);
    }
    if (!target) throw new Error('Chrome did not expose a page target');
    cdp = new CdpClient(target.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-color-scheme', value: 'dark' },
        { name: 'prefers-reduced-motion', value: 'reduce' },
      ],
    });
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: false });

    const evalJs = async (expression, awaitPromise = true) => {
      const result = await cdp.send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise,
        userGesture: true,
      });
      if (result.exceptionDetails) {
        throw new Error(`eval failed: ${result.exceptionDetails.exception?.description || result.exceptionDetails.text}`);
      }
      return result.result?.value;
    };
    const waitFor = async (expression, label, timeout = 15000) => {
      const start = Date.now();
      while (Date.now() - start < timeout) {
        if (await evalJs(`Boolean(${expression})`)) return true;
        await sleep(120);
      }
      throw new Error(`Timed out waiting for ${label}`);
    };
    const goto = async (url, waitExpression = 'document.readyState === "complete"') => {
      const loaded = cdp.waitForEvent('Page.loadEventFired', 15000);
      await cdp.send('Page.navigate', { url });
      await loaded;
      await waitFor(waitExpression, `navigation to ${url}`);
      await sleep(300);
    };
    const click = async (selector) =>
      evalJs(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error('Missing ${selector}'); el.click(); return true; })()`);
    const clickText = async (text, exact = true) =>
      evalJs(`(() => {
        const matches = [...document.querySelectorAll('button, a')].filter(el => el.getClientRects().length && ${exact ? `el.textContent.trim() === ${JSON.stringify(text)}` : `el.textContent.includes(${JSON.stringify(text)})`});
        if (!matches.length) throw new Error('Missing control: ' + ${JSON.stringify(text)});
        matches[0].click();
        return true;
      })()`);
    const setInput = async (selector, value) =>
      evalJs(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) throw new Error('Missing input');
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(el, ${JSON.stringify(value)});
        el.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
    const setSelect = async (selector, value) =>
      evalJs(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) throw new Error('Missing select');
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
        setter.call(el, ${JSON.stringify(value)});
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
    const key = async (keyName, code = keyName, modifiers = 0) => {
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: keyName, code, windowsVirtualKeyCode: keyName === 'Escape' ? 27 : keyName === 'Enter' ? 13 : 0, modifiers });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: keyName, code, windowsVirtualKeyCode: keyName === 'Escape' ? 27 : keyName === 'Enter' ? 13 : 0, modifiers });
    };

    // ---------------------------------------------------------
    // 1. Home, theme toggle, search modal
    // ---------------------------------------------------------
    console.log('\nHome, theme & command palette');
    await goto(`${base}/`, `document.querySelector('h1')`);
    check(
      'Home renders hero + featured resources',
      await evalJs(`document.querySelector('h1')?.textContent.includes('Learn to Code') && document.querySelectorAll('article').length >= 6`),
      await evalJs(`document.querySelector('h1')?.textContent.trim().replace(/\\s+/g,' ')`)
    );
    await waitFor(`navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true)`, 'service worker ready', 10000).catch(() => {});
    await sleep(1200);

    const initialTheme = await evalJs(`document.documentElement.classList.contains('dark') ? 'dark' : 'light'`);
    check('Default emulated dark theme is applied', initialTheme === 'dark', initialTheme);
    await click('[data-theme-toggle]');
    await sleep(200);
    const lightState = await evalJs(`({ cls: document.documentElement.className, theme: document.documentElement.dataset.theme, stored: localStorage.getItem('theme'), meta: document.querySelector('meta[name="theme-color"]')?.content, label: document.querySelector('[data-theme-toggle]')?.getAttribute('aria-label') })`);
    check('Theme toggle switches to light and persists', lightState.theme === 'light' && lightState.cls.includes('light') && lightState.stored === 'light' && lightState.meta === '#f6f8fc', JSON.stringify(lightState));

    await click('#hero-search');
    await waitFor(`document.querySelector('[role="dialog"]')`, 'search dialog');
    await waitFor(`document.querySelector('[role="dialog"]') && (document.querySelectorAll('[data-result-index]').length > 0 || document.querySelector('#search-results')?.textContent.includes('Popular topics'))`, 'search index ready');
    await setInput('input[aria-label="Search resources"]', 'rust');
    await waitFor(`document.querySelectorAll('[data-result-index]').length > 0`, 'search results');
    const modalState = await evalJs(`({ options: document.querySelectorAll('[data-result-index]').length, tabs: document.querySelectorAll('[role="tab"]').length, controls: document.querySelector('input[aria-label="Search resources"]')?.getAttribute('aria-controls'), live: document.querySelector('#search-results .sr-only')?.textContent.trim(), overflow: document.body.style.overflow, focus: document.activeElement?.getAttribute('aria-label') })`);
    check('Search modal queries index, exposes results & tabs, locks scroll', modalState.options > 0 && modalState.tabs === 5 && modalState.controls === 'search-results' && modalState.live.includes('results for rust') && modalState.overflow === 'hidden' && modalState.focus === 'Search resources', JSON.stringify({ options: modalState.options, live: modalState.live.slice(0, 50) }));
    await evalJs(`[...document.querySelectorAll('[role="tab"]')].find(t => t.textContent.includes('Books'))?.click()`);
    await sleep(200);
    check('Tab click returns focus to search input', await evalJs(`document.activeElement?.getAttribute('aria-label') === 'Search resources'`));
    await click('button[aria-label="Close search dialog"]');
    await waitFor(`!document.querySelector('[role="dialog"]')`, 'dialog close');
    check('Closing the modal restores focus to its trigger', await evalJs(`document.activeElement?.id === 'hero-search'`), await evalJs(`document.activeElement?.id || document.activeElement?.tagName`));
    check('Body scroll lock is released', await evalJs(`document.body.style.overflow === ''`));

    // Ctrl+K shortcut opens and Escape closes
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, modifiers: 2 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, modifiers: 2 });
    await waitFor(`document.querySelector('[role="dialog"]')`, 'dialog via ctrl+k');
    await key('Escape', 'Escape');
    await waitFor(`!document.querySelector('[role="dialog"]')`, 'dialog closed by Escape');
    check('Ctrl+K opens and Escape closes the search modal', true);

    // ---------------------------------------------------------
    // 2. Books page: filters, URL sync, sorting, load more, bookmark
    // ---------------------------------------------------------
    console.log('\nCatalog filtering, URL sync & bookmarking');
    await goto(`${base}/books/`, `document.querySelectorAll('article').length >= 24`);
    const booksInit = await evalJs(`({ cards: document.querySelectorAll('article').length, first: document.querySelector('article a')?.textContent.trim(), bg: getComputedStyle(document.querySelector('article')).backgroundColor, titleColor: getComputedStyle(document.querySelector('article a')).color, theme: document.documentElement.dataset.theme, count: [...document.querySelectorAll('[aria-live="polite"]')].map(e => e.textContent.trim()).find(t => t.includes('Showing')) })`);
    check('Books page pre-renders 24 sorted cards and keeps light theme', booksInit.cards === 24 && booksInit.theme === 'light' && !booksInit.first?.startsWith('.'), JSON.stringify({ cards: booksInit.cards, first: booksInit.first, theme: booksInit.theme }));
    const rgb = (str) => (str.match(/\d+/g) || []).map(Number);
    const [tr, tg, tb] = rgb(booksInit.titleColor);
    const [br, bgc, bb] = rgb(booksInit.bg);
    const luminance = (r, g, b) => {
      const f = (v) => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const contrast = (l1, l2) => (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const lightContrast = contrast(luminance(tr, tg, tb), luminance(br, bgc, bb));
    check('Light-mode card text has sufficient contrast', lightContrast >= 4.5, `${lightContrast.toFixed(2)}:1 (${booksInit.bg} / ${booksInit.titleColor})`);

    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: '/', code: 'Slash', text: '/', windowsVirtualKeyCode: 191 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: '/', code: 'Slash', windowsVirtualKeyCode: 191 });
    await sleep(150);
    check('Pressing "/" focuses the catalog search input', await evalJs(`document.activeElement?.getAttribute('aria-label') === 'Search resources by title, author, or topic' && document.activeElement?.getAttribute('aria-keyshortcuts') === '/'`));

    await setInput('input[aria-label="Search resources by title, author, or topic"]', 'rust');
    await waitFor(`location.search.includes('q=rust')`, 'search URL sync');
    await waitFor(
      `(() => {
        const text = [...document.querySelectorAll('[aria-live="polite"]')].map(e => e.textContent.trim()).find(t => /Showing \\d+ of \\d+/.test(t));
        const match = text && text.match(/Showing (\\d+) of (\\d+)/);
        return Boolean(match && Number(match[2]) > 0 && Number(match[2]) < 200 && !document.querySelector('.animate-pulse'));
      })()`,
      'rust search complete',
      15000
    );
    const searchState = await evalJs(`({ cards: document.querySelectorAll('article').length, count: [...document.querySelectorAll('[aria-live="polite"]')].map(e => e.textContent.trim()).find(t => t.includes('Showing')), url: location.search, titles: [...document.querySelectorAll('article a')].slice(0,3).map(a => a.textContent.trim()) })`);
    check('Catalog search filters full dataset and syncs ?q=', searchState.cards > 0 && searchState.cards <= 24 && /Showing \d+ of \d+/.test(searchState.count) && searchState.url === '?q=rust', JSON.stringify(searchState.count));

    await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'PDF')?.click()`);
    await waitFor(`location.search.includes('format=PDF')`, 'format URL sync');
    await sleep(250);
    const pdfState = await evalJs(`({ cards: document.querySelectorAll('article').length, count: [...document.querySelectorAll('[aria-live="polite"]')].map(e => e.textContent.trim()).find(t => t.includes('Showing')) })`);
    check('Format chip filter updates results and URL', pdfState.cards > 0 && (await evalJs(`[...document.querySelectorAll('article')].every(a => [...a.querySelectorAll('.badge')].some(b => b.textContent.trim() === 'PDF'))`)), `${pdfState.cards} results · ${pdfState.count}`);

    await clickText('Reset filters');
    await waitFor(`location.search === ''`, 'reset URL');
    await sleep(400);
    check('Reset filters restores the full catalog', await evalJs(`[...document.querySelectorAll('[aria-live="polite"]')].some(e => /Showing 24 of \\d{1,3},\\d{3}/.test(e.textContent)) && document.querySelectorAll('article').length === 24`));

    await clickText('Load more', false);
    await waitFor(`document.querySelectorAll('article').length === 48`, 'load more cards');
    check('Load more paginates to 48 cards', true);

    const firstBookTitle = await evalJs(`document.querySelector('article a')?.textContent.trim()`);
    await click('article button[aria-pressed]');
    await sleep(300);
    const bookmarked = await evalJs(`({ pressed: document.querySelector('article button[aria-pressed]')?.getAttribute('aria-pressed'), badge: [...document.querySelectorAll('.navbar-bookmark-count')].filter(b => b.getClientRects().length).map(b => ({ text: b.textContent.trim(), hidden: b.classList.contains('hidden') })), stored: JSON.parse(localStorage.getItem('devfreebooks-bookmarks') || '[]').map(b => ({ title: b.title, slug: b.categorySlug })) })`);
    const visibleBadge = bookmarked.badge.find((b) => !b.hidden);
    check('Bookmarking updates card, navbar badge and storage', bookmarked.pressed === 'true' && visibleBadge?.text === '1' && bookmarked.stored.length === 1 && bookmarked.stored[0].title === firstBookTitle && Boolean(bookmarked.stored[0].slug), JSON.stringify({ badge: visibleBadge, slug: bookmarked.stored[0]?.slug }));

    // Theme persists across navigation (ClientRouter)
    await click('a[href="/courses"]');
    await waitFor(`location.pathname === '/courses' && document.querySelectorAll('article').length > 0`, 'client navigation to courses');
    await sleep(500);
    check('Client-side navigation keeps theme, badge and catalog mounted', await evalJs(`document.documentElement.classList.contains('light') && [...document.querySelectorAll('.navbar-bookmark-count')].some(b => b.getClientRects().length && b.textContent.trim() === '1') && document.querySelectorAll('article').length === 24`));

    // ---------------------------------------------------------
    // 3. Reading list (online then offline)
    // ---------------------------------------------------------
    console.log('\nReading list & offline support');
    await goto(`${base}/reading-list/`, `document.querySelector('h1')`);
    await waitFor(`document.querySelectorAll('article').length === 1`, 'saved bookmark card');
    const listState = await evalJs(`({ title: document.querySelector('article a')?.textContent.trim(), badge: [...document.querySelectorAll('.navbar-bookmark-count')].find(b => b.getClientRects().length)?.textContent.trim() })`);
    check('Reading list renders the saved item', listState.title === firstBookTitle && listState.badge === '1', listState.title?.slice(0, 40));

    // Two-step clear: cancel first, then ensure item still exists
    await clickText('Clear all');
    await waitFor(`[...document.querySelectorAll('button')].some(b => b.textContent.includes('Confirm clear'))`, 'confirm clear state');
    await clickText('Cancel');
    await sleep(150);
    check('Clear all asks for confirmation and can be cancelled', await evalJs(`document.querySelectorAll('article').length === 1 && ![...document.querySelectorAll('button')].some(b => b.textContent.includes('Confirm clear'))`));

    // Wait for service worker to be controlling + offline reload
    await evalJs(`navigator.serviceWorker.ready.then(() => true)`);
    await sleep(800);
    const swControlled = await evalJs(`Boolean(navigator.serviceWorker.controller)`);
    check('Service worker controls the page', swControlled);
    await cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    const errorsBeforeOffline = cdp.errors.length;
    const offlineLoaded = cdp.waitForEvent('Page.loadEventFired', 12000);
    await cdp.send('Page.reload', { ignoreCache: false });
    await offlineLoaded;
    await waitFor(`document.querySelector('h1')?.textContent.includes('Reading') && document.querySelectorAll('article').length === 1`, 'offline reading list reload', 12000);
    const offlineState = await evalJs(`({ title: document.title, first: document.querySelector('article a')?.textContent.trim(), cards: document.querySelectorAll('article').length, bg: getComputedStyle(document.documentElement).backgroundColor })`);
    check('Reading list reloads offline from the service worker cache', offlineState.cards === 1 && offlineState.first === firstBookTitle, offlineState.title);
    await goto(`${base}/books/`, `document.querySelectorAll('article').length >= 24`);
    check('Books page also loads offline from cache', await evalJs(`document.querySelectorAll('article').length === 24 && document.querySelector('h1')?.textContent.includes('Books')`));
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    // Offline network attempts legitimately log net::ERR_INTERNET_DISCONNECTED; ignore those.
    cdp.errors.splice(errorsBeforeOffline, cdp.errors.length - errorsBeforeOffline, ...cdp.errors.slice(errorsBeforeOffline).filter((e) => !/ERR_INTERNET_DISCONNECTED|Failed to load resource: net::ERR_INTERNET_DISCONNECTED/i.test(e)));
    await sleep(300);

    // ---------------------------------------------------------
    // 4. Category page
    // ---------------------------------------------------------
    console.log('\nCategory pages');
    await goto(`${base}/category/javascript/`, `document.querySelectorAll('article').length >= 24`);
    const categoryState = await evalJs(`({ h1: document.querySelector('h1')?.textContent.trim(), cards: document.querySelectorAll('article').length, count: [...document.querySelectorAll('[aria-live="polite"]')].map(e => e.textContent.trim()).find(t => t.includes('Showing')), jsonld: [...document.querySelectorAll('script[type="application/ld+json"]')].map(s => s.textContent).join('').includes('BreadcrumbList'), canonical: document.querySelector('link[rel="canonical"]')?.href })`);
    check('Category page renders with breadcrumb JSON-LD and canonical', categoryState.h1 === 'JavaScript' && categoryState.cards === 24 && categoryState.jsonld && /\/category\/javascript\/$/.test(categoryState.canonical || ''), JSON.stringify({ count: categoryState.count, canonical: categoryState.canonical }));
    await clickText('Load more', false);
    await waitFor(`document.querySelectorAll('article').length === 48`, 'category load more', 12000);
    await setSelect('select[aria-label="Filter by language"]', 'English');
    await waitFor(`location.search.includes('lang=English')`, 'category language URL');
    await sleep(300);
    const categoryFiltered = await evalJs(`({ cards: document.querySelectorAll('article').length, count: [...document.querySelectorAll('[aria-live="polite"]')].map(e => e.textContent.trim()).find(t => t.includes('Showing')), url: location.search })`);
    check('Category page language filter groups English editions from its own bundle', categoryFiltered.cards > 0 && categoryFiltered.cards <= 48 && categoryFiltered.url.includes('lang=English'), categoryFiltered.count);

    // ---------------------------------------------------------
    // 4b. Language pages
    // ---------------------------------------------------------
    console.log('\nLanguage pages');
    await goto(`${base}/languages/`, `document.querySelectorAll('main a[href^="/language/"]').length >= 50`);
    const languagesIndex = await evalJs(`({ cards: document.querySelectorAll('main a[href^="/language/"]').length, hasSpanish: !!document.querySelector('main a[href="/language/spanish"]'), first: document.querySelector('main a[href^="/language/"] h2')?.textContent.trim() })`);
    check('Languages index lists every language', languagesIndex.cards >= 50 && languagesIndex.hasSpanish, `${languagesIndex.cards} languages · first: ${languagesIndex.first}`);
    await goto(`${base}/language/spanish/`, `document.querySelectorAll('article').length >= 24`);
    const spanish = await evalJs(`({ h1: document.querySelector('h1')?.textContent.replace(/\\s+/g, ' ').trim(), cards: document.querySelectorAll('article').length, count: [...document.querySelectorAll('[aria-live="polite"]')].map(e => e.textContent.trim()).find(t => t.includes('Showing')), hasLangSelect: !!document.querySelector('select[aria-label="Filter by language"]'), canonical: document.querySelector('link[rel="canonical"]')?.href })`);
    check('Language page renders its own bundle without a language dropdown', spanish.h1?.includes('Spanish') && spanish.cards === 24 && /Showing 24 of \d+/.test(spanish.count || '') && !spanish.hasLangSelect && /\/language\/spanish\/$/.test(spanish.canonical || ''), `${spanish.count} · ${spanish.canonical}`);

    // ---------------------------------------------------------
    // 5. Mobile 320px
    // ---------------------------------------------------------
    console.log('\nMobile layout (320px)');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 720, deviceScaleFactor: 2, mobile: true });
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await goto(`${base}/books/`, `document.querySelectorAll('article').length >= 24`);
    const mobileState = await evalJs(`({ scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth, cards: document.querySelectorAll('article').length, headerH: Math.round(document.querySelector('header').getBoundingClientRect().height), toolbarPos: getComputedStyle(document.querySelector('.catalog-toolbar')).position, brand: document.querySelector('header a')?.getBoundingClientRect().width })`);
    check('320px layout has no horizontal overflow', mobileState.scrollW <= mobileState.innerW && mobileState.cards === 24, JSON.stringify({ scrollW: mobileState.scrollW, innerW: mobileState.innerW }));
    check('Mobile toolbar is in flow (not sticky) and header fits', mobileState.toolbarPos === 'static' && mobileState.headerH <= 120, `${mobileState.headerH}px header`);
    await click('#nav-search-trigger');
    await waitFor(`document.querySelector('[role="dialog"]')`, 'mobile search dialog');
    const mobileModal = await evalJs(`(() => { const r = document.querySelector('[role="dialog"]').getBoundingClientRect(); return { width: Math.round(r.width), left: Math.round(r.left), right: Math.round(r.right), vw: innerWidth }; })()`);
    check('Search modal fits the 320px viewport', mobileModal.left >= 0 && mobileModal.right <= mobileModal.vw && mobileModal.width <= mobileModal.vw, JSON.stringify(mobileModal));
    await key('Escape', 'Escape');

    // ---------------------------------------------------------
    // Summary
    // ---------------------------------------------------------
    const realErrors = cdp.errors.filter((e) => !/favicon|Failed to load resource: the server responded with a status of 404/i.test(e));
    check('No unexpected console or runtime errors', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));

    console.log(`\n${failed === 0 ? '\x1b[32m' : '\x1b[31m'}${results.length - failed}/${results.length} browser checks passed\x1b[0m`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    cleanup();
  }
}

main().catch((err) => {
  console.error('\x1b[31mE2E run failed:\x1b[0m', err.stack || err.message);
  process.exit(1);
});
