import {
  DANDY_ARTIFACT_CANONICALIZATION_ID,
  DANDY_ARTIFACT_REPORT_SCHEMA_VERSION,
  VERIFICATION_RESULT_SCHEMA_VERSION,
  type VerificationResultV1,
  type VerificationVerdict,
} from "@goblinradar/shared";
import type { DandyDecision } from "./dandyClaimRegistry";
import type { DandyArtifactReportV1 } from "./artifactDandy";

type DandyPacketStatus = DandyArtifactReportV1["packet_status"];

export function packetStatusForDecision(decision: DandyDecision): DandyPacketStatus {
  return decision === "accept" ? "pass" : "fail";
}

function verificationVerdictForDecision(decision: DandyDecision): VerificationVerdict {
  if (decision === "accept") return "pass";
  if (decision === "escalate") return "require_approval";
  return "deny";
}

function scoreForDecision(decision: DandyDecision): number {
  switch (decision) {
    case "accept":
      return 0;
    case "downgrade":
      return 70;
    case "block":
      return 90;
    case "escalate":
      return 95;
  }
}

function maxSeverityForDecision(decision: DandyDecision): 0 | 1 | 2 | 3 | 4 {
  switch (decision) {
    case "accept":
      return 0;
    case "downgrade":
      return 3;
    case "block":
    case "escalate":
      return 4;
  }
}

export function mapDandyReport(report: DandyArtifactReportV1): VerificationResultV1 {
  return {
    contract_version: VERIFICATION_RESULT_SCHEMA_VERSION,
    subject_kind: "artifact",
    subject_hash: report.artifact_hash,
    subject_hash_algorithm: "sha256",
    canonicalization_id: DANDY_ARTIFACT_CANONICALIZATION_ID,
    verifier_id: report.analyzer_id,
    verifier_version: report.analyzer_version,
    native_report_schema: DANDY_ARTIFACT_REPORT_SCHEMA_VERSION,
    native_report_version: "1",
    verdict: verificationVerdictForDecision(report.decision),
    score: scoreForDecision(report.decision),
    evidence_summary: {
      flag_ids: report.reason_codes,
      flag_count: report.reason_codes.length,
      evidence_count: report.missing_evidence.length + report.boundary_events.length,
      max_severity: maxSeverityForDecision(report.decision),
      evidence_mode: "flag_ids",
    },
    native_report: report,
  };
}
