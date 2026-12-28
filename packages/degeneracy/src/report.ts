import type { DegeneracyMetricsV1 } from "@goblinradar/shared";

export interface DegeneracyMetrics {
  repetition: number;
  redundancy: number;
  padding_density: number;
  self_reference: number;
  verbosity_risk: number;
}

export interface DegeneracyReportV1 {
  schema: "DegeneracyReportV1";
  version: string;
  schema_version: string;
  analyzer_id: string;
  prompt_hash?: string;
  answer_hash: string;
  metrics: DegeneracyMetrics;
  degeneracy_metrics?: DegeneracyMetricsV1;
  flags: string[];
  risk_level: number; // 0..100
  action_recommendation: string; // one of the defined DegeneracyAction values
  repair_directive: string;
  policy_version: string;
  analyzer_version: string;
}
