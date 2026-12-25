export interface RankedCandidate<T> {
  item: T;
  score?: number;
}

/** Normalizes casing/whitespace for relevance comparisons. */
export function normalizeSearchText(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Relevance bucket for a title against a query:
 * 0 exact title, 1 title starts with the query phrase, 2 word-boundary phrase
 * match, 3 substring match, 4 no title match (matched other indexed fields).
 */
export function titleRelevanceTier(title: string, query: string): number {
  const q = normalizeSearchText(query);
  const t = normalizeSearchText(title);
  if (!q) return 4;
  if (t === q) return 0;
  if (t.startsWith(`${q} `) || t.startsWith(`${q}:`) || t.startsWith(`${q} -`) || t.startsWith(`${q} (`)) {
    return 1;
  }
  if (t.startsWith(q)) {
    const nextChar = t.charAt(q.length);
    if (!nextChar || !/[a-z0-9]/.test(nextChar)) return 1;
  }
  try {
    const boundary = new RegExp(`(?:^|[\\s\\-:/(])${escapeRegExp(q)}(?![a-z0-9])`);
    if (boundary.test(t)) return 2;
  } catch {
    /* fall through to substring checks */
  }
  if (t.includes(q)) return 3;
  return 4;
}

/**
 * Re-ranks Fuse.js matches so exact and title-prefix hits win over loose
 * fuzzy matches, while preserving Fuse score order inside each tier.
 */
export function rankSearchResults<T extends { title: string }>(
  results: Array<RankedCandidate<T>>,
  query: string
): T[] {
  const q = normalizeSearchText(query);
  if (!q) return [];
  return [...results]
    .sort((a, b) => {
      const tierDiff = titleRelevanceTier(a.item.title, q) - titleRelevanceTier(b.item.title, q);
      if (tierDiff !== 0) return tierDiff;
      const scoreDiff = (a.score ?? 1) - (b.score ?? 1);
      if (Math.abs(scoreDiff) > 0.02) return scoreDiff;
      const lengthDiff = a.item.title.length - b.item.title.length;
      if (lengthDiff !== 0) return lengthDiff;
      return a.item.title.localeCompare(b.item.title);
    })
    .map((candidate) => candidate.item);
}
