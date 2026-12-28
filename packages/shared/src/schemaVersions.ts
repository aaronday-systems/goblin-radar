export const DEGENERACY_REPORT_SCHEMA_VERSION = "goblinradar.degeneracy.report.v1";
export const DEGENERACY_ANALYZER_ID = "@goblinradar/degeneracy";

export const TRACE_RISK_REPORT_SCHEMA_VERSION = "goblinradar.trace.risk-report.v1";
export const TRACE_ANALYZER_ID = "@goblinradar/agent";

export const VERIFICATION_RESULT_SCHEMA_VERSION = "goblinradar.verification-result.v1";
export const TEXT_NORMALIZATION_ID = "goblinradar.text.normalize.v1";
export const TRACE_CANONICALIZATION_ID = "goblinradar.trace.canonicalize.v1";
export const TRACE_CALL_ID_CANONICALIZATION_ID = "goblinradar.trace.canonicalize.v2";
export type TraceCanonicalizationId = typeof TRACE_CANONICALIZATION_ID | typeof TRACE_CALL_ID_CANONICALIZATION_ID;
export const DANDY_ARTIFACT_CANONICALIZATION_ID = "goblinradar.artifact.dandy.v1";
export const DANDY_ARTIFACT_REPORT_SCHEMA_VERSION = "goblinradar.dandy-artifact-report.v1";
export const TRACE_VERDICT_V2_SCHEMA_VERSION = "goblinradar.trace-verdict.v2";
