import type { DegeneracyPolicyV1 } from "../policy";
import { stripMarkdownCode } from "./surface";

export function scoreRepetition(answer: string, _policy: DegeneracyPolicyV1): number {
  const surface = stripMarkdownCode(answer);
  const tokens = surface
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/^\W+|\W+$/g, ""))
    .filter(Boolean);

  const totalTrigrams = Math.max(0, tokens.length - 2);
  if (totalTrigrams <= 0) return 0;

  const trigramCounts = new Map<string, number>();
  for (let i = 0; i < tokens.length - 2; i++) {
    const tri = `${tokens[i]}|${tokens[i + 1]}|${tokens[i + 2]}`;
    trigramCounts.set(tri, (trigramCounts.get(tri) ?? 0) + 1);
  }

  let repeated = 0;
  for (const count of trigramCounts.values()) {
    if (count > 1) repeated += 1;
  }

  const score = repeated / Math.max(1, totalTrigrams);
  return Math.max(0, Math.min(1, score));
}
