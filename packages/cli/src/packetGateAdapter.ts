import { isDeepStrictEqual } from "node:util";
import type Ajv2020 from "ajv/dist/2020";
import { mapGoblinRadarReportToVerificationResult, type VerificationResultV1 } from "@goblinradar/shared";
import { parseStrictJson, writeJsonFile } from "./core";
import { preflightOutputPaths } from "./outputPaths";
import type { DandyArtifactReportV1 } from "./artifactDandy";
import { mapDandyReport, packetStatusForDecision } from "./dandyVerification";
import * as fs from "node:fs";
import * as path from "node:path";

const PACKET_GATE_ADAPTER_RESULT_SPEC = "packet-gate-adapter-result.v1";
const PACKET_GATE_ADAPTER_ENGINE = "goblinradar";

export type PacketGateAdapterStatus = "pass" | "hold" | "error";
export type PacketGateSourceKind = "live_engine" | "replayed_engine" | "fixture" | "synthesized_negative";
export type PacketGateInputKind = "fixture" | "live_derived_patch" | "synthesized_negative_from_live_request";
type GoblinRadarVerdict = "pass" | "warn" | "reask" | "rerun" | "require_approval" | "deny";

export interface PacketGateAdapterResultV1 {
  schema_version: typeof PACKET_GATE_ADAPTER_RESULT_SPEC;
  adapter: "claim";
  engine: typeof PACKET_GATE_ADAPTER_ENGINE;
  source_kind: PacketGateSourceKind;
  input_kind: PacketGateInputKind;
  status: PacketGateAdapterStatus;
  pass: boolean;
  fail: boolean;
  error_type: string | null;
  reason_codes: string[];
  evidence_refs: string[];
  summary: string;
}

export type VerificationResultLike = VerificationResultV1;

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function readJsonObject(filePath: string): Record<string, unknown> {
  const payload = parseStrictJson(fs.readFileSync(filePath, "utf8"), "Packet JSON");
  if (!isObjectRecord(payload)) {
    throw new Error("JSON root must be an object");
  }
  return payload;
}

// Use the checked-in contracts, not a second hand-written subset. Compile
// lazily so unconnected commands do not depend on loading packet schemas.
let ajv: Ajv2020 | undefined;
function conforms(file: string, value: unknown): boolean {
  if (!ajv) {
    const { default: Ajv } = require("ajv/dist/2020") as typeof import("ajv/dist/2020");
    ajv = new Ajv({ strict: false, ownProperties: true });
  }
  const validate = ajv.getSchema(file) ?? ajv.addSchema(
    JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../../schemas", file), "utf8")), file
  ).getSchema(file)!;
  return validate(value) === true;
}

function isVerificationResult(value: unknown): value is VerificationResultV1 {
  if (!conforms("verification_result_v1.schema.json", value)) return false;
  const { subject_kind, native_report } = value as VerificationResultV1;
  if (subject_kind === "artifact") {
    if (!conforms("gobradar_dandy_artifact_report_v1.schema.json", native_report)) return false;
    const report = native_report as DandyArtifactReportV1;
    return packetStatusForDecision(report.decision) === report.packet_status &&
      isDeepStrictEqual(value, mapDandyReport(report));
  }
  const schema = subject_kind === "trace" ? "gobradar_analyze_trace_v1.schema.json" : "gobradar_analyze_text_v1.schema.json";
  return conforms(schema, native_report) && isDeepStrictEqual(value, mapGoblinRadarReportToVerificationResult(native_report));
}

function artifactRef(filePath: string): string {
  return `adapter_reports:${filePath}`;
}

function reasonCode(token: string): string {
  const normalized = token.trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
  return `claim.${normalized || "unknown"}`;
}

function statusFromVerdict(verdict: GoblinRadarVerdict, failOnWarn: boolean): PacketGateAdapterStatus {
  if (verdict === "pass") return "pass";
  if (verdict === "warn") return failOnWarn ? "hold" : "pass";
  return "hold";
}

function reasonCodesForVerification(verification: VerificationResultLike): string[] {
  const reasons = [
    reasonCode(`verdict_${verification.verdict}`),
    ...verification.evidence_summary.flag_ids.map((flagId) => reasonCode(flagId)),
  ];
  return [...new Set(reasons)].sort();
}

function packetBooleans(status: PacketGateAdapterStatus): Pick<PacketGateAdapterResultV1, "pass" | "fail"> {
  return {
    pass: status === "pass",
    fail: status !== "pass",
  };
}

function errorTypeFromReasons(status: PacketGateAdapterStatus, reasonCodes: string[]): string | null {
  if (status === "pass") return null;
  const primary = reasonCodes[0] ?? "unknown";
  return primary.replace(/^claim\./, "");
}

function buildSummary(verification: VerificationResultLike, status: PacketGateAdapterStatus): string {
  return (
    `GoblinRadar ${verification.contract_version} claim analysis result is ${status} ` +
    `for ${verification.subject_kind} ${verification.subject_hash} ` +
    `(verdict ${verification.verdict}, score ${verification.score}).`
  );
}

export function buildPacketGateAdapterResultFromVerification(
  verification: unknown,
  options: {
    failOnWarn?: boolean;
    evidenceRefs?: string[];
    sourceKind?: PacketGateSourceKind;
    inputKind?: PacketGateInputKind;
  } = {}
): PacketGateAdapterResultV1 {
  if (!isVerificationResult(verification)) {
    return buildErrorAdapterResult(
      "verification_result_invalid",
      options.evidenceRefs ?? [],
      "GoblinRadar verification result failed packet-gate adapter validation.",
      options
    );
  }

  const status = statusFromVerdict(verification.verdict, Boolean(options.failOnWarn));
  const reasonCodes = reasonCodesForVerification(verification);
  return {
    schema_version: PACKET_GATE_ADAPTER_RESULT_SPEC,
    adapter: "claim",
    engine: PACKET_GATE_ADAPTER_ENGINE,
    source_kind: options.sourceKind ?? "replayed_engine",
    input_kind: options.inputKind ?? "fixture",
    status,
    ...packetBooleans(status),
    error_type: errorTypeFromReasons(status, reasonCodes),
    reason_codes: reasonCodes,
    evidence_refs: options.evidenceRefs ?? [],
    summary: buildSummary(verification, status),
  };
}

function buildErrorAdapterResult(
  errorToken: string,
  evidenceRefs: string[],
  summary: string,
  options: {
    sourceKind?: PacketGateSourceKind;
    inputKind?: PacketGateInputKind;
  } = {}
): PacketGateAdapterResultV1 {
  const status: PacketGateAdapterStatus = "error";
  const reasonCodes = [reasonCode(errorToken)];
  return {
    schema_version: PACKET_GATE_ADAPTER_RESULT_SPEC,
    adapter: "claim",
    engine: PACKET_GATE_ADAPTER_ENGINE,
    source_kind: options.sourceKind ?? "replayed_engine",
    input_kind: options.inputKind ?? "fixture",
    status,
    ...packetBooleans(status),
    error_type: errorTypeFromReasons(status, reasonCodes),
    reason_codes: reasonCodes,
    evidence_refs: evidenceRefs,
    summary,
  };
}

export function buildPacketGateAdapterResult(
  verificationJsonPath: string,
  options: {
    failOnWarn?: boolean;
    sourceKind?: PacketGateSourceKind;
    inputKind?: PacketGateInputKind;
  } = {}
): PacketGateAdapterResultV1 {
  let verification: unknown;
  try {
    verification = readJsonObject(verificationJsonPath);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return buildErrorAdapterResult(
      "verification_read_failed",
      [artifactRef(verificationJsonPath)],
      `GoblinRadar verification result could not be read as claim-analysis evidence: ${message}.`,
      options
    );
  }

  const adapterResult = buildPacketGateAdapterResultFromVerification(verification, {
    failOnWarn: options.failOnWarn,
    evidenceRefs: [artifactRef(verificationJsonPath)],
    sourceKind: options.sourceKind,
    inputKind: options.inputKind,
  });
  return adapterResult.status === "pass"
    ? { ...adapterResult, error_type: null, reason_codes: [] }
    : adapterResult;
}

export function preflightPacketOutputs(verification: string, receipt?: string, out?: string, outputReceipt?: string) {
  // Receipt output has historically supported a new subdirectory.
  if (outputReceipt) fs.mkdirSync(path.dirname(outputReceipt), { recursive: true });
  return preflightOutputPaths([
    { label: "--verification-json", filePath: verification },
    { label: "--receipt-json", filePath: receipt },
  ], [
    { label: "--out", filePath: out },
    { label: "--output-receipt-json", filePath: outputReceipt },
  ]);
}

export function attachAdapterResultToReceipt(
  receiptJsonPath: string,
  adapterResult: PacketGateAdapterResultV1,
  outputReceiptJsonPath: string,
  verificationJsonPath: string
): Record<string, unknown> {
  const receipt = readJsonObject(receiptJsonPath);
  const evidence = receipt.evidence;
  if (evidence !== undefined && !isObjectRecord(evidence)) {
    throw new Error("receipt.evidence must be an object");
  }
  const evidenceObject = (evidence ?? {}) as Record<string, unknown>;
  receipt.evidence = evidenceObject;

  const adapterReports = evidenceObject.adapter_reports;
  if (adapterReports !== undefined && !Array.isArray(adapterReports)) {
    throw new Error("receipt.evidence.adapter_reports must be an array when present");
  }
  const reports = (adapterReports ?? []) as unknown[];
  evidenceObject.adapter_reports = reports;
  if (!reports.some((item) => isObjectRecord(item) && item.path === verificationJsonPath)) {
    reports.push({
      id: "goblinradar_verification_result",
      path: verificationJsonPath,
      status: adapterResult.status,
      summary: adapterResult.summary,
    });
  }

  const adapterResults = receipt.adapter_results;
  if (adapterResults !== undefined && !Array.isArray(adapterResults)) {
    throw new Error("receipt.adapter_results must be an array when present");
  }
  const results = (adapterResults ?? []) as unknown[];
  receipt.adapter_results = results;
  results.push(adapterResult);

  const paths = preflightPacketOutputs(verificationJsonPath, receiptJsonPath, undefined, outputReceiptJsonPath);
  writeJsonFile(paths["--output-receipt-json"], receipt);
  return receipt;
}
