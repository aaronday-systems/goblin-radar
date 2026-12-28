export interface DegeneracyMetricsV1 {
  signal_density_score: number | null;
  self_alignment_score: number | null;
  self_ref_score: number | null;
  contract_validity_score: number | null;
  stall_score: number | null;
  error_burst_score: number | null;
  instruction_compliance_score: number | null;
  contradiction_score: number | null;
  version: "degeneracy_v0.1.0";
}
