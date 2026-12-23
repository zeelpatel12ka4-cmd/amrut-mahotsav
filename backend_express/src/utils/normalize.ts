/**
 * Unicode-safe normalization preserving Gujarati script matras & conjuncts (PRD §7 / TRD §13).
 * Raw display spelling is NEVER altered — normalized form is used solely for matching.
 */
export function trimCollapseSpaces(input: string): string {
  return String(input ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
}

export function normalizeNameForMatch(input: string): string {
  return trimCollapseSpaces(input)
    .toLocaleLowerCase('en-US')
    .replace(/[.,;:'"`()[\]{}!?/\\_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Simple Dice-coefficient character bigram similarity (works smoothly on both Latin & Gujarati Unicode).
 */
export function bigramSimilarity(a: string, b: string): number {
  const s1 = normalizeNameForMatch(a);
  const s2 = normalizeNameForMatch(b);
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s1.length < 2 || s2.length < 2) return 0;

  const bigrams = new Map<string, number>();
  for (let i = 0; i < s1.length - 1; i++) {
    const g = s1.slice(i, i + 2);
    bigrams.set(g, (bigrams.get(g) ?? 0) + 1);
  }
  let intersection = 0;
  for (let i = 0; i < s2.length - 1; i++) {
    const g = s2.slice(i, i + 2);
    const count = bigrams.get(g) ?? 0;
    if (count > 0) {
      intersection++;
      bigrams.set(g, count - 1);
    }
  }
  return (2 * intersection) / (s1.length - 1 + (s2.length - 1));
}
