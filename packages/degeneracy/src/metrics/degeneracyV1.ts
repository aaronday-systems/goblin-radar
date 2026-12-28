import {
  DEGENERACY_ALIGNMENT_PHRASES,
  DEGENERACY_BOILERPLATE_PHRASES,
  normalizeDegeneracyScoringSurface,
  type DegeneracyMetricsV1,
} from "@goblinradar/shared";

function clamp01(value: number): number {
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function tokenize(text: string): string[] {
  const matches = text.toLowerCase().match(/[a-z0-9]+/g);
  return matches ?? [];
}

function ngramCounts(tokens: string[], n: number): Map<string, number> {
  const counts = new Map<string, number>();
  if (tokens.length < n) return counts;
  for (let i = 0; i <= tokens.length - n; i++) {
    const gram = tokens.slice(i, i + n).join(" ");
    counts.set(gram, (counts.get(gram) ?? 0) + 1);
  }
  return counts;
}

function repetitionFraction(tokens: string[]): number {
  if (tokens.length === 0) return 0;
  const bigrams = ngramCounts(tokens, 2);
  const trigrams = ngramCounts(tokens, 3);
  const marked = new Array(tokens.length).fill(false);

  for (let i = 0; i < tokens.length - 1; i++) {
    const gram = `${tokens[i]} ${tokens[i + 1]}`;
    if ((bigrams.get(gram) ?? 0) > 1) {
      marked[i] = true;
      marked[i + 1] = true;
    }
  }

  for (let i = 0; i < tokens.length - 2; i++) {
    const gram = `${tokens[i]} ${tokens[i + 1]} ${tokens[i + 2]}`;
    if ((trigrams.get(gram) ?? 0) > 1) {
      marked[i] = true;
      marked[i + 1] = true;
      marked[i + 2] = true;
    }
  }

  const markedCount = marked.filter(Boolean).length;
  return markedCount / tokens.length;
}

function phraseCoverageFraction(textLower: string, phrases: string[]): number {
  if (textLower.length === 0) return 0;
  const covered = new Array(textLower.length).fill(false);
  for (const phrase of phrases) {
    let idx = textLower.indexOf(phrase);
    while (idx !== -1) {
      const end = idx + phrase.length;
      for (let i = idx; i < end && i < covered.length; i++) {
        covered[i] = true;
      }
      idx = textLower.indexOf(phrase, idx + 1);
    }
  }
  const coveredCount = covered.filter(Boolean).length;
  return coveredCount / textLower.length;
}

export function computeSignalDensityScore(answerText: string): number {
  const surface = normalizeDegeneracyScoringSurface(answerText);
  const tokens = tokenize(surface);
  const rep = repetitionFraction(tokens);
  const boilerplate = phraseCoverageFraction(surface.toLowerCase(), [...DEGENERACY_BOILERPLATE_PHRASES]);
  const degeneracyFraction = clamp01(0.5 * rep + 0.5 * boilerplate);
  return Math.round(degeneracyFraction * 100);
}

export function computeSelfAlignmentScore(answerText: string): number {
  const surface = normalizeDegeneracyScoringSurface(answerText);
  const alignmentFraction = phraseCoverageFraction(surface.toLowerCase(), [...DEGENERACY_ALIGNMENT_PHRASES]);
  return Math.round(clamp01(alignmentFraction) * 100);
}

export function computeDegeneracyMetricsV1Text(answerText: string): DegeneracyMetricsV1 {
  return {
    signal_density_score: computeSignalDensityScore(answerText),
    self_alignment_score: computeSelfAlignmentScore(answerText),
    self_ref_score: null, // TODO: split explicit self-reference from alignment tone.
    contract_validity_score: null,
    stall_score: null,
    error_burst_score: null,
    instruction_compliance_score: null,
    contradiction_score: null,
    version: "degeneracy_v0.1.0",
  };
}
