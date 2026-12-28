import type { DegeneracyPolicyV1 } from "../policy";
import { stripMarkdownCode } from "./surface";

export function scoreRedundancy(answer: string, _policy: DegeneracyPolicyV1): number {
  const surface = stripMarkdownCode(answer);
  const tokens = surface
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0)
    .map((t) => t.toLowerCase().replace(/[^\w]/g, ""))
    .filter((t) => t.length > 0);

  const total = tokens.length;
  if (total === 0) return 0;

  const types = new Set(tokens).size;
  const ttr = types / total; // 0..1

  // Redundancy increases as ttr decreases. Map ttr in [0,1] to redundancy in [1,0].
  const redundancy = 1 - ttr;

  // Slightly dampen extremely short texts so a 1-word answer isn't scored as maximal redundancy.
  const lengthFactor = total < 5 ? total / 5 : 1;

  const score = redundancy * lengthFactor;
  return Math.max(0, Math.min(1, score));
}
