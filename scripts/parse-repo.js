import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const LANGUAGE_NAMES = {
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
  uz: 'Uzbek'
};

export function cleanText(text) {
  if (!text) return '';
  return text
    .replace(/<a\b[^>]*>(.*?)<\/a>/gi, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/\\#/g, '#')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

export function parseMarkdownFile(filePath) {
  const filename = path.basename(filePath);
  const dirName = path.basename(path.dirname(filePath)); // books, courses, casts, more

  let langCode = 'en';
  const nameWithoutExt = filename.replace(/\.md$/, '');
  const parts = nameWithoutExt.split('-');

  if (parts.length >= 2) {
    const candidate = parts[parts.length - 1];
    if (candidate.length <= 6) {
      langCode = candidate;
    }
  }

  // Handle special filenames like free-programming-books-langs.md or subjects.md
  if (nameWithoutExt.endsWith('langs')) langCode = 'langs';
  if (nameWithoutExt.endsWith('subjects')) langCode = 'subjects';

  const content = fs.readFileSync(filePath, 'utf-8');
  const lines = content.split('\n');

  let categoryH2 = '';
  let categoryH3 = '';
  let categoryH4 = '';
  const items = [];

  // Match markdown list item with link: * [Title](URL) - Author (Format)
  const linkRegex = /^\s*[\*\+\-]\s+\[([^\]]+)\]\(([^\)]+)\)(.*)/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    if (line.startsWith('## ')) {
      categoryH2 = cleanText(line.slice(3));
      categoryH3 = '';
      categoryH4 = '';
      continue;
    } else if (line.startsWith('### ')) {
      categoryH3 = cleanText(line.slice(4));
      categoryH4 = '';
      continue;
    } else if (line.startsWith('#### ')) {
      categoryH4 = cleanText(line.slice(5));
      continue;
    }

    const match = line.match(linkRegex);
    if (match) {
      const title = cleanText(match[1]);
      const url = match[2].trim();
      const rest = match[3].trim();

      // Skip internal navigation / section headers / relative markdown files
      if (url.startsWith('#') || (url.endsWith('.md') && !url.startsWith('http'))) {
        continue;
      }

      let rawCategory = categoryH3 || categoryH2 || 'General';
      rawCategory = cleanText(rawCategory);

      // Filter out table of contents headers
      const lowerCat = rawCategory.toLowerCase();
      if (
        ['index', 'license', 'code of conduct', 'contributing', 'all', 'by programming language', 'by subject'].includes(
          lowerCat
        )
      ) {
        continue;
      }

      // Parse authors & formats from rest
      let authors = '';
      let formats = [];

      if (rest.includes('-')) {
        const parts = rest.split('-');
        authors = cleanText(parts.slice(1).join('-'));
      } else if (rest) {
        authors = cleanText(rest);
      }

      // Extract formats in parentheses like (PDF, EPUB, HTML)
      const parenMatches = rest.match(/\(([^)]+)\)/g);
      if (parenMatches) {
        parenMatches.forEach((m) => {
          const inner = m.replace(/[\(\)]/g, '');
          const uppercaseInner = inner.toUpperCase();
          if (
            ['PDF', 'HTML', 'EPUB', 'AZW3', 'KINDLE', 'IPYNB', 'VIDEO', 'AUDIO', 'MP3', 'INTERACTIVE'].some((term) =>
              uppercaseInner.includes(term)
            )
          ) {
            inner.split(',').forEach((f) => {
              const fmt = f.trim().toUpperCase();
              if (fmt && !formats.includes(fmt)) {
                formats.push(fmt);
              }
            });
          }
        });
      }

      if (formats.length === 0) {
        if (url.toLowerCase().endsWith('.pdf')) {
          formats.push('PDF');
        } else if (url.includes('youtube.com') || url.includes('vimeo.com') || dirName === 'casts') {
          formats.push('VIDEO');
        } else {
          formats.push('WEB');
        }
      }

      // Format author string to clean up trailing parentheses
      authors = authors.replace(/\((PDF|HTML|EPUB|AZW3|KINDLE|IPYNB|VIDEO|AUDIO|MP3|INTERACTIVE|archived[^\)]*)\)/gi, '').trim();

      const langName = LANGUAGE_NAMES[langCode] || langCode;

      items.push({
        id: `${dirName}-${langCode}-${items.length + 1}`,
        title,
        url,
        type: dirName, // books, courses, casts, more
        lang: langCode,
        langName,
        category: rawCategory,
        subcategory: categoryH4,
        authors: authors || 'Community Contributed',
        formats
      });
    }
  }

  return items;
}

export function processAll() {
  const dirs = ['books', 'courses', 'casts', 'more'];
  let catalog = [];

  dirs.forEach((dir) => {
    const dirPath = path.join(rootDir, dir);
    if (fs.existsSync(dirPath)) {
      const files = fs.readdirSync(dirPath).filter((f) => f.endsWith('.md'));
      files.forEach((file) => {
        const fullPath = path.join(dirPath, file);
        const fileItems = parseMarkdownFile(fullPath);
        catalog.push(...fileItems);
      });
    }
  });

  // Deduplicate by URL & title combination if exact duplicates exist
  const uniqueCatalog = [];
  const seen = new Set();
  catalog.forEach((item) => {
    const key = `${item.url.toLowerCase()}|${item.title.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      uniqueCatalog.push(item);
    }
  });

  // Collect stats
  const typeCounts = {};
  const langCounts = {};
  const categoryCounts = {};
  const formatCounts = {};

  uniqueCatalog.forEach((item) => {
    typeCounts[item.type] = (typeCounts[item.type] || 0) + 1;
    
    langCounts[item.lang] = langCounts[item.lang] || { code: item.lang, name: item.langName, count: 0 };
    langCounts[item.lang].count += 1;

    categoryCounts[item.category] = (categoryCounts[item.category] || 0) + 1;

    item.formats.forEach((f) => {
      formatCounts[f] = (formatCounts[f] || 0) + 1;
    });
  });

  const sortedCategories = Object.entries(categoryCounts)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  const sortedLanguages = Object.values(langCounts).sort((a, b) => b.count - a.count);

  const meta = {
    totalResources: uniqueCatalog.length,
    typeCounts,
    topCategories: sortedCategories.slice(0, 50),
    topLanguages: sortedLanguages,
    formatCounts
  };

  // Ensure target directories exist
  const dataDirSrc = path.join(rootDir, 'src', 'data');
  const dataDirPub = path.join(rootDir, 'public', 'data');

  fs.mkdirSync(dataDirSrc, { recursive: true });
  fs.mkdirSync(dataDirPub, { recursive: true });

  // Single-pass partitioning for type bundles and search index
  const books = [];
  const courses = [];
  const casts = [];
  const more = [];
  const searchIndex = [];

  for (const item of uniqueCatalog) {
    if (item.type === 'books') {
      books.push(item);
    } else if (item.type === 'courses') {
      courses.push(item);
    } else if (item.type === 'casts') {
      casts.push(item);
    } else if (item.type === 'more') {
      more.push(item);
    }

    searchIndex.push({
      id: item.id,
      title: item.title,
      url: item.url,
      type: item.type,
      category: item.category,
      subcategory: item.subcategory,
      authors: item.authors,
      formats: item.formats,
      langName: item.langName
    });
  }

  const booksJson = JSON.stringify(books);
  const coursesJson = JSON.stringify(courses);
  const castsJson = JSON.stringify(casts);
  const moreJson = JSON.stringify(more);
  const searchIndexJson = JSON.stringify(searchIndex);

  // Write files to src/data (for SSG imports) and public/data (for client-side fetching)
  fs.writeFileSync(path.join(dataDirSrc, 'catalog.json'), JSON.stringify(uniqueCatalog, null, 2));
  fs.writeFileSync(path.join(dataDirSrc, 'meta.json'), JSON.stringify(meta, null, 2));
  fs.writeFileSync(path.join(dataDirSrc, 'books.json'), booksJson);
  fs.writeFileSync(path.join(dataDirSrc, 'courses.json'), coursesJson);
  fs.writeFileSync(path.join(dataDirSrc, 'casts.json'), castsJson);
  fs.writeFileSync(path.join(dataDirSrc, 'more.json'), moreJson);

  fs.writeFileSync(path.join(dataDirPub, 'catalog.json'), JSON.stringify(uniqueCatalog));
  fs.writeFileSync(path.join(dataDirPub, 'meta.json'), JSON.stringify(meta, null, 2));
  fs.writeFileSync(path.join(dataDirPub, 'books.json'), booksJson);
  fs.writeFileSync(path.join(dataDirPub, 'courses.json'), coursesJson);
  fs.writeFileSync(path.join(dataDirPub, 'casts.json'), castsJson);
  fs.writeFileSync(path.join(dataDirPub, 'more.json'), moreJson);
  fs.writeFileSync(path.join(dataDirPub, 'search-index.json'), searchIndexJson);

  console.log(`Successfully parsed ${uniqueCatalog.length} resources!`);
  console.log(`- books: ${books.length}`);
  console.log(`- courses: ${courses.length}`);
  console.log(`- casts: ${casts.length}`);
  console.log(`- more: ${more.length}`);
  console.log(`Saved type bundles & search-index to public/data/ and src/data/`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  processAll();
}
