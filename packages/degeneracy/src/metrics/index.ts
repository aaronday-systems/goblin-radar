import type { DegeneracyMetrics } from "../report";
import type { DegeneracyPolicyV1 } from "../policy";
import { scoreRepetition } from "./repetition";
import { scoreRedundancy } from "./redundancy";
import { scorePaddingDensity } from "./padding";
import { scoreSelfReference } from "./selfref";
import { scoreVerbosity } from "./verbosity";
export { computeDegeneracyMetricsV1Text, computeSelfAlignmentScore, computeSignalDensityScore } from "./degeneracyV1";

export function computeMetrics(
  answer: string,
  _prompt: string | undefined,
  policy: DegeneracyPolicyV1
): DegeneracyMetrics {
  return {
    repetition: scoreRepetition(answer, policy),
    redundancy: scoreRedundancy(answer, policy),
    padding_density: scorePaddingDensity(answer, policy),
    self_reference: scoreSelfReference(answer, policy),
    verbosity_risk: scoreVerbosity(answer, policy)
  };
}
