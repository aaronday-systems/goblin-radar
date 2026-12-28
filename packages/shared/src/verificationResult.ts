import {
  DEGENERACY_REPORT_SCHEMA_VERSION,
  TEXT_NORMALIZATION_ID,
  TRACE_RISK_REPORT_SCHEMA_VERSION,
  TRACE_CANONICALIZATION_ID,
  TRACE_CALL_ID_CANONICALIZATION_ID,
  type TraceCanonicalizationId,
  VERIFICATION_RESULT_SCHEMA_VERSION,
  DANDY_ARTIFACT_CANONICALIZATION_ID,
  DANDY_ARTIFACT_REPORT_SCHEMA_VERSION,
} from "./schemaVersions";

export type VerificationVerdict =
  | "pass"
  | "warn"
  | "reask"
  | "rerun"
  | "require_approval"
  | "deny";

export type VerificationSubjectKind = "answer" | "trace" | "artifact";
export type VerificationEvidenceMode = "flag_ids" | "flag_objects";

export interface VerificationEvidenceSummaryV1 {
  flag_ids: string[];
  flag_count: number;
  evidence_count: number;
  max_severity: 0 | 1 | 2 | 3 | 4 | null;
  evidence_mode: VerificationEvidenceMode;
}

export interface GoblinRadarTextReportLikeV1 {
  schema: "DegeneracyReportV1";
  version: string;
  schema_version: string;
  analyzer_id: string;
  answer_hash: string;
  flags: string[];
  risk_level: number;
  action_recommendation: "pass" | "warn" | "reask" | "deny";
  analyzer_version: string;
  [key: string]: unknown;
}

export interface GoblinRadarTraceFlagLikeV1 {
  id: string;
  severity: 0 | 1 | 2 | 3 | 4;
  evidence: Array<{ eventIndex: number; [key: string]: unknown }>;
  [key: string]: unknown;
}

export interface GoblinRadarTraceEvidenceObservationLikeV1 {
  id: string;
  flag_ids: string[];
  max_action: "pass" | "warn" | "rerun" | "require_approval" | "deny";
  [key: string]: unknown;
}

export interface GoblinRadarTraceReportLikeV1 {
  schemaVersion: string;
  schema_version: string;
  analyzerVersion: string;
  analyzer_id: string;
  traceHash: string;
  canonicalization_id?: TraceCanonicalizationId;
  score: number;
  action: "pass" | "warn" | "rerun" | "require_approval" | "deny";
  flags: GoblinRadarTraceFlagLikeV1[];
  evidence_observations?: GoblinRadarTraceEvidenceObservationLikeV1[];
  [key: string]: unknown;
}

export interface GoblinRadarDandyArtifactReportLikeV1 {
  schema_version: typeof DANDY_ARTIFACT_REPORT_SCHEMA_VERSION;
  analyzer_id: string;
  analyzer_version: string;
  mode: "dandy";
  artifact_hash: string;
  decision: "accept" | "downgrade" | "block" | "escalate";
  packet_status: "pass" | "fail";
  error_type: string | null;
  reason_codes: string[];
  [key: string]: unknown;
}

export interface VerificationResultV1 {
  contract_version: typeof VERIFICATION_RESULT_SCHEMA_VERSION;
  subject_kind: VerificationSubjectKind;
  subject_hash: string;
  subject_hash_algorithm: "sha256";
  canonicalization_id: typeof TEXT_NORMALIZATION_ID | TraceCanonicalizationId | typeof DANDY_ARTIFACT_CANONICALIZATION_ID;
  verifier_id: string;
  verifier_version: string;
  native_report_schema: string;
  native_report_version: string | null;
  verdict: VerificationVerdict;
  score: number;
  evidence_summary: VerificationEvidenceSummaryV1;
  native_report: GoblinRadarTextReportLikeV1 | GoblinRadarTraceReportLikeV1 | GoblinRadarDandyArtifactReportLikeV1;
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function hasStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

const VERDICTS = new Set<VerificationVerdict>([
  "pass",
  "warn",
  "reask",
  "rerun",
  "require_approval",
  "deny",
]);
const TEXT_VERDICTS = new Set<GoblinRadarTextReportLikeV1["action_recommendation"]>([
  "pass",
  "warn",
  "reask",
  "deny",
]);
const TRACE_VERDICTS = new Set<GoblinRadarTraceReportLikeV1["action"]>([
  "pass",
  "warn",
  "rerun",
  "require_approval",
  "deny",
]);

function isVerificationVerdict(value: unknown): value is VerificationVerdict {
  return typeof value === "string" && VERDICTS.has(value as VerificationVerdict);
}

function isScore(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100;
}

export function isGoblinRadarTextReportV1(value: unknown): value is GoblinRadarTextReportLikeV1 {
  if (!isObjectRecord(value)) return false;
  return (
    value.schema === "DegeneracyReportV1" &&
    value.schema_version === DEGENERACY_REPORT_SCHEMA_VERSION &&
    typeof value.version === "string" &&
    typeof value.analyzer_id === "string" &&
    typeof value.answer_hash === "string" &&
    isScore(value.risk_level) &&
    typeof value.action_recommendation === "string" &&
    TEXT_VERDICTS.has(value.action_recommendation as GoblinRadarTextReportLikeV1["action_recommendation"]) &&
    typeof value.analyzer_version === "string" &&
    hasStringArray(value.flags)
  );
}

function isTraceFlagLikeV1(value: unknown): value is GoblinRadarTraceFlagLikeV1 {
  if (!isObjectRecord(value)) return false;
  const severity = value.severity;
  if (typeof severity !== "number" || !Number.isInteger(severity) || severity < 0 || severity > 4) return false;
  if (!Array.isArray(value.evidence)) return false;
  return (
    typeof value.id === "string" &&
    value.evidence.every((entry) => {
      if (!isObjectRecord(entry)) return false;
      const eventIndex = entry.eventIndex;
      if (typeof eventIndex !== "number" || !Number.isInteger(eventIndex) || eventIndex < 0) return false;
      const charStart = entry.charStart;
      if (
        charStart !== undefined &&
        charStart !== null &&
        (typeof charStart !== "number" || !Number.isInteger(charStart) || charStart < 0)
      ) return false;
      const charEnd = entry.charEnd;
      if (
        charEnd !== undefined &&
        charEnd !== null &&
        (typeof charEnd !== "number" || !Number.isInteger(charEnd) || charEnd < 0)
      ) return false;
      return true;
    })
  );
}

export function isGoblinRadarTraceReportV1(value: unknown): value is GoblinRadarTraceReportLikeV1 {
  if (!isObjectRecord(value)) return false;
  return (
    value.schemaVersion === TRACE_RISK_REPORT_SCHEMA_VERSION &&
    value.schema_version === TRACE_RISK_REPORT_SCHEMA_VERSION &&
    typeof value.analyzerVersion === "string" &&
    typeof value.analyzer_id === "string" &&
    typeof value.traceHash === "string" &&
    (value.canonicalization_id === undefined || value.canonicalization_id === TRACE_CALL_ID_CANONICALIZATION_ID) &&
    isScore(value.score) &&
    typeof value.action === "string" &&
    TRACE_VERDICTS.has(value.action as GoblinRadarTraceReportLikeV1["action"]) &&
    Array.isArray(value.flags) &&
    value.flags.every((flag) => isTraceFlagLikeV1(flag))
  );
}

function buildTextEvidenceSummary(
  report: GoblinRadarTextReportLikeV1
): VerificationEvidenceSummaryV1 {
  return {
    flag_ids: [...report.flags],
    flag_count: report.flags.length,
    evidence_count: 0,
    max_severity: null,
    evidence_mode: "flag_ids",
  };
}

function buildTraceEvidenceSummary(
  report: GoblinRadarTraceReportLikeV1
): VerificationEvidenceSummaryV1 {
  let maxSeverity: 0 | 1 | 2 | 3 | 4 | null = null;
  let evidenceCount = 0;
  for (const flag of report.flags) {
    if (maxSeverity === null || flag.severity > maxSeverity) {
      maxSeverity = flag.severity;
    }
    evidenceCount += flag.evidence.length;
  }

  return {
    flag_ids: report.flags.map((flag) => flag.id),
    flag_count: report.flags.length,
    evidence_count: evidenceCount,
    max_severity: maxSeverity,
    evidence_mode: "flag_objects",
  };
}

export function mapTextReportToVerificationResult(
  report: GoblinRadarTextReportLikeV1
): VerificationResultV1 {
  return {
    contract_version: VERIFICATION_RESULT_SCHEMA_VERSION,
    subject_kind: "answer",
    subject_hash: report.answer_hash,
    subject_hash_algorithm: "sha256",
    canonicalization_id: TEXT_NORMALIZATION_ID,
    verifier_id: report.analyzer_id,
    verifier_version: report.analyzer_version,
    native_report_schema: report.schema_version,
    native_report_version: report.version,
    verdict: report.action_recommendation,
    score: report.risk_level,
    evidence_summary: buildTextEvidenceSummary(report),
    native_report: report,
  };
}

export function mapTraceReportToVerificationResult(
  report: GoblinRadarTraceReportLikeV1
): VerificationResultV1 {
  return {
    contract_version: VERIFICATION_RESULT_SCHEMA_VERSION,
    subject_kind: "trace",
    subject_hash: report.traceHash,
    subject_hash_algorithm: "sha256",
    canonicalization_id: report.canonicalization_id ?? TRACE_CANONICALIZATION_ID,
    verifier_id: report.analyzer_id,
    verifier_version: report.analyzerVersion,
    native_report_schema: report.schema_version,
    native_report_version: null,
    verdict: report.action,
    score: report.score,
    evidence_summary: buildTraceEvidenceSummary(report),
    native_report: report,
  };
}

export function mapGoblinRadarReportToVerificationResult(
  report: unknown
): VerificationResultV1 {
  if (isGoblinRadarTextReportV1(report)) {
    return mapTextReportToVerificationResult(report);
  }
  if (isGoblinRadarTraceReportV1(report)) {
    return mapTraceReportToVerificationResult(report);
  }
  throw new Error("unsupported GoblinRadar report shape");
}
