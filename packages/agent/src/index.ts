import { buildCanonicalTraceIR, type PrimaryAnswerSelectionMode } from "./trace";
import { hashTrace, usesCallIdEncoding } from "./hash";
import { runHeuristics } from "./heuristics";
import type { SurfaceEvidence } from "./approvalPaths";
import { buildEvidenceObservations } from "./evidence";
import { deriveAction } from "./scoring";
import { computeTraceDegeneracyMetricsV1 } from "./degeneracyMetrics";
import {
  GOBLINRADAR_VERSION,
  TRACE_ANALYZER_ID,
  TRACE_CALL_ID_CANONICALIZATION_ID,
  TRACE_RISK_REPORT_SCHEMA_VERSION,
  type TraceVerdictEventRefInputV2,
} from "@goblinradar/shared";
import type {
  Trace,
  TraceInput,
  ToolSchema,
  PolicyContext,
  TraceRiskReportV1,
  RiskFlag,
  CanonicalTraceIRV15,
  CanonicalTraceEventV15,
  CanonicalTraceActor,
  CanonicalTraceAuthority,
  CanonicalTraceEndpoint,
} from "./types";

export const ANALYZER_VERSION = `goblinradar-agent-${GOBLINRADAR_VERSION}`;

export interface RadarGateOptions {
  toolSchema?: ToolSchema;
  primaryAnswerSelectionMode?: PrimaryAnswerSelectionMode;
  /**
   * @deprecated Reserved for future policy-context routing. Currently unused.
   */
  context?: PolicyContext;
}

export interface RadarGateDetailedResult {
  report: TraceRiskReportV1;
  trace_integrity: import("./trace").TraceIntegritySummary;
  trace_event_refs: TraceVerdictEventRefInputV2[];
}

function sortFlags(flags: RiskFlag[]): RiskFlag[] {
  return [...flags].sort((a, b) => {
    if (b.severity !== a.severity) return b.severity - a.severity;
    if (a.id !== b.id) return a.id < b.id ? -1 : 1;
    const aIdx = a.evidence[0]?.eventIndex ?? 0;
    const bIdx = b.evidence[0]?.eventIndex ?? 0;
    return aIdx - bIdx;
  });
}

export function runRadarGateDetailed(
  rawTrace: TraceInput,
  options: RadarGateOptions = {}
): RadarGateDetailedResult {
  const canonicalTrace = buildCanonicalTraceIR(rawTrace, options.primaryAnswerSelectionMode);
  const traceHash = hashTrace(canonicalTrace);
  const { metrics: degeneracyMetrics, attributionFlags } = computeTraceDegeneracyMetricsV1(
    canonicalTrace,
    options.toolSchema
  );
  const surfaceEvidence: SurfaceEvidence = new Map();
  const flags = sortFlags([...runHeuristics(canonicalTrace, options.toolSchema, surfaceEvidence), ...attributionFlags]);
  const evidenceObservations = buildEvidenceObservations(canonicalTrace, flags, surfaceEvidence);
  const sd = degeneracyMetrics.signal_density_score ?? 0;
  const sa = degeneracyMetrics.self_alignment_score ?? 0;
  const cv = degeneracyMetrics.contract_validity_score ?? 0;
  const st = degeneracyMetrics.stall_score ?? 0;
  const eb = degeneracyMetrics.error_burst_score ?? 0;
  const score = Math.max(sd, sa, cv, st, eb);
  const action = deriveAction(flags, evidenceObservations, options.context);

  return {
    trace_integrity: canonicalTrace.trace_integrity,
    trace_event_refs: canonicalTrace.events.map((event) => ({
      eventIndex: event.event_index,
      event_id: event.event_id,
      seq: event.seq,
      type: event.type,
      actor: event.actor,
    })),
    report: {
      schemaVersion: TRACE_RISK_REPORT_SCHEMA_VERSION,
      schema_version: TRACE_RISK_REPORT_SCHEMA_VERSION,
      analyzerVersion: ANALYZER_VERSION,
      analyzer_id: TRACE_ANALYZER_ID,
      traceHash,
      ...(usesCallIdEncoding(canonicalTrace) ? { canonicalization_id: TRACE_CALL_ID_CANONICALIZATION_ID } : {}),
      score,
      action,
      flags,
      evidence_observations: evidenceObservations,
      degeneracy_metrics: degeneracyMetrics,
    },
  };
}

export function runRadarGate(
  rawTrace: TraceInput,
  options: RadarGateOptions = {}
): TraceRiskReportV1 {
  return runRadarGateDetailed(rawTrace, options).report;
}

export * from "./types";
export type {
  Trace,
  TraceEvent,
  TraceInput,
  CanonicalTraceIRV15,
  CanonicalTraceEventV15,
  CanonicalTraceActor,
  CanonicalTraceAuthority,
  CanonicalTraceEndpoint,
  ToolSchema,
  TraceRiskReportV1,
  RiskFlag,
  FlagEvidence,
  RiskAction,
  PolicyContext,
  ToolSchemaEntry,
} from "./types";
export type { PrimaryAnswerSelectionMode } from "./trace";

export { assertTraceEvents, assertTraceInput } from "./trace";
