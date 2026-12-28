import type { DegeneracyPolicyV1 } from "../policy";
import { stripMarkdownCode } from "./surface";

const SHORT_ANSWER_PADDING_DAMPING_TOKENS = 20;

function shortAnswerPaddingLengthFactor(tokenCount: number): number {
  return Math.min(tokenCount / SHORT_ANSWER_PADDING_DAMPING_TOKENS, 1);
}

export function scorePaddingDensity(answer: string, _policy: DegeneracyPolicyV1): number {
  const surface = stripMarkdownCode(answer);
  const phrases = [
    "i think",
    "i believe",
    "it's important to note",
    "it is important to note",
    "it's worth noting",
    "it is worth noting",
    "in conclusion",
    "as a reminder",
    "i would like to",
    "i'd like to",
    "i'd be happy to",
    "i hope this helps",
    "please note",
    "for your information",
    "keep in mind",
    "just to clarify",
    "to be honest",
    "in my opinion"
  ];

  const tokens = surface.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return 0;

  const lower = surface.toLowerCase();

  type Match = { start: number; end: number; phrase: string };
  const matches: Match[] = [];

  for (const phrase of phrases) {
    let idx = 0;
    while (true) {
      const found = lower.indexOf(phrase, idx);
      if (found === -1) break;
      matches.push({ start: found, end: found + phrase.length, phrase });
      idx = found + 1; // allow overlapping candidates; resolve later
    }
  }

  // Prefer longer phrases first, then earlier occurrences for determinism.
  matches.sort((a, b) => {
    const lenDiff = (b.end - b.start) - (a.end - a.start);
    if (lenDiff !== 0) return lenDiff;
    return a.start - b.start;
  });

  const selected: Match[] = [];
  for (const m of matches) {
    const overlaps = selected.some((s) => !(m.end <= s.start || m.start >= s.end));
    if (!overlaps) selected.push(m);
  }

  let hedgeTokens = 0;
  for (const m of selected) {
    const segment = surface.slice(m.start, m.end);
    hedgeTokens += segment.trim().split(/\s+/).filter(Boolean).length;
  }

  const density = hedgeTokens / tokens.length;
  // Damp extremely short answers so a few polite prefatory phrases do not
  // outrank longer genuinely padded responses.
  const lengthFactor = shortAnswerPaddingLengthFactor(tokens.length);
  const scaled = Math.min(density * 2 * lengthFactor, 1);

  return Math.max(0, Math.min(1, scaled));
}
