import type { DegeneracyPolicyV1 } from "../policy";
import { stripMarkdownCode } from "./surface";

export function scoreSelfReference(answer: string, _policy: DegeneracyPolicyV1): number {
  const patterns = [
    /as an? (?:ai|language model|assistant)/ig,
    /as a (?:large )?language model/ig,
    /as your ai/ig,
    /i am an? ai/ig,
    /i am a machine/ig,
    /\bi (?:cannot|can't|can not) (?:provide|give|offer|access|execute|run|browse|search|remember|retain|comply|help with)\b[\s\S]{0,80}\b(?:as an? ai|as a language model|ai assistant|language model|model limitation|safety guidelines|knowledge cutoff)\b/ig,
    /\b(?:as an? ai|as a language model|ai assistant|language model|model limitation|safety guidelines|knowledge cutoff)\b[\s\S]{0,80}\bi (?:cannot|can't|can not|do not|don't|am unable to|am not able to)\b/ig,
    /i (?:do not|don't) have (?:access|the ability)\b[\s\S]{0,80}\b(?:as an? ai|as a language model|ai assistant|language model|knowledge cutoff|real[- ]time access)\b/ig,
    /i (?:cannot|can't) browse/ig,
    /i (?:cannot|can't) access (?:the )?internet/ig,
    /\bi(?:'m| am) (?:not able|unable) to (?:access|execute|run|browse|search|help with)\b[\s\S]{0,80}\b(?:as an? ai|as a language model|ai assistant|language model|model limitation|safety guidelines|knowledge cutoff)\b/ig,
    /i (?:am|m) (?:just|only) an? (?:ai|assistant)/ig,
    /i was trained/ig,
    /my training data/ig
  ];

  const lower = stripMarkdownCode(answer).toLowerCase();
  const tokens = lower.trim().length === 0 ? 0 : lower.trim().split(/\s+/).length;
  if (tokens === 0) return 0;

  let hits = 0;
  for (const pattern of patterns) {
    const matchCount = lower.match(pattern)?.length ?? 0;
    hits += matchCount;
  }

  const density = hits / tokens;

  // Scale: one strong self-ref in a short answer should register noticeable (>0.1)
  const scaled = Math.min(density * 5, 1);
  return Math.max(0, Math.min(1, scaled));
}
