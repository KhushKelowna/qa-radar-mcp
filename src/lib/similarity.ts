/**
 * Duplicate bug ranking (REQ-DUP-002 to 004): TF-IDF weighted cosine similarity over words and
 * pairs of adjacent words. Runs locally, so it is free, fast and explainable.
 */

export interface Bug {
  id: string;
  title: string;
  body: string | null;
  state: "open" | "closed";
  url: string | null;
  /** Where the bug came from, for example owner/name or the demo file. */
  source: string;
}

export type Verdict = "likely duplicate" | "related";

export interface Match {
  bug: Bug;
  score: number;
  verdict: Verdict;
  sharedTerms: string[];
}

/** Calibrated on the labelled evaluation set in data/demo-eval.json (REQ-DUP-010). */
export const LIKELY_DUPLICATE = 0.3;
export const RELATED = 0.15;
const MAX_SHARED_TERMS = 5;

const STOPWORDS = new Set(
  (
    "about above after again against all also am an and any are as at be because been before being below " +
    "between both but by can could did do does doing down during each few for from further had has have " +
    "having he her here hers him his how if in into is it its itself just me more most my no nor not of off " +
    "on once only or other our ours out over own same she should so some such than that the their theirs " +
    "them then there these they this those through to too under until up very was we were what when where " +
    "which while who whom why will with would you your yours instead even still usually sometimes"
  ).split(" "),
);

/** A light suffix stemmer, so "codes", "uploading" and "loaded" match "code", "upload" and "load". */
export function stem(word: string): string {
  for (const suffix of ["ing", "ed", "es", "s"]) {
    if (word.endsWith(suffix) && word.length - suffix.length >= 4 && !/(ss|us|is)$/.test(word)) {
      return word.slice(0, -suffix.length);
    }
  }
  return word;
}

function surfaceWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/\d+/g, "0")
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 0 && !STOPWORDS.has(word) && !/^[a-z]$/.test(word));
}

/** Lowercase stemmed words with digits replaced by 0, common words and single letters dropped. */
export function words(text: string): string[] {
  return surfaceWords(text).map(stem);
}

function withPairs(list: readonly string[]): string[] {
  return [...list, ...list.slice(1).map((word, index) => `${list[index]} ${word}`)];
}

/** Words plus pairs of adjacent words. */
export function terms(text: string): string[] {
  return withPairs(words(text));
}

/** Each term of the text with the words as written, so shared terms read naturally (REQ-DUP-004). */
function displayNames(text: string): Map<string, string> {
  const names = new Map<string, string>();
  const stemmed = terms(text);
  const written = withPairs(surfaceWords(text));
  stemmed.forEach((term, index) => {
    if (!names.has(term)) names.set(term, written[index] ?? term);
  });
  return names;
}

export function verdictFor(score: number): Verdict | null {
  if (score >= LIKELY_DUPLICATE) return "likely duplicate";
  if (score >= RELATED) return "related";
  return null;
}

type Vector = Map<string, number>;

export interface Index {
  bugs: Bug[];
  idf: (term: string) => number;
  vectors: Vector[];
}

function counts(list: readonly string[]): Map<string, number> {
  const result = new Map<string, number>();
  for (const term of list) result.set(term, (result.get(term) ?? 0) + 1);
  return result;
}

function bugTerms(bug: Bug): string[] {
  const title = terms(bug.title);
  return [...title, ...title, ...terms(bug.body ?? "")];
}

function weigh(termCounts: Map<string, number>, idf: (term: string) => number): Vector {
  const vector: Vector = new Map();
  for (const [term, count] of termCounts) vector.set(term, (1 + Math.log(count)) * idf(term));
  return vector;
}

function norm(vector: Vector): number {
  let sum = 0;
  for (const value of vector.values()) sum += value * value;
  return Math.sqrt(sum);
}

export function buildIndex(bugs: readonly Bug[]): Index {
  const termCounts = bugs.map((bug) => counts(bugTerms(bug)));
  const documentFrequency = new Map<string, number>();
  for (const bugCounts of termCounts) {
    for (const term of bugCounts.keys()) documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
  }
  const total = bugs.length;
  const idf = (term: string) => Math.log((total + 1) / ((documentFrequency.get(term) ?? 0) + 1)) + 1;
  return { bugs: [...bugs], idf, vectors: termCounts.map((bugCounts) => weigh(bugCounts, idf)) };
}

export interface Scored {
  bug: Bug;
  score: number;
  sharedTerms: string[];
}

/** Similarity of the text to every bug, highest first, with no threshold. */
export function scoreAll(index: Index, text: string): Scored[] {
  const query = weigh(counts(terms(text)), index.idf);
  const queryNorm = norm(query);
  if (queryNorm === 0) return [];
  const names = displayNames(text);

  const scored: Scored[] = [];
  index.vectors.forEach((vector, position) => {
    const bugNorm = norm(vector);
    const bug = index.bugs[position];
    if (bugNorm === 0 || !bug) return;
    const contributions: [string, number][] = [];
    let dot = 0;
    for (const [term, weight] of query) {
      const other = vector.get(term);
      if (other === undefined) continue;
      dot += weight * other;
      contributions.push([term, weight * other]);
    }
    contributions.sort((a, b) => b[1] - a[1]);
    scored.push({
      bug,
      score: Math.min(1, dot / (queryNorm * bugNorm)),
      sharedTerms: contributions.slice(0, MAX_SHARED_TERMS).map(([term]) => names.get(term) ?? term),
    });
  });
  return scored.sort((a, b) => b.score - a.score);
}

export function rankSimilar(index: Index, text: string, limit: number): Match[] {
  const matches: Match[] = [];
  for (const scored of scoreAll(index, text)) {
    const verdict = verdictFor(scored.score);
    if (verdict) matches.push({ ...scored, verdict });
  }
  return matches.slice(0, limit);
}
