import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { packCatalog } from '../src/utils/catalogData.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

export const LANGUAGE_NAMES = {
  en: 'English',
  langs: 'English (By Language)',
  subjects: 'English (By Subject)',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  it: 'Italian',
  pt_BR: 'Portuguese (Brazil)',
  pt_PT: 'Portuguese (Portugal)',
  ja: 'Japanese',
  zh: 'Chinese (Simplified)',
  zh_TW: 'Chinese (Traditional)',
  ru: 'Russian',
  hi: 'Hindi',
  ar: 'Arabic',
  id: 'Indonesian',
  tr: 'Turkish',
  vi: 'Vietnamese',
  ko: 'Korean',
  pl: 'Polish',
  nl: 'Dutch',
  uk: 'Ukrainian',
  fa_IR: 'Persian',
  fa: 'Persian',
  he: 'Hebrew',
  el: 'Greek',
  ro: 'Romanian',
  hu: 'Hungarian',
  cs: 'Czech',
  sk: 'Slovak',
  bg: 'Bulgarian',
  bn: 'Bengali',
  ca: 'Catalan',
  fi: 'Finnish',
  sv: 'Swedish',
  no: 'Norwegian',
  da: 'Danish',
  ta: 'Tamil',
  te: 'Telugu',
  ml: 'Malayalam',
  mr: 'Marathi',
  ur: 'Urdu',
  th: 'Thai',
  az: 'Azerbaijani',
  et: 'Estonian',
  hy: 'Armenian',
  ka: 'Georgian',
  km: 'Khmer',
  kn: 'Kannada',
  lv: 'Latvian',
  lt: 'Lithuanian',
  mk: 'Macedonian',
  mn: 'Mongolian',
  ne: 'Nepali',
  sr: 'Serbian',
  si: 'Sinhala',
  sl: 'Slovenian',
  sq: 'Albanian',
  sw: 'Swahili',
  uz: 'Uzbek',
  my: 'Burmese',
  kk: 'Kazakh',
  pa: 'Punjabi',
};

const EM_DASH_OR_HYPHEN = /^\s*[-–—]\s*/;

const EMOJI_SHORTCODES = {
  brazil: '🇧🇷',
  es: '🇪🇸',
  us: '🇺🇸',
  gb: '🇬🇧',
  uk: '🇬🇧',
  fr: '🇫🇷',
  de: '🇩🇪',
  in: '🇮🇳',
  jp: '🇯🇵',
  kr: '🇰🇷',
  cn: '🇨🇳',
  ru: '🇷🇺',
  it: '🇮🇹',
  pt: '🇵🇹',
  mx: '🇲🇽',
  ar: '🇦🇷',
};

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rlm: '',
  lrm: '',
  zwnj: '',
  zwj: '',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  laquo: '«',
  raquo: '»',
  copy: '©',
  reg: '®',
  trade: '™',
  times: '×',
  middot: '·',
  bull: '•',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
};

const SKIPPED_CATEGORIES = new Set([
  'index',
  'license',
  'code of conduct',
  'contributing',
  'all',
  'by programming language',
  'by subject',
  'table of contents',
  'contents',
  'translations',
  'other languages',
  'see also',
  'related',
]);

const FORMAT_PATTERNS = [
  ['PDF', /\bPDFS?\b/i],
  ['EPUB', /\bE-?PUB\b|\bEBPUB\b/i],
  ['HTML', /\bHTML5?\b/i],
  ['KINDLE', /\bKINDLE\b|\bMOBI\b|\bAZW3\b/i],
  ['IPYNB', /\bIPYNB\b|\bJUPYTER(?:\s+(?:NOTE)?BOOKS?)?\b/i],
  ['VIDEO', /\bVIDEO(?:S|CAST)?\b|\bYOUTUBE\b/i],
  ['ODT', /\bODT\b/i],
  ['DOCX', /\bDOCX?\b/i],
  ['PPTX', /\bPPTX?\b/i],
  ['MARKDOWN', /\bMARKDOWN\b/i],
];

const FORMAT_KEYWORD_RE = new RegExp(FORMAT_PATTERNS.map(([, pattern]) => pattern.source).join('|'), 'i');

/** Decode the handful of HTML named/numeric entities that appear in the upstream markdown lists. */
export function decodeEntities(text) {
  return String(text ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (match, code) => {
    if (code[0] === '#') {
      const isHex = code[1].toLowerCase() === 'x';
      const num = parseInt(isHex ? code.slice(2) : code.slice(1), isHex ? 16 : 10);
      if (Number.isFinite(num) && num > 0 && num <= 0x10ffff) {
        try {
          return String.fromCodePoint(num);
        } catch {
          return '';
        }
      }
      return '';
    }
    const named = NAMED_ENTITIES[code.toLowerCase()];
    return named !== undefined ? named : match;
  });
}

function stripMarkdownLinks(text) {
  let out = text;
  for (let pass = 0; pass < 5; pass++) {
    const next = out.replace(/!?\[([^\[\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, '$1');
    if (next === out) break;
    out = next;
  }
  return out.replace(/<((?:https?:\/\/|mailto:)[^>]+)>/gi, '$1');
}

/**
 * Cleans titles, headings and note fragments:
 * HTML entities, bidi marks, emoji shortcodes, markdown links, escapes and tags.
 */
export function cleanText(text) {
  let out = decodeEntities(String(text ?? ''));
  out = out.replace(/<br\s*\/?>/gi, ' ');
  out = out.replace(/<\/?(?:a|b|i|em|strong|code|span|kbd|sub|sup|small|img)\b[^>]*>/gi, '');
  out = stripMarkdownLinks(out);
  out = out.replace(/:[a-z][a-z0-9_+-]{1,}:/gi, (match) => {
    const key = match.slice(1, -1).toLowerCase();
    return key in EMOJI_SHORTCODES ? EMOJI_SHORTCODES[key] : '';
  });
  out = out.replace(/\\([\\`*_{}\[\]()#+\-.!|~><&$%@:;?'"=/])/g, '$1');
  out = out.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '');
  return out.replace(/\s+/g, ' ').trim();
}

/** Deterministic short hash used for stable resource IDs across builds. */
export function stableHash(value) {
  let hash = 0x811c9dc5;
  const str = String(value ?? '');
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Extracts `{ title, url, rest }` from a markdown list item.
 * Handles balanced parentheses inside URLs and brackets inside titles.
 */
export function extractMarkdownLink(line) {
  const prefix = /^\s*[*+-]\s+\[/.exec(line);
  if (!prefix) return null;

  let i = prefix[0].length;
  let depth = 1;
  let titleEnd = -1;
  while (i < line.length) {
    const ch = line[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) {
        titleEnd = i;
        break;
      }
    }
    i++;
  }
  if (titleEnd < 0 || line[titleEnd + 1] !== '(') return null;

  let j = titleEnd + 2;
  let parenDepth = 1;
  let urlEnd = -1;
  while (j < line.length) {
    const ch = line[j];
    if (ch === '\\') {
      j += 2;
      continue;
    }
    if (ch === '(') parenDepth++;
    else if (ch === ')') {
      parenDepth--;
      if (parenDepth === 0) {
        urlEnd = j;
        break;
      }
    }
    j++;
  }
  if (urlEnd < 0) return null;

  return {
    title: line.slice(prefix[0].length, titleEnd),
    url: line.slice(titleEnd + 2, urlEnd).trim(),
    rest: line.slice(urlEnd + 1),
  };
}

/** Validates and normalizes resource URLs; returns '' for non-http(s) / relative links. */
export function normalizeUrl(raw) {
  let url = String(raw ?? '').trim();
  if (!url) return '';
  if (url.startsWith('<') && url.endsWith('>')) url = url.slice(1, -1).trim();
  if (url.startsWith('#')) return '';
  if (/\.md$/i.test(url) && !/^[a-z][a-z0-9+.-]*:/i.test(url)) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) {
    if (/^[\w.-]+\.[a-z]{2,}(?:[\/?#]|$)/i.test(url)) url = `https://${url}`;
    else return '';
  }
  if (!/^https?:\/\//i.test(url)) return '';
  return url;
}

/** Extracts canonical formats from the trailing notes of a list entry, with URL heuristics as fallback. */
export function extractFormats(rest, url = '', dirName = '') {
  const cleaned = cleanText(rest);
  const groups = [];
  const groupRe = /\(([^()]*)\)|\[([^\[\]]*)\]/g;
  let match;
  while ((match = groupRe.exec(cleaned))) groups.push(match[1] ?? match[2] ?? '');
  const groupText = groups.join(' | ');

  const formats = [];
  for (const [name, pattern] of FORMAT_PATTERNS) {
    if (pattern.test(groupText)) formats.push(name);
  }

  if (formats.length === 0) {
    const lowerUrl = String(url || '').toLowerCase();
    if (/\.pdf(?:$|[?#])/.test(lowerUrl)) formats.push('PDF');
    else if (/(?:youtube\.com|youtu\.be|vimeo\.com)/.test(lowerUrl) || dirName === 'casts') formats.push('VIDEO');
    else formats.push('WEB');
  }
  return formats;
}

/** Cleans the author fragment: drops format/status parentheses, markdown noise and dangling punctuation. */
export function cleanAuthorText(rest) {
  let out = cleanText(rest).replace(EM_DASH_OR_HYPHEN, '');
  out = out.replace(/[*`]/g, '');

  // Author parentheses/brackets in the upstream list are always notes (formats, archive flags, mirrors).
  for (let pass = 0; pass < 3; pass++) {
    const next = out.replace(/\(([^()]*)\)|\[([^\[\]]*)\]/g, '');
    if (next === out) break;
    out = next;
  }

  out = out
    .replace(/\s*[\(\[][^()\[\]]*$/, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+,/g, ',')
    .replace(/,\s*,/g, ',')
    .replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g, '')
    .trim();
  return out;
}

/** Determines the ISO-ish language code from a source filename. */
export function detectLanguageCode(filename) {
  const name = filename.replace(/\.md$/i, '');
  if (name.endsWith('langs')) return 'langs';
  if (name.endsWith('subjects')) return 'subjects';
  const parts = name.split('-');
  const candidate = parts[parts.length - 1];
  if (parts.length >= 2 && candidate.length <= 6 && LANGUAGE_NAMES[candidate]) return candidate;
  return 'en';
}

/** Parses markdown content into raw catalog items (before cross-file canonicalization). */
export function parseMarkdownContent(content, { dirName = 'books', langCode = 'en', filename = '' } = {}) {
  const langName = LANGUAGE_NAMES[langCode] || langCode;
  const lines = String(content ?? '').split('\n');
  let categoryH2 = '';
  let categoryH3 = '';
  let categoryH4 = '';
  const items = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#### ')) {
      categoryH4 = cleanText(line.slice(5));
      continue;
    }
    if (line.startsWith('### ')) {
      categoryH3 = cleanText(line.slice(4));
      categoryH4 = '';
      continue;
    }
    if (line.startsWith('## ')) {
      categoryH2 = cleanText(line.slice(3));
      categoryH3 = '';
      categoryH4 = '';
      continue;
    }
    if (line.startsWith('# ')) continue;

    if (!/^\s*[*+-]\s+\[/.test(rawLine)) continue;

    const link = extractMarkdownLink(rawLine);
    if (!link) continue;

    const url = normalizeUrl(link.url);
    if (!url) continue;

    const title = cleanText(link.title);
    if (!title) continue;

    const rawCategory = categoryH3 || categoryH2 || 'General';
    const categoryKey = rawCategory.toLowerCase();
    if (!rawCategory || SKIPPED_CATEGORIES.has(categoryKey)) continue;

    const formats = extractFormats(link.rest, url, dirName);
    const authors = cleanAuthorText(link.rest) || 'Community Contributed';
    const subcategory = cleanText(categoryH4);

    items.push({
      id: `${dirName}-${langCode}-${stableHash(`${url.toLowerCase()}|${title.toLowerCase()}`)}`,
      title,
      url,
      type: dirName,
      lang: langCode,
      langName,
      category: rawCategory,
      subcategory: subcategory || undefined,
      authors,
      formats,
    });
  }

  return items;
}

export function parseMarkdownFile(filePath) {
  const filename = path.basename(filePath);
  const dirName = path.basename(path.dirname(filePath));
  const langCode = detectLanguageCode(filename);
  const content = fs.readFileSync(filePath, 'utf-8');
  return parseMarkdownContent(content, { dirName, langCode, filename });
}

/** URL-safe slug for a category name, preserving non-Latin scripts. */
export function slugifyCategory(name) {
  const normalized = String(name ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\+\+/g, ' plusplus ')
    .replace(/#/g, ' sharp ')
    .replace(/&/g, ' and ')
    .replace(/@/g, ' at ')
    .replace(/['’]/g, '');

  const words = normalized.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  return words.join('-') || 'topic';
}

/** Preferred display spelling for categories that upstream lists with inconsistent casing. */
const CATEGORY_CANONICAL_OVERRIDES = {
  'computer architecture': 'Computer Architecture',
  'sed': 'sed',
  'springboot': 'Spring Boot',
  'cuda': 'CUDA',
  'iot': 'IoT',
  'ajax': 'AJAX',
};

/** Picks a canonical display spelling for categories that only differ by case/entities. */
function buildCanonicalCategoryMap(items) {
  const variants = new Map();
  for (const item of items) {
    const key = item.category.toLowerCase();
    if (!variants.has(key)) variants.set(key, new Map());
    const counts = variants.get(key);
    counts.set(item.category, (counts.get(item.category) || 0) + 1);
  }

  const canonical = new Map();
  for (const [key, counts] of variants) {
    if (CATEGORY_CANONICAL_OVERRIDES[key]) {
      canonical.set(key, CATEGORY_CANONICAL_OVERRIDES[key]);
      continue;
    }
    const sorted = [...counts.entries()].sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      const aMixed = /[a-z]/.test(a[0]) && /[A-Z]/.test(a[0]) ? 0 : 1;
      const bMixed = /[a-z]/.test(b[0]) && /[A-Z]/.test(b[0]) ? 0 : 1;
      if (aMixed !== bMixed) return aMixed - bMixed;
      return a[0].localeCompare(b[0]);
    });
    canonical.set(key, sorted[0][0]);
  }
  return canonical;
}

export function processAll() {
  const dirs = ['books', 'courses', 'casts', 'more'];
  let catalog = [];

  dirs.forEach((dir) => {
    const dirPath = path.join(rootDir, dir);
    if (!fs.existsSync(dirPath)) return;
    const files = fs.readdirSync(dirPath).filter((f) => f.endsWith('.md')).sort();
    files.forEach((file) => {
      catalog.push(...parseMarkdownFile(path.join(dirPath, file)));
    });
  });

  // Canonicalize case-variant categories (JavaScript / Javascript, PHP / Php, ...)
  const canonicalCategories = buildCanonicalCategoryMap(catalog);
  catalog.forEach((item) => {
    item.category = canonicalCategories.get(item.category.toLowerCase()) || item.category;
  });

  // Deduplicate identical title + URL entries; guarantee unique IDs even on hash collisions
  const uniqueCatalog = [];
  const seen = new Set();
  const usedIds = new Set();
  for (const item of catalog) {
    const key = `${item.url.toLowerCase()}|${item.title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (usedIds.has(item.id)) {
      let suffix = 2;
      let candidate = `${item.id}-${suffix}`;
      while (usedIds.has(candidate)) candidate = `${item.id}-${++suffix}`;
      item.id = candidate;
    }
    usedIds.add(item.id);
    uniqueCatalog.push(item);
  }

  // Stable, collision-free category slug map
  const categoryCounts = {};
  for (const item of uniqueCatalog) {
    categoryCounts[item.category] = (categoryCounts[item.category] || 0) + 1;
  }
  const categoryNames = Object.keys(categoryCounts).sort((a, b) => a.localeCompare(b));
  const categorySlugs = {};
  const usedSlugs = new Set();
  for (const name of categoryNames) {
    let slug = slugifyCategory(name);
    let candidate = slug;
    let suffix = 2;
    while (usedSlugs.has(candidate)) candidate = `${slug}-${suffix++}`;
    usedSlugs.add(candidate);
    categorySlugs[name] = candidate;
  }
  for (const item of uniqueCatalog) {
    item.categorySlug = categorySlugs[item.category];
  }

  // Aggregate stats
  const typeCounts = {};
  const langCounts = {};
  const formatCounts = {};
  for (const item of uniqueCatalog) {
    typeCounts[item.type] = (typeCounts[item.type] || 0) + 1;

    langCounts[item.lang] = langCounts[item.lang] || { code: item.lang, name: item.langName, count: 0 };
    langCounts[item.lang].count += 1;

    for (const f of item.formats) formatCounts[f] = (formatCounts[f] || 0) + 1;
  }

  const sortedCategories = Object.entries(categoryCounts)
    .map(([name, count]) => ({ name, count, slug: categorySlugs[name] }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  // Group language editions under their base language (English variants share one page).
  const languageGroupName = (name) => (String(name || '').startsWith('English') ? 'English' : String(name || 'English'));
  const languageStats = new Map();
  const languageItems = new Map();
  for (const item of uniqueCatalog) {
    const group = languageGroupName(item.langName);
    if (!languageStats.has(group)) {
      languageStats.set(group, { name: group, count: 0, typeCounts: {} });
      languageItems.set(group, []);
    }
    const st = languageStats.get(group);
    st.count += 1;
    st.typeCounts[item.type] = (st.typeCounts[item.type] || 0) + 1;
    languageItems.get(group).push(item);
  }
  const usedLanguageSlugs = new Set();
  const languages = [...languageStats.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .map((st) => {
      const base = slugifyCategory(st.name);
      let slug = base;
      let suffix = 2;
      while (usedLanguageSlugs.has(slug)) slug = `${base}-${suffix++}`;
      usedLanguageSlugs.add(slug);
      return { ...st, slug };
    });

  const sortedLanguages = Object.values(langCounts).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const meta = {
    totalResources: uniqueCatalog.length,
    typeCounts,
    formatCounts,
    categoryCount: categoryNames.length,
    languageCount: languages.length,
    topCategories: sortedCategories.slice(0, 50),
    categoryCounts,
    categorySlugs,
    topLanguages: sortedLanguages,
    languages,
  };

  // Write build-time data (plain arrays)
  const dataDirSrc = path.join(rootDir, 'src', 'data');
  const dataDirPub = path.join(rootDir, 'public', 'data');
  const categoryDataDir = path.join(dataDirPub, 'categories');
  const languageDataDir = path.join(dataDirPub, 'languages');
  fs.mkdirSync(dataDirSrc, { recursive: true });
  fs.mkdirSync(dataDirPub, { recursive: true });
  fs.rmSync(categoryDataDir, { recursive: true, force: true });
  fs.mkdirSync(categoryDataDir, { recursive: true });
  fs.rmSync(languageDataDir, { recursive: true, force: true });
  fs.mkdirSync(languageDataDir, { recursive: true });

  const books = [];
  const courses = [];
  const casts = [];
  const more = [];
  for (const item of uniqueCatalog) {
    if (item.type === 'books') books.push(item);
    else if (item.type === 'courses') courses.push(item);
    else if (item.type === 'casts') casts.push(item);
    else if (item.type === 'more') more.push(item);
  }

  fs.writeFileSync(path.join(dataDirSrc, 'catalog.json'), JSON.stringify(uniqueCatalog));
  fs.writeFileSync(path.join(dataDirSrc, 'meta.json'), JSON.stringify(meta, null, 2));
  fs.writeFileSync(path.join(dataDirSrc, 'books.json'), JSON.stringify(books));
  fs.writeFileSync(path.join(dataDirSrc, 'courses.json'), JSON.stringify(courses));
  fs.writeFileSync(path.join(dataDirSrc, 'casts.json'), JSON.stringify(casts));
  fs.writeFileSync(path.join(dataDirSrc, 'more.json'), JSON.stringify(more));

  // Write client-facing packed bundles (roughly half the raw size of object rows)
  fs.writeFileSync(path.join(dataDirPub, 'books.json'), JSON.stringify(packCatalog(books)));
  fs.writeFileSync(path.join(dataDirPub, 'courses.json'), JSON.stringify(packCatalog(courses)));
  fs.writeFileSync(path.join(dataDirPub, 'casts.json'), JSON.stringify(packCatalog(casts)));
  fs.writeFileSync(path.join(dataDirPub, 'more.json'), JSON.stringify(packCatalog(more)));
  fs.writeFileSync(path.join(dataDirPub, 'catalog.json'), JSON.stringify(packCatalog(uniqueCatalog)));
  fs.writeFileSync(path.join(dataDirPub, 'search-index.json'), JSON.stringify(packCatalog(uniqueCatalog)));
  fs.writeFileSync(path.join(dataDirPub, 'meta.json'), JSON.stringify(meta));

  // Write a small per-category bundle so category pages never fetch the full catalog
  const byCategory = new Map();
  for (const item of uniqueCatalog) {
    if (!byCategory.has(item.category)) byCategory.set(item.category, []);
    byCategory.get(item.category).push(item);
  }
  for (const [category, items] of byCategory) {
    const slug = categorySlugs[category];
    fs.writeFileSync(path.join(categoryDataDir, `${slug}.json`), JSON.stringify(packCatalog(items)));
  }
  for (const language of languages) {
    fs.writeFileSync(
      path.join(languageDataDir, `${language.slug}.json`),
      JSON.stringify(packCatalog(languageItems.get(language.name) || []))
    );
  }

  console.log(`Successfully parsed ${uniqueCatalog.length} resources!`);
  console.log(`- books: ${books.length}`);
  console.log(`- courses: ${courses.length}`);
  console.log(`- casts: ${casts.length}`);
  console.log(`- more: ${more.length}`);
  console.log(`- categories: ${categoryNames.length}`);
  console.log(`- languages: ${languages.length}`);
  console.log(`Saved type, category & language bundles + search-index to public/data/ and src/data/`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  processAll();
}
