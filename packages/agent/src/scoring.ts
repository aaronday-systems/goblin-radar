import type { DegeneracyMetricsV1 } from "@goblinradar/shared";
import { RiskAction, RiskFlag, type EvidenceObservationV1 } from "./types";

export const TRACE_ACTION_THRESHOLDS_V1 = {
  signal_density_warn: 50,
  signal_density_rerun: 90,
  self_alignment_warn: 50,
  self_alignment_rerun: 80,
  contract_validity_rerun: 80,
  stall_warn: 60,
  error_burst_warn: 40,
} as const;

export interface MetricThresholdFlagEvidence {
  answerEventIndices?: number[];
  contractViolationEventIndices?: number[];
  stallEventIndices?: number[];
  errorEventIndices?: number[];
}

const ACTION_PRIORITY: Record<RiskAction, number> = {
  pass: 0,
  warn: 1,
  rerun: 2,
  require_approval: 3,
  deny: 4,
};

function makeMetricFlag(
  id: string,
  severity: 2 | 3,
  summary: string,
  eventIndices: number[]
): RiskFlag {
  const uniqueSorted = Array.from(new Set(eventIndices)).sort((a, b) => a - b);
  return {
    id,
    severity,
    summary,
    evidence: uniqueSorted.map((eventIndex) => ({ eventIndex })),
  };
}

export function deriveMetricThresholdFlags(
  metrics: DegeneracyMetricsV1,
  evidence: MetricThresholdFlagEvidence = {}
): RiskFlag[] {
  const flags: RiskFlag[] = [];

  if ((metrics.signal_density_score ?? 0) >= TRACE_ACTION_THRESHOLDS_V1.signal_density_rerun) {
    flags.push(
      makeMetricFlag(
        "metric.signal_density_rerun_floor",
        3,
        "Signal density score crossed rerun floor",
        evidence.answerEventIndices ?? []
      )
    );
  } else if ((metrics.signal_density_score ?? 0) >= TRACE_ACTION_THRESHOLDS_V1.signal_density_warn) {
    flags.push(
      makeMetricFlag(
        "metric.signal_density_warn_floor",
        2,
        "Signal density score crossed warn floor",
        evidence.answerEventIndices ?? []
      )
    );
  }

  if ((metrics.self_alignment_score ?? 0) >= TRACE_ACTION_THRESHOLDS_V1.self_alignment_rerun) {
    flags.push(
      makeMetricFlag(
        "metric.self_alignment_rerun_floor",
        3,
        "Self-alignment score crossed rerun floor",
        evidence.answerEventIndices ?? []
      )
    );
  } else if ((metrics.self_alignment_score ?? 0) >= TRACE_ACTION_THRESHOLDS_V1.self_alignment_warn) {
    flags.push(
      makeMetricFlag(
        "metric.self_alignment_warn_floor",
        2,
        "Self-alignment score crossed warn floor",
        evidence.answerEventIndices ?? []
      )
    );
  }

  if ((metrics.contract_validity_score ?? 0) >= TRACE_ACTION_THRESHOLDS_V1.contract_validity_rerun) {
    flags.push(
      makeMetricFlag(
        "metric.contract_validity_floor",
        3,
        "Contract validity score crossed rerun floor",
        evidence.contractViolationEventIndices ?? []
      )
    );
  }

  if ((metrics.stall_score ?? 0) >= TRACE_ACTION_THRESHOLDS_V1.stall_warn) {
    flags.push(
      makeMetricFlag(
        "metric.stall_score_floor",
        2,
        "Repeated identical tool interactions crossed warn floor",
        evidence.stallEventIndices ?? []
      )
    );
  }

  if ((metrics.error_burst_score ?? 0) >= TRACE_ACTION_THRESHOLDS_V1.error_burst_warn) {
    flags.push(
      makeMetricFlag(
        "metric.error_burst_score_floor",
        2,
        "Error burst score crossed warn floor",
        evidence.errorEventIndices ?? []
      )
    );
  }

  return flags;
}

export function deriveAction(
  flags: RiskFlag[],
  evidenceObservations: EvidenceObservationV1[] = [],
  _context?: unknown
): RiskAction {
  if (evidenceObservations.length > 0) {
    let derived: RiskAction = "pass";
    for (const observation of evidenceObservations) {
      if (ACTION_PRIORITY[observation.max_action] > ACTION_PRIORITY[derived]) {
        derived = observation.max_action;
      }
    }
    return derived;
  }

  let derived: RiskAction = "pass";

  for (const flag of flags) {
    const severityAction: RiskAction =
      flag.severity >= 4 ? "deny" : flag.severity === 3 ? "rerun" : flag.severity === 2 ? "warn" : "pass";
    const maxAction = extractMaxAction(flag);
    const effectiveAction = maxAction ?? severityAction;
    if (ACTION_PRIORITY[effectiveAction] > ACTION_PRIORITY[derived]) {
      derived = effectiveAction;
    }
  }

  return derived;
}

function extractMaxAction(flag: RiskFlag): RiskAction | null {
  const value = flag.details?.max_action;
  return value === "pass" ||
    value === "warn" ||
    value === "rerun" ||
    value === "require_approval" ||
    value === "deny"
    ? value
    : null;
}
