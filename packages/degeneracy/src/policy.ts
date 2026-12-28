export type DegeneracyAction =
  | "pass"
  | "warn"
  | "reask"
  | "deny"
  | "force_format"
  | "truncate_to_budget"
  | "require_approval";

export interface DegeneracyPolicyV1 {
  policy_version: string;
  // NOTE: In v0, "token" is defined as a whitespace-delimited word.
  // This may change in later versions but is treated as "word-count-based tokens" for now.
  max_tokens_soft: number;
  max_tokens_hard: number;
  thresholds: {
    repetition_high: number;
    redundancy_high: number;
    padding_high: number;
    selfref_high: number;
    verbosity_high: number;
  };
}

export const DEFAULT_POLICY_V1: DegeneracyPolicyV1 = {
  policy_version: "degeneracy_policy_v1",
  max_tokens_soft: 400,
  max_tokens_hard: 800,
  thresholds: {
    repetition_high: 0.6,
    redundancy_high: 0.7,
    padding_high: 0.3,
    selfref_high: 0.2,
    verbosity_high: 0.6
  }
};
