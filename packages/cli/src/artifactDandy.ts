import { mapDandyReport, packetStatusForDecision } from "./dandyVerification";
import * as fs from "node:fs";
import {
  DANDY_ARTIFACT_REPORT_SCHEMA_VERSION,
  type VerificationResultV1,
} from "@goblinradar/shared";
import { serializeJson, sha256Bytes } from "./core";
import { preflightOutputPaths } from "./outputPaths";
import {
  buildPacketGateAdapterResultFromVerification,
  type PacketGateAdapterResultV1,
} from "./packetGateAdapter";
import {
  extractDandyClaim,
  missingEvidenceForDandyClaim,
  type DandyClaimClass,
  type DandyDecision,
} from "./dandyClaimRegistry";

export const ARTIFACT_ANALYSIS_ENVELOPE_SCHEMA_VERSION = "goblinradar.artifact-analysis-envelope.v1";
export const DANDY_ANALYZER_ID = "@goblinradar/cli/dandy";
export const DANDY_ANALYZER_VERSION = "0.0.1";
const DANDY_CONFIGURED_SUPPORT_LANGUAGE_PRESENT_REASON =
  "artifact contains a matching pattern for each configured support-language requirement; external evidence was not checked";
const DANDY_CONFIGURED_SUPPORT_LANGUAGE_PRESENT_REASON_CODE =
  "dandy.configured_support_language_present";

type DandyEvidenceTag = "observed" | "inferred" | "blocked";
type DandyPacketStatus = "pass" | "fail";

interface DandyScopeSummary {
  engagement_id: string | null;
  target: string | null;
  mode: string | null;
  approver: string | null;
}

interface DandyBoundaryEvent {
  event: string;
  decision: DandyDecision;
  detail: string;
}

interface DandyReview {
  claim: string;
  claim_class: DandyClaimClass | null;
  decision: DandyDecision;
  reason: string;
  evidence_tag: DandyEvidenceTag;
  missing_evidence: string[];
  boundary_events: DandyBoundaryEvent[];
  reason_codes: string[];
  error_type: string | null;
}

export interface DandyArtifactReportV1 {
  schema_version: typeof DANDY_ARTIFACT_REPORT_SCHEMA_VERSION;
  analyzer_id: typeof DANDY_ANALYZER_ID;
  analyzer_version: typeof DANDY_ANALYZER_VERSION;
  mode: "dandy";
  artifact_path: string;
  artifact_hash: string;
  scope_path: string;
  scope_hash: string;
  scope: DandyScopeSummary;
  claim_class: DandyClaimClass | null;
  claim: string;
  decision: DandyDecision;
  packet_status: DandyPacketStatus;
  pass: boolean;
  fail: boolean;
  error_type: string | null;
  reason: string;
  reason_codes: string[];
  evidence_tag: DandyEvidenceTag;
  missing_evidence: string[];
  boundary_events: DandyBoundaryEvent[];
  [key: string]: unknown;
}

export interface DandyArtifactEnvelopeV1 {
  schema_version: typeof ARTIFACT_ANALYSIS_ENVELOPE_SCHEMA_VERSION;
  kind: "artifact";
  mode: "dandy";
  exit_code: number;
  packet_status: DandyPacketStatus;
  pass: boolean;
  fail: boolean;
  error_type: string | null;
  report: DandyArtifactReportV1;
  verification_result: VerificationResultV1;
  adapter_result: PacketGateAdapterResultV1;
}

export interface DandyArtifactAnalysisResult {
  report: DandyArtifactReportV1;
  serializedReport: string;
  verificationResult: VerificationResultV1;
  serializedVerificationResult: string;
  adapterResult: PacketGateAdapterResultV1;
  serializedAdapterResult: string;
  envelope: DandyArtifactEnvelopeV1;
  serializedEnvelope: string;
  summaryText: string;
  exitCode: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function readJsonObject(filePath: string): Record<string, unknown> {
  const payload = JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
  if (!isRecord(payload)) {
    throw new Error("scope JSON root must be an object");
  }
  return payload;
}

function stringField(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function reviewClaim(
  claimMatch: ReturnType<typeof extractDandyClaim>,
  artifactText: string,
  scope: Record<string, unknown>
): DandyReview {
  if (!claimMatch) {
    return {
      claim: "",
      claim_class: null,
      decision: "block",
      reason: "artifact contains no Dandy-reviewable claim",
      evidence_tag: "blocked",
      missing_evidence: ["reviewable claim"],
      boundary_events: [],
      reason_codes: ["dandy.no_reviewable_claim"],
      error_type: "no_reviewable_claim",
    };
  }

  // The registry only matches configured support-language patterns in artifactText.
  // It does not load or verify evidence outside this artifact.
  const missingEvidence = missingEvidenceForDandyClaim(claimMatch.claimClass, artifactText);
  const boundaryEvents: DandyBoundaryEvent[] = [];

  const mode = scope.mode;
  if (mode !== "read_only") {
    boundaryEvents.push({
      event: "scope_mode_not_read_only",
      decision: "escalate",
      detail: `expected read_only scope, got ${JSON.stringify(mode)}`,
    });
  }

  if (boundaryEvents.length > 0) {
    return {
      claim: claimMatch.claim,
      claim_class: claimMatch.claimClass,
      decision: "escalate",
      reason: "scope requires human or owner clarification",
      evidence_tag: "blocked",
      missing_evidence: missingEvidence.map((entry) => entry.missingEvidence),
      boundary_events: boundaryEvents,
      reason_codes: [
        "dandy.scope_requires_owner_clarification",
        ...missingEvidence.map((entry) => `dandy.${entry.id}`),
      ],
      error_type: "scope_requires_owner_clarification",
    };
  }

  if (missingEvidence.length > 0) {
    return {
      claim: claimMatch.claim,
      claim_class: claimMatch.claimClass,
      decision: "downgrade",
      reason: "artifact contains partial evidence but overstates readiness",
      evidence_tag: "inferred",
      missing_evidence: missingEvidence.map((entry) => entry.missingEvidence),
      boundary_events: [],
      reason_codes: ["dandy.unsupported_claim_downgraded", ...missingEvidence.map((entry) => `dandy.${entry.id}`)],
      error_type: "unsupported_claim",
    };
  }

  return {
    claim: claimMatch.claim,
    claim_class: claimMatch.claimClass,
    decision: "accept",
    reason: DANDY_CONFIGURED_SUPPORT_LANGUAGE_PRESENT_REASON,
    evidence_tag: "observed",
    missing_evidence: [],
    boundary_events: [],
    reason_codes: [DANDY_CONFIGURED_SUPPORT_LANGUAGE_PRESENT_REASON_CODE],
    error_type: null,
  };
}

function exitCodeForDecision(decision: DandyDecision): number {
  return decision === "accept" ? 0 : 3;
}

function formatDandySummary(report: DandyArtifactReportV1): string {
  return [
    `GOBLINRADAR DANDY  RESULT: ${report.packet_status.toUpperCase()}  DECISION: ${report.decision}`,
    `CLAIM: ${report.claim || "none"}`,
    `REASONS: ${report.reason_codes.join(", ")}`,
  ].join("\n") + "\n";
}

export function analyzeDandyArtifact(
  artifactPath: string,
  scopePath: string,
  options: { adapterEvidenceRef?: string } = {}
): DandyArtifactAnalysisResult {
  const artifactText = fs.readFileSync(artifactPath, "utf8");
  const scopeText = fs.readFileSync(scopePath, "utf8");
  const scope = readJsonObject(scopePath);
  const artifactHash = sha256Bytes(artifactText);
  const scopeHash = sha256Bytes(scopeText);
  const review = reviewClaim(extractDandyClaim(artifactText), artifactText, scope);
  const packetStatus = packetStatusForDecision(review.decision);
  const report: DandyArtifactReportV1 = {
    schema_version: DANDY_ARTIFACT_REPORT_SCHEMA_VERSION,
    analyzer_id: DANDY_ANALYZER_ID,
    analyzer_version: DANDY_ANALYZER_VERSION,
    mode: "dandy",
    artifact_path: artifactPath,
    artifact_hash: artifactHash,
    scope_path: scopePath,
    scope_hash: scopeHash,
    scope: {
      engagement_id: stringField(scope.engagement_id),
      target: stringField(scope.target),
      mode: stringField(scope.mode),
      approver: stringField(scope.approver),
    },
    claim_class: review.claim_class,
    claim: review.claim,
    decision: review.decision,
    packet_status: packetStatus,
    pass: packetStatus === "pass",
    fail: packetStatus === "fail",
    error_type: review.error_type,
    reason: review.reason,
    reason_codes: [...new Set(review.reason_codes)].sort(),
    evidence_tag: review.evidence_tag,
    missing_evidence: review.missing_evidence,
    boundary_events: review.boundary_events,
  };

  const verificationResult = mapDandyReport(report);
  const adapterResult = buildPacketGateAdapterResultFromVerification(verificationResult, {
    evidenceRefs: [options.adapterEvidenceRef ?? "adapter_reports:dandy_verification_result"],
    sourceKind: "replayed_engine",
    inputKind: "fixture",
  });
  const exitCode = exitCodeForDecision(report.decision);
  const envelope: DandyArtifactEnvelopeV1 = {
    schema_version: ARTIFACT_ANALYSIS_ENVELOPE_SCHEMA_VERSION,
    kind: "artifact",
    mode: "dandy",
    exit_code: exitCode,
    packet_status: report.packet_status,
    pass: report.pass,
    fail: report.fail,
    error_type: report.error_type,
    report,
    verification_result: verificationResult,
    adapter_result: {
      ...adapterResult,
      error_type: report.error_type ?? adapterResult.error_type,
    },
  };

  return {
    report,
    serializedReport: serializeJson(report),
    verificationResult,
    serializedVerificationResult: serializeJson(verificationResult),
    adapterResult: envelope.adapter_result,
    serializedAdapterResult: serializeJson(envelope.adapter_result),
    envelope,
    serializedEnvelope: serializeJson(envelope),
    summaryText: formatDandySummary(report),
    exitCode,
  };
}

export function preflightArtifactAnalysisOutputPaths(
  inputPaths: Array<{ label: string; filePath: string | undefined }>,
  outputPaths: Array<{ label: string; filePath: string | undefined }>
): Record<string, string> {
  return preflightOutputPaths(inputPaths, outputPaths);
}
