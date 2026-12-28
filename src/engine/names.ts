import { POLICY } from './policy';

/**
 * Company name comparison, in two steps:
 *  1. Normalise away differences that carry no meaning (case, punctuation, accents,
 *     "Ltd" vs "Limited"). If the names are now equal, they match.
 *  2. Otherwise score the similarity, so a typo can be told apart from another company.
 */

/** Legal forms. Spelling variants map to one form; different forms stay different. */
const LEGAL_FORMS: Record<string, string> = {
  llc: 'llc', inc: 'inc', incorporated: 'inc', corp: 'corp', corporation: 'corp',
  ltd: 'ltd', limited: 'ltd', plc: 'plc', llp: 'llp', lp: 'lp', gmbh: 'gmbh', ag: 'ag', ug: 'ug', kg: 'kg',
  sa: 'sa', sas: 'sas', sarl: 'sarl', pvt: 'pvt', private: 'pvt', pte: 'pte', pty: 'pty',
};
const ABBREVIATIONS: Record<string, string> = {
  intl: 'international', svcs: 'services', svc: 'service', mfg: 'manufacturing', co: 'company', bros: 'brothers', tech: 'technologies', '&': 'and',
};

export interface ParsedName { core: string[]; form: string; key: string }

export function parseName(raw: string): ParsedName {
  const tokens = raw
    .normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/&/g, ' & ')
    .replace(/(?<=\b\p{L})\.(?=\p{L}\b)/gu, '') // L.L.C -> LLC
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}&]+/gu, ' ').trim().split(' ').filter(Boolean)
    .map((t) => ABBREVIATIONS[t] ?? t);
  const form: string[] = [];
  // Peel legal forms off the end only ("Pvt Ltd"), and never consume the whole name.
  while (tokens.length > 1 && LEGAL_FORMS[tokens[tokens.length - 1]]) form.unshift(LEGAL_FORMS[tokens.pop()!]);
  return { core: tokens, form: form.join(' '), key: [...tokens, ...form].join(' ') };
}

export function levenshtein(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}
const ratio = (a: string, b: string) => 1 - levenshtein(a, b) / Math.max(a.length, b.length, 1);

/** "pkg" for "packaging", "mgmt" for "management": same first letter, remaining letters in order. */
function abbreviates(a: string, b: string): boolean {
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  if (short.length < 2 || short.length > 5 || long.length < short.length + 3 || short[0] !== long[0]) return false;
  let at = 0;
  for (const c of long) if (c === short[at]) at++;
  return at === short.length;
}

/** Average of shared words (typo tolerant) and whole-string edit similarity. */
function similarity(a: string[], b: string[]): number {
  const pool = [...b];
  let shared = 0;
  for (const word of a) {
    const hit = pool.findIndex((other) => ratio(word, other) >= 0.8 || abbreviates(word, other));
    if (hit >= 0) { pool.splice(hit, 1); shared++; }
  }
  const words = (2 * shared) / (a.length + b.length);
  return (words + ratio(a.join(' '), b.join(' '))) / 2;
}

export interface NameComparison {
  verdict: 'exact' | 'equivalent' | 'review' | 'mismatch';
  score: number;
  explanation: string;
}

export function compareNames(a: string, b: string): NameComparison {
  const [x, y] = [parseName(a), parseName(b)];
  if (!x.key || !y.key) return { verdict: 'mismatch', score: 0, explanation: 'One of the names is empty.' };
  if (a.trim() === b.trim()) return { verdict: 'exact', score: 1, explanation: 'The names are identical.' };
  if (x.key === y.key) {
    return { verdict: 'equivalent', score: 1, explanation: 'The names differ only in case, punctuation or abbreviation.' };
  }
  const core = similarity(x.core, y.core);
  if (x.core.join(' ') === y.core.join(' ')) {
    const [f, g] = [x.form || 'none', y.form || 'none'].map((s) => s.toUpperCase());
    return { verdict: 'review', score: 0.9, explanation: `Same name but a different legal form (${f} vs ${g}), which can mean a separate legal entity.` };
  }
  const shared = x.core.filter((t) => y.core.includes(t));
  const onlyA = x.core.filter((t) => !y.core.includes(t));
  const onlyB = y.core.filter((t) => !x.core.includes(t));
  const breakdown = `Shared words: ${shared.join(', ') || 'none'}. Only in the first: ${onlyA.join(', ') || 'none'}. Only in the second: ${onlyB.join(', ') || 'none'}.`;
  // Cap below 1 so a fuzzy result can never display as a perfect match.
  const score = Math.min(core, 0.99);
  return score >= POLICY.nameReview
    ? { verdict: 'review', score, explanation: `The names are close but not the same. ${breakdown}` }
    : { verdict: 'mismatch', score, explanation: `The names point to different entities. ${breakdown}` };
}

export const percent = (score: number) => `${Math.round(score * 100)}%`;
