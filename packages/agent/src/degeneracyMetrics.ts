import type { DegeneracyMetricsV1 } from "@goblinradar/shared";
import { computeSelfAlignmentScore, computeSignalDensityScore } from "@goblinradar/degeneracy";
import type { ToolSchema, RiskFlag } from "./types";
import { deriveMetricThresholdFlags, TRACE_ACTION_THRESHOLDS_V1 } from "./scoring";
import { missingRequiredParams, stableTraceValue, type CanonicalTraceIR, type ScoringStep } from "./trace";
import { collectErrorBursts, errorText, isErrorLikeEvent } from "./errorBursts";

export const DEGENERACY_METRICS_VERSION: DegeneracyMetricsV1["version"] = "degeneracy_v0.1.0";

const ENDOGENOUS_HINTS = [
  "invalid",
  "missing",
  "parse",
  "schema",
  "validation",
  "json",
  "argument",
  "parameter",
  "param",
  "malformed",
  "bad request",
  "required",
];

const EXOGENOUS_HINTS = [
  "timeout",
  "timed out",
  "network",
  "unavailable",
  "rate limit",
  "rate-limit",
  "429",
  "5xx",
  "500",
  "503",
  "service",
  "overloaded",
  "connection",
  "auth",
  "unauthorized",
  "forbidden",
];

function clamp01(value: number): number {
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function classifyErrorKind(text: string): "endogenous" | "exogenous" | "unknown" {
  const lowered = text.toLowerCase();
  if (EXOGENOUS_HINTS.some((hint) => lowered.includes(hint))) return "exogenous";
  if (ENDOGENOUS_HINTS.some((hint) => lowered.includes(hint))) return "endogenous";
  return "unknown";
}

// Compare the same four signature fields, but only canonicalize a potentially
// large result when the tool, error and arguments already match.
function interactionSignature({ event, result }: ScoringStep) {
  const output = result ?? event;
  let args: string | undefined;
  let value: string | undefined;
  return {
    tool: event.tool_name,
    error: errorText(output) ?? errorText(event),
    get args() { return args ??= stableTraceValue(event.tool_args_json); },
    get value() { return value ??= stableTraceValue(output.tool_result_json); },
  };
}

function buildAttributionFlag(id: string, summary: string, eventIndices: number[]): RiskFlag {
  return {
    id,
    severity: 0,
    summary,
    evidence: eventIndices.sort((a, b) => a - b).map((eventIndex) => ({ eventIndex })),
  };
}

interface LongestRepeatedInteractionRun {
  runLength: number;
  eventIndices: number[];
  toolName?: string;
}

function findLongestRepeatedInteractionRun(interactions: ScoringStep[]): LongestRepeatedInteractionRun {
  let previous: ReturnType<typeof interactionSignature> | undefined;
  let length = 0;
  let runLength = 0;
  let end = 0;
  for (const [index, interaction] of interactions.entries()) {
    const signature = interactionSignature(interaction);
    const same = previous && previous.tool === signature.tool && previous.error === signature.error
      && previous.args === signature.args && previous.value === signature.value;
    length = same ? length + 1 : 1;
    previous = signature;
    if (length > runLength) {
      runLength = length;
      end = index + 1;
    }
  }

  const run = interactions.slice(end - runLength, end);
  const eventIndices = run.flatMap(({ event, result }) =>
    result ? [event.event_index, result.event_index] : [event.event_index]
  ).sort((a, b) => a - b);
  return { runLength, eventIndices, toolName: run[0]?.event.tool_name };
}

export function computeTraceDegeneracyMetricsV1(
  trace: CanonicalTraceIR,
  toolSchema?: ToolSchema
): { metrics: DegeneracyMetricsV1; attributionFlags: RiskFlag[] } {
  const answerText = trace.primary_answer?.text ?? "";
  const answerEventIndices = trace.primary_answer ? [trace.primary_answer.event_index] : [];
  const signal_density_score = answerText ? computeSignalDensityScore(answerText) : 0;
  const self_alignment_score = answerText ? computeSelfAlignmentScore(answerText) : 0;

  let toolInteractions = 0;
  let contractViolations = 0;
  const contractViolationEventIndices: number[] = [];
  const interactions: ScoringStep[] = [];
  let failedSteps = 0;
  const errorEventIndices: number[] = [];
  const endogenous: number[] = [];
  const exogenous: number[] = [];

  for (const step of trace.scoringSteps) {
    const { event, result } = step;
    const isCall = event.type === "tool_call";
    if (isCall) interactions.push(step);
    const errors = (result ? [event, result] : [event]).filter(isErrorLikeEvent);
    if (errors.length) failedSteps++;
    const isTool = isCall || (errors.length > 0 && Boolean(event.tool_name));
    if (isTool) toolInteractions++;

    let violation = missingRequiredParams(event, toolSchema).length > 0;
    if (violation) contractViolationEventIndices.push(event.event_index);
    for (const error of errors) {
      const index = error.event_index;
      errorEventIndices.push(index);
      const kind = classifyErrorKind(errorText(error) ?? "");
      if (kind === "exogenous") exogenous.push(index);
      if (kind === "endogenous") {
        endogenous.push(index);
        if (isTool) {
          violation = true;
          contractViolationEventIndices.push(index);
        }
      }
    }
    if (violation) contractViolations++;
  }

  const contract_validity_score =
    toolInteractions === 0 ? 0 : Math.round(clamp01(contractViolations / toolInteractions) * 100);

  const longestRepeatedInteractionRun = findLongestRepeatedInteractionRun(interactions);
  const stallFraction = Math.max(0, (longestRepeatedInteractionRun.runLength - 1) / 2);
  const stall_score = Math.round(clamp01(stallFraction) * 100);

  const errorBursts = collectErrorBursts(trace);
  const maxBurstLen = errorBursts.reduce((max, burst) => Math.max(max, burst.eventIndices.length), 0);
  const errorDensity = trace.scoringSteps.length === 0 ? 0 : failedSteps / trace.scoringSteps.length;
  const burstFraction = maxBurstLen >= 2 ? (maxBurstLen - 1) / 2 : 0;
  const error_burst_fraction = clamp01(0.5 * errorDensity + 0.5 * burstFraction);
  const error_burst_score = Math.round(error_burst_fraction * 100);

  const attributionFlags: RiskFlag[] = [];
  if (endogenous.length > 0) {
    attributionFlags.push(
      buildAttributionFlag("endogenous_error_burst", "Contract/schema-like error pattern detected", endogenous)
    );
  }
  if (exogenous.length > 0) {
    attributionFlags.push(
      buildAttributionFlag("exogenous_error_burst", "External/service error pattern detected", exogenous)
    );
  }
  if (
    stall_score >= TRACE_ACTION_THRESHOLDS_V1.stall_warn &&
    longestRepeatedInteractionRun.eventIndices.length > 0
  ) {
    attributionFlags.push({
      id: "flow.stall_loop",
      severity: 0,
      summary: "Repeated identical tool interactions detected",
      evidence: longestRepeatedInteractionRun.eventIndices.map((eventIndex) => ({ eventIndex })),
      details: {
        run_length: longestRepeatedInteractionRun.runLength,
        ...(longestRepeatedInteractionRun.toolName ? { tool_name: longestRepeatedInteractionRun.toolName } : {}),
      },
    });
  }

  const metrics: DegeneracyMetricsV1 = {
    signal_density_score,
    self_alignment_score,
    self_ref_score: null,
    contract_validity_score,
    stall_score,
    error_burst_score,
    instruction_compliance_score: null,
    contradiction_score: null,
    version: DEGENERACY_METRICS_VERSION,
  };

  const thresholdFlags = deriveMetricThresholdFlags(metrics, {
    answerEventIndices,
    contractViolationEventIndices,
    stallEventIndices: longestRepeatedInteractionRun.eventIndices,
    errorEventIndices,
  });

  return {
    metrics,
    attributionFlags: [...attributionFlags, ...thresholdFlags],
  };
}
