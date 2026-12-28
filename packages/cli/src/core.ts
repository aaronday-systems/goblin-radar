import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { preflightOutputPaths } from "./outputPaths";
import {
  runRadarGateDetailed,
  type RadarGateOptions,
  type Trace,
  type TraceInput,
  assertTraceInput,
  assertTraceEvents,
  type ToolSchema,
  type TraceRiskReportV1,
} from "@goblinradar/agent";
import { analyzeText, type DegeneracyReportV1 } from "@goblinradar/degeneracy";
import {
  type GoblinRadarTraceReportLikeV1,
  mapGoblinRadarReportToVerificationResult,
  mapTraceReportToTraceVerdictV2,
  type TraceIntegrityV2,
  type TraceVerdictV2,
  type VerificationResultV1,
  type VerificationVerdict,
} from "@goblinradar/shared";

export const ERROR_EXIT = 10;
export const ANALYSIS_ENVELOPE_SCHEMA_VERSION = "goblinradar.analysis-envelope.v1";
export type TraceFormat = "json" | "jsonl";
export type AnalysisKind = "text" | "trace";
type NativeReport = DegeneracyReportV1 | TraceRiskReportV1;

export interface AnalysisEnvelopeV1 {
  schema_version: typeof ANALYSIS_ENVELOPE_SCHEMA_VERSION;
  kind: AnalysisKind;
  exit_code: number;
  verdict: VerificationVerdict;
  score: number;
  subject_hash: string;
  native_report_schema: string;
  native_report_version: string | null;
  report: NativeReport;
  verification_result: VerificationResultV1;
}

export interface AnalysisResult {
  kind: AnalysisKind;
  report: NativeReport;
  serializedReport: string;
  envelope: AnalysisEnvelopeV1;
  serializedEnvelope: string;
  traceVerdictV2?: TraceVerdictV2;
  serializedTraceVerdictV2?: string;
  summaryText: string;
  exitCode: number;
  verdict: VerificationVerdict;
  score: number;
  subjectHash: string;
  nativeReportSchema: string;
  nativeReportVersion: string | null;
  flagIds: string[];
  verificationResult: VerificationResultV1;
  serializedVerificationResult: string;
  nativeReportHash: string;
  verificationResultHash: string;
  summaryHash: string;
}

export function serializeJson(value: unknown): string {
  return JSON.stringify(value, null, 2) + "\n";
}

export function sha256Bytes(value: string | Buffer): string {
  const hash = crypto.createHash("sha256");
  hash.update(value);
  return hash.digest("hex");
}

// Publish only a complete output. A killed writer leaves the preceding report
// readable; a retry computes the same deterministic report from the input.
export function writeAtomicOutputFile(filePath: string, serialized: string): void {
  const directory = path.dirname(filePath);
  const temporary = path.join(directory, `.${path.basename(filePath)}.${crypto.randomUUID()}.tmp`);
  const previous = fs.statSync(filePath, { throwIfNoEntry: false });
  let descriptor: number | undefined;
  try {
    descriptor = fs.openSync(temporary, "wx", 0o600);
    fs.writeFileSync(descriptor, serialized, "utf8");
    if (previous) fs.fchmodSync(descriptor, previous.mode & 0o777);
    fs.fsyncSync(descriptor);
    fs.closeSync(descriptor);
    descriptor = undefined;
    fs.renameSync(temporary, filePath);
  } finally {
    if (descriptor !== undefined) fs.closeSync(descriptor);
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
}

export function writeJsonFile(filePath: string, value: unknown): string {
  const serialized = serializeJson(value);
  writeAtomicOutputFile(filePath, serialized);
  return serialized;
}

export function preflightAnalysisOutputPaths(
  inputPaths: Array<{ label: string; filePath: string | undefined }>,
  outPath?: string,
  verificationOutPath?: string,
  verdictV2OutPath?: string
): { outPath?: string; verificationOutPath?: string; verdictV2OutPath?: string } {
  const outputs = preflightOutputPaths(inputPaths, [
    { label: "--out", filePath: outPath },
    { label: "--verification-out", filePath: verificationOutPath },
    { label: "--verdict-v2-out", filePath: verdictV2OutPath },
  ]);
  return {
    outPath: outputs["--out"],
    verificationOutPath: outputs["--verification-out"],
    verdictV2OutPath: outputs["--verdict-v2-out"],
  };
}

export function preflightReplayPaths(
  packPath: string,
  outDir: string,
  baselineRunPath?: string
): { packPath: string; outDir: string; baselineRunPath?: string } {
  const resolvedPackPath = path.resolve(packPath);
  let packStats: fs.Stats;
  let packLinkStats: fs.Stats;
  try {
    packLinkStats = fs.lstatSync(resolvedPackPath);
    packStats = fs.statSync(resolvedPackPath);
  } catch {
    throw new Error(`Failed to read pack file: ${packPath}`);
  }
  if (packLinkStats.isSymbolicLink()) {
    throw new Error(`Pack path must not be a symlink: ${packPath}`);
  }
  if (!packStats.isFile()) {
    throw new Error(`Pack path must be a file: ${packPath}`);
  }

  const resolvedOutDir = path.resolve(outDir);
  if (fs.existsSync(resolvedOutDir)) {
    const outDirLinkStats = fs.lstatSync(resolvedOutDir);
    if (outDirLinkStats.isSymbolicLink()) {
      throw new Error(`--out-dir must not be a symlink: ${outDir}`);
    }
    const outDirStats = fs.statSync(resolvedOutDir);
    if (!outDirStats.isDirectory()) {
      throw new Error(`--out-dir must be a directory path: ${outDir}`);
    }
    if (fs.readdirSync(resolvedOutDir).length > 0) {
      throw new Error(`--out-dir must not exist or must be empty: ${outDir}`);
    }
  }

  let resolvedBaselineRunPath: string | undefined;
  if (baselineRunPath) {
    resolvedBaselineRunPath = path.resolve(baselineRunPath);
    let baselineStats: fs.Stats;
    let baselineLinkStats: fs.Stats;
    try {
      baselineLinkStats = fs.lstatSync(resolvedBaselineRunPath);
      baselineStats = fs.statSync(resolvedBaselineRunPath);
    } catch {
      throw new Error(`Failed to read baseline run file: ${baselineRunPath}`);
    }
    if (baselineLinkStats.isSymbolicLink()) {
      throw new Error(`Baseline run path must not be a symlink: ${baselineRunPath}`);
    }
    if (!baselineStats.isFile()) {
      throw new Error(`Baseline run path must be a file: ${baselineRunPath}`);
    }
  }

  return {
    packPath: resolvedPackPath,
    outDir: resolvedOutDir,
    baselineRunPath: resolvedBaselineRunPath,
  };
}

export function exitCodeForAction(action: string): number {
  switch (action) {
    case "pass":
      return 0;
    case "warn":
      return 1;
    case "reask":
    case "rerun":
      return 2;
    case "deny":
    case "require_approval":
      return 3;
    default:
      throw new Error(`Unsupported action for exit-code mapping: ${action}`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function parseStrictJson(raw: string, label: string): unknown {
  let index = 0;
  const length = raw.length;

  const fail = (message: string): never => {
    throw new Error(`${label} ${message}`);
  };

  const skipWhitespace = (): void => {
    while (index < length) {
      const code = raw.charCodeAt(index);
      if (code !== 32 && code !== 9 && code !== 10 && code !== 13) break;
      index++;
    }
  };

  // JSON.parse below validates all values. Only keys need decoding here
  // (e.g. "id" and "\u0069d" must still collide).
  const delimiter = /["\\]/g;
  const parseStringToken = (key = false) => {
    if (raw[index] !== '"') fail(`must contain a quoted string at position ${index}`);
    const start = index++;
    delimiter.lastIndex = index;
    let escaped = false;
    let match;
    while ((match = delimiter.exec(raw))) {
      if (match[0] === '"') {
        index = delimiter.lastIndex;
        if (!key) return "";
        return escaped ? JSON.parse(raw.slice(start, index)) : raw.slice(start + 1, index - 1);
      }
      escaped = true;
      delimiter.lastIndex++;
    }
    return fail("contains an unterminated string");
  };

  const parseLiteral = (literal: string): void => {
    if (raw.slice(index, index + literal.length) !== literal) {
      fail(`contains invalid token at position ${index}`);
    }
    index += literal.length;
  };

  const parseNumberToken = (): void => {
    const remaining = raw.slice(index);
    const match = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(remaining);
    if (match === null) {
      fail(`contains invalid number at position ${index}`);
    }
    index += match![0].length;
  };

  const parseArray = (): void => {
    index += 1;
    skipWhitespace();
    if (raw[index] === "]") {
      index += 1;
      return;
    }
    while (index < length) {
      parseValue();
      skipWhitespace();
      if (raw[index] === ",") {
        index += 1;
        skipWhitespace();
        continue;
      }
      if (raw[index] === "]") {
        index += 1;
        return;
      }
      fail(`contains malformed array syntax at position ${index}`);
    }
    fail("contains an unterminated array");
  };

  const parseObject = (): void => {
    index += 1;
    skipWhitespace();
    const seenKeys = new Set<string>();
    if (raw[index] === "}") {
      index += 1;
      return;
    }
    while (index < length) {
      const key = parseStringToken(true);
      if (seenKeys.has(key)) {
        fail(`contains duplicate key ${JSON.stringify(key)}`);
      }
      seenKeys.add(key);
      skipWhitespace();
      if (raw[index] !== ":") fail(`contains malformed object syntax at position ${index}`);
      index += 1;
      skipWhitespace();
      parseValue();
      skipWhitespace();
      if (raw[index] === ",") {
        index += 1;
        skipWhitespace();
        continue;
      }
      if (raw[index] === "}") {
        index += 1;
        return;
      }
      fail(`contains malformed object syntax at position ${index}`);
    }
    fail("contains an unterminated object");
  };

  const parseValue = (): void => {
    skipWhitespace();
    if (index >= length) fail("is incomplete");
    const char = raw[index]!;
    if (char === "{") return parseObject();
    if (char === "[") return parseArray();
    if (char === "\"") {
      parseStringToken();
      return;
    }
    if (char === "t") return parseLiteral("true");
    if (char === "f") return parseLiteral("false");
    if (char === "n") return parseLiteral("null");
    parseNumberToken();
  };

  parseValue();
  skipWhitespace();
  if (index !== length) fail(`contains trailing content at position ${index}`);
  return JSON.parse(raw) as unknown;
}

function assertAllowedKeys(
  value: Record<string, unknown>,
  allowedKeys: string[],
  label: string
): void {
  const allowed = new Set(allowedKeys);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      throw new Error(`${label} contains unexpected field '${key}'`);
    }
  }
}

export { assertTraceEvents } from "@goblinradar/agent";

export function parseTraceFile(filePath: string, format: TraceFormat): TraceInput {
  return parseTraceContent(fs.readFileSync(filePath, "utf8"), format);
}

export function parseTraceContent(raw: string, format: TraceFormat): TraceInput {
  if (format === "jsonl") {
    const events: Trace["events"] = [];
    const lines = raw.split(/\r?\n/);
    for (const [index, rawLine] of lines.entries()) {
      const line = rawLine.trim();
      if (!line) continue;
      let parsed: unknown;
      try {
        parsed = parseStrictJson(line, `JSONL line ${index + 1}`);
      } catch (err) {
        throw new Error(
          `Failed to parse JSONL line ${index + 1}: ${String(err instanceof Error ? err.message : err)}`
        );
      }
      if (typeof parsed !== "object" || parsed === null) {
        throw new Error(`Invalid JSONL line ${index + 1}: expected object`);
      }
      events.push(parsed as Trace["events"][number]);
    }
    assertTraceEvents(events);
    return { events };
  }

  let parsed: unknown;
  try {
    parsed = parseStrictJson(raw, "trace JSON");
  } catch (err) {
    throw new Error(`Failed to parse trace JSON: ${String(err instanceof Error ? err.message : err)}`);
  }

  assertTraceInput(parsed, "cli");
  return parsed;
}

export function parseToolSchema(filePath: string | undefined, snapshot?: Buffer): ToolSchema | undefined {
  if (!filePath) return undefined;
  try {
    const raw = snapshot?.toString("utf8") ?? fs.readFileSync(filePath, "utf8");
    const parsed = parseStrictJson(raw, "tool schema JSON");
    if (!isRecord(parsed)) {
      throw new Error("Tool schema must be an object");
    }
    assertAllowedKeys(parsed, ["tools"], "Tool schema");
    if (!isRecord(parsed.tools)) {
      throw new Error("Tool schema must include object 'tools'");
    }
    for (const [toolName, entry] of Object.entries(parsed.tools)) {
      if (toolName.trim().length === 0) {
        throw new Error("Tool schema tool names must be non-empty");
      }
      if (!isRecord(entry)) {
        throw new Error(`Tool schema entry '${toolName}' must be an object`);
      }
      assertAllowedKeys(entry, ["requiredParams", "allowExtraParams"], `Tool schema entry '${toolName}'`);
      if (
        Object.prototype.hasOwnProperty.call(entry, "requiredParams") &&
        (!Array.isArray(entry.requiredParams) || !entry.requiredParams.every((param) => typeof param === "string"))
      ) {
        throw new Error(`Tool schema entry '${toolName}'.requiredParams must be an array of strings`);
      }
      if (
        Object.prototype.hasOwnProperty.call(entry, "allowExtraParams") &&
        typeof entry.allowExtraParams !== "boolean"
      ) {
        throw new Error(`Tool schema entry '${toolName}'.allowExtraParams must be a boolean`);
      }
    }
    return parsed as unknown as ToolSchema;
  } catch (err) {
    throw new Error(`Failed to read/parse schema file: ${filePath}${err instanceof Error ? ` (${err.message})` : ""}`);
  }
}

export function formatTraceSummary(report: TraceRiskReportV1): string {
  const lines: string[] = [];
  const flagCount = report.flags?.length ?? 0;
  const evidenceCount = report.flags?.reduce((sum, flag) => sum + (flag.evidence?.length ?? 0), 0) ?? 0;
  lines.push(`GOBLINRADAR STATUS  RISK: ${report.score}  ACTION: ${report.action}  F=${flagCount} E=${evidenceCount}`);

  if (!report.flags || report.flags.length === 0) {
    lines.push("FLAGS: none");
  } else {
    report.flags.forEach((flag) => {
      const eventIndices = Array.from(
        new Set((flag.evidence || []).map((evidence) => evidence.eventIndex).filter((idx) => Number.isFinite(idx)))
      ).sort((a, b) => a - b);
      lines.push(`[${flag.id}] severity=${flag.severity} events=[${eventIndices.join(",")}]`);
    });
  }

  return lines.join("\n") + "\n";
}

export function formatTextSummary(report: DegeneracyReportV1): string {
  const lines: string[] = [];
  const flagIds = Array.isArray(report.flags) ? report.flags.slice() : [];
  flagIds.sort((a, b) => String(a).localeCompare(String(b)));
  const riskLabel = (() => {
    switch (report.action_recommendation) {
      case "pass":
        return "PASS";
      case "warn":
        return "WARN";
      case "reask":
      case "rerun":
        return "REASK_OR_RERUN";
      case "deny":
      case "require_approval":
        return "DENY_OR_REQUIRE_APPROVAL";
      default:
        return String(report.action_recommendation || "").toUpperCase() || "UNKNOWN";
    }
  })();
  lines.push(
    `GOBLINRADAR STATUS  RISK: ${riskLabel}(${report.risk_level})  ACTION: ${report.action_recommendation}  F=${flagIds.length} E=${flagIds.length}`
  );

  if (flagIds.length === 0) {
    lines.push("FLAGS: none");
  } else {
    flagIds.forEach((id) => {
      lines.push(`[${id}]`);
    });
  }

  return lines.join("\n") + "\n";
}

function finalizeAnalysis(kind: AnalysisKind, report: NativeReport, summaryText: string): AnalysisResult {
  const verificationResult = mapGoblinRadarReportToVerificationResult(report);
  const exitCode = exitCodeForAction(verificationResult.verdict);
  const envelope: AnalysisEnvelopeV1 = {
    schema_version: ANALYSIS_ENVELOPE_SCHEMA_VERSION,
    kind,
    exit_code: exitCode,
    verdict: verificationResult.verdict,
    score: verificationResult.score,
    subject_hash: verificationResult.subject_hash,
    native_report_schema: verificationResult.native_report_schema,
    native_report_version: verificationResult.native_report_version,
    report,
    verification_result: verificationResult,
  };
  const serializedReport = serializeJson(report);
  const serializedEnvelope = serializeJson(envelope);
  const serializedVerificationResult = serializeJson(verificationResult);

  return {
    kind,
    report,
    serializedReport,
    envelope,
    serializedEnvelope,
    ...(kind === "trace" ? { traceVerdictV2: undefined, serializedTraceVerdictV2: undefined } : {}),
    summaryText,
    exitCode,
    verdict: verificationResult.verdict,
    score: verificationResult.score,
    subjectHash: verificationResult.subject_hash,
    nativeReportSchema: verificationResult.native_report_schema,
    nativeReportVersion: verificationResult.native_report_version,
    flagIds: verificationResult.evidence_summary.flag_ids.slice(),
    verificationResult,
    serializedVerificationResult,
    nativeReportHash: sha256Bytes(serializedReport),
    verificationResultHash: sha256Bytes(serializedVerificationResult),
    summaryHash: sha256Bytes(summaryText),
  };
}

export function analyzeTextContent(answerText: string, promptText?: string): AnalysisResult {
  const report = analyzeText(answerText, promptText);
  return finalizeAnalysis("text", report, formatTextSummary(report));
}

export function analyzeTraceContent(trace: TraceInput, options: RadarGateOptions = {}): AnalysisResult {
  const detailed = runRadarGateDetailed(trace, options);
  const report = detailed.report;
  const analysis = finalizeAnalysis("trace", report, formatTraceSummary(report));
  const traceVerdictV2 = mapTraceReportToTraceVerdictV2(
    report as unknown as GoblinRadarTraceReportLikeV1,
    detailed.trace_integrity as TraceIntegrityV2,
    detailed.trace_event_refs
  );
  return {
    ...analysis,
    traceVerdictV2,
    serializedTraceVerdictV2: serializeJson(traceVerdictV2),
  };
}

export function analyzeTextFile(answerPath: string, promptPath?: string): AnalysisResult {
  let answerText: string;
  try {
    answerText = fs.readFileSync(answerPath, "utf8");
  } catch {
    throw new Error(`Failed to read answer file: ${answerPath}`);
  }

  let promptText: string | undefined;
  if (promptPath) {
    try {
      promptText = fs.readFileSync(promptPath, "utf8");
    } catch {
      throw new Error(`Failed to read prompt file: ${promptPath}`);
    }
  }

  return analyzeTextContent(answerText, promptText);
}

export function analyzeTraceFile(
  tracePath: string,
  traceFormat: TraceFormat,
  schemaPath?: string
): AnalysisResult {
  const trace = parseTraceFile(tracePath, traceFormat);
  const toolSchema = parseToolSchema(schemaPath);
  return analyzeTraceContent(trace, { toolSchema });
}
