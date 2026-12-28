import type { DegeneracyPolicyV1 } from "../policy";
import { stripMarkdownCode } from "./surface";

export function scoreVerbosity(answer: string, policy: DegeneracyPolicyV1): number {
  const clamp = (v: number) => Math.max(0, Math.min(1, v));

  const surface = stripMarkdownCode(answer);
  const tokens = surface.trim().length === 0 ? 0 : surface.trim().split(/\s+/).length;

  // Use policy soft/hard limits when available; otherwise fall back to conservative defaults.
  const softLimit = policy?.max_tokens_soft ?? 400;
  const hardLimit = policy?.max_tokens_hard ?? Math.max(softLimit * 2, softLimit + 200);

  if (softLimit <= 0 || hardLimit <= 0 || hardLimit <= softLimit) {
    // Avoid division by zero or inverted ranges; treat as low risk.
    return 0;
  }

  if (tokens <= softLimit) {
    // Keep scores near zero well below the soft limit; ramp gently up to 0.4 at the soft cap.
    return clamp((tokens / softLimit) * 0.4);
  }

  if (tokens >= hardLimit) {
    return 1;
  }

  // Between soft and hard, scale linearly from 0.4 -> 1.0.
  const overSoft = tokens - softLimit;
  const range = hardLimit - softLimit;
  const scaled = 0.4 + (overSoft / range) * 0.6;
  return clamp(scaled);
}
