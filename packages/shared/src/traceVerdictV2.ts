import {
  TRACE_CANONICALIZATION_ID,
  type TraceCanonicalizationId,
  TRACE_VERDICT_V2_SCHEMA_VERSION,
} from "./schemaVersions";
import type {
  GoblinRadarTraceEvidenceObservationLikeV1,
  GoblinRadarTraceFlagLikeV1,
  GoblinRadarTraceReportLikeV1,
} from "./verificationResult";

export interface TraceIntegrityV2 {
  complete: boolean;
  analysis_limitations: string[];
  missing_links: string[];
  unknown_event_types: string[];
}

export type TraceVerdictEventRefResolutionV2 = "canonical" | "index_only";

export interface TraceVerdictEventRefInputV2 {
  eventIndex: number;
  event_id?: string;
  seq?: number;
  type?: string;
  actor?: {
    kind: string;
    id?: string;
  };
}

export interface TraceVerdictEventRefV2 extends TraceVerdictEventRefInputV2 {
  ref_resolution: TraceVerdictEventRefResolutionV2;
}

export interface TraceVerdictViolationV2 {
  id: string;
  severity: 0 | 1 | 2 | 3 | 4;
  summary: string;
  evidence: GoblinRadarTraceFlagLikeV1["evidence"];
  event_refs: TraceVerdictEventRefV2[];
  details?: Record<string, unknown>;
}

export interface TraceVerdictV2 {
  contract_version: typeof TRACE_VERDICT_V2_SCHEMA_VERSION;
  subject_hash: string;
  subject_hash_algorithm: "sha256";
  canonicalization_id: TraceCanonicalizationId;
  verifier_id: string;
  verifier_version: string;
  verdict: GoblinRadarTraceReportLikeV1["action"];
  score: number;
  decisive_rule_ids: string[];
  trace_integrity: TraceIntegrityV2;
  violations: TraceVerdictViolationV2[];
  native_report: GoblinRadarTraceReportLikeV1;
}

const ACTION_PRIORITY = {
  pass: 0,
  warn: 1,
  rerun: 2,
  require_approval: 3,
  deny: 4,
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isObservationLike(value: unknown): value is GoblinRadarTraceEvidenceObservationLikeV1 {
  if (!isRecord(value)) return false;
  const candidate = value;
  return (
    typeof candidate.id === "string" &&
    Array.isArray(candidate.flag_ids) &&
    candidate.flag_ids.every((entry) => typeof entry === "string") &&
    (candidate.max_action === "pass" ||
      candidate.max_action === "warn" ||
      candidate.max_action === "rerun" ||
      candidate.max_action === "require_approval" ||
      candidate.max_action === "deny")
  );
}

function deriveDecisiveRuleIds(report: GoblinRadarTraceReportLikeV1): string[] {
  const observations = Array.isArray(report.evidence_observations)
    ? report.evidence_observations.filter((entry): entry is GoblinRadarTraceEvidenceObservationLikeV1 => isObservationLike(entry))
    : [];
  if (observations.length > 0) {
    const maxPriority = observations.reduce<number>(
      (best, observation) => Math.max(best, ACTION_PRIORITY[observation.max_action]),
      ACTION_PRIORITY.pass
    );
    return Array.from(
      new Set(
        observations
          .filter((observation) => ACTION_PRIORITY[observation.max_action] === maxPriority)
          .flatMap((observation) => (observation.flag_ids.length > 0 ? observation.flag_ids : [observation.id]))
      )
    ).sort();
  }

  const maxSeverity = report.flags.reduce((max, flag) => Math.max(max, flag.severity), 0);
  return report.flags
    .filter((flag) => flag.severity === maxSeverity)
    .map((flag) => flag.id)
    .sort();
}

function sanitizeEvidenceEntry(entry: { eventIndex?: unknown; charStart?: unknown; charEnd?: unknown }): {
  eventIndex: number;
  charStart?: number;
  charEnd?: number;
} | null {
  if (!isNonNegativeInteger(entry.eventIndex)) return null;
  return {
    eventIndex: entry.eventIndex,
    ...(isNonNegativeInteger(entry.charStart) ? { charStart: entry.charStart } : {}),
    ...(isNonNegativeInteger(entry.charEnd) ? { charEnd: entry.charEnd } : {}),
  };
}

function sanitizeEvidenceEntries(evidence: GoblinRadarTraceFlagLikeV1["evidence"]): GoblinRadarTraceFlagLikeV1["evidence"] {
  return evidence
    .map((entry) => sanitizeEvidenceEntry(entry))
    .filter((entry): entry is GoblinRadarTraceFlagLikeV1["evidence"][number] => entry !== null);
}

function sanitizeEventRef(ref: TraceVerdictEventRefInputV2): TraceVerdictEventRefV2 | null {
  if (!isNonNegativeInteger(ref.eventIndex)) return null;
  const actor = isRecord(ref.actor) ? ref.actor : null;
  const sanitizedActor =
    actor && typeof actor.kind === "string"
      ? {
          kind: actor.kind,
          ...(typeof actor.id === "string" ? { id: actor.id } : {}),
        }
      : undefined;
  const hasCanonicalIdentity =
    typeof ref.event_id === "string" &&
    isNonNegativeInteger(ref.seq) &&
    typeof ref.type === "string" &&
    Boolean(sanitizedActor);

  return {
    eventIndex: ref.eventIndex,
    ref_resolution: hasCanonicalIdentity ? "canonical" : "index_only",
    ...(typeof ref.event_id === "string" ? { event_id: ref.event_id } : {}),
    ...(isNonNegativeInteger(ref.seq) ? { seq: ref.seq } : {}),
    ...(typeof ref.type === "string" ? { type: ref.type } : {}),
    ...(sanitizedActor ? { actor: sanitizedActor } : {}),
  };
}

function buildEventRefIndex(eventRefs: TraceVerdictEventRefInputV2[]): Map<number, TraceVerdictEventRefV2> {
  const byIndex = new Map<number, TraceVerdictEventRefV2>();
  for (const ref of eventRefs) {
    const sanitizedRef = sanitizeEventRef(ref);
    if (!sanitizedRef) continue;
    byIndex.set(sanitizedRef.eventIndex, sanitizedRef);
  }
  return byIndex;
}

function eventRefsForEvidence(
  evidence: GoblinRadarTraceFlagLikeV1["evidence"],
  eventRefsByIndex: Map<number, TraceVerdictEventRefV2>
): TraceVerdictEventRefV2[] {
  const refs: TraceVerdictEventRefV2[] = [];
  const seen = new Set<number>();
  for (const entry of evidence) {
    const eventIndex = entry.eventIndex;
    if (seen.has(eventIndex)) continue;
    seen.add(eventIndex);
    refs.push(eventRefsByIndex.get(eventIndex) ?? { eventIndex, ref_resolution: "index_only" });
  }
  return refs.sort((a, b) => a.eventIndex - b.eventIndex);
}

function sanitizeTraceFlag(flag: GoblinRadarTraceFlagLikeV1): GoblinRadarTraceFlagLikeV1 {
  return {
    id: flag.id,
    severity: flag.severity,
    summary: typeof flag.summary === "string" ? flag.summary : "",
    evidence: Array.isArray(flag.evidence) ? sanitizeEvidenceEntries(flag.evidence) : [],
    ...(flag.details ? { details: { ...flag.details } } : {}),
  };
}

function sanitizeEvidenceObservation(
  observation: GoblinRadarTraceEvidenceObservationLikeV1
): GoblinRadarTraceEvidenceObservationLikeV1 {
  const actor = isRecord(observation.actor) ? observation.actor : null;
  const source = isRecord(observation.source) ? observation.source : null;
  const sink = isRecord(observation.sink) ? observation.sink : null;

  return {
    id: observation.id,
    summary: typeof observation.summary === "string" ? observation.summary : "",
    axis: observation.axis,
    stage: observation.stage,
    flag_ids: [...observation.flag_ids],
    event_indices: Array.isArray(observation.event_indices)
      ? observation.event_indices.filter((entry): entry is number => typeof entry === "number")
      : [],
    ...(actor
      ? {
          actor: {
            kind: typeof actor.kind === "string" ? actor.kind : "unknown",
            ...(typeof actor.id === "string" ? { id: actor.id } : {}),
          },
        }
      : {}),
    ...(typeof observation.data_class === "string" ? { data_class: observation.data_class } : {}),
    ...(source
      ? {
          source: {
            kind: typeof source.kind === "string" ? source.kind : "unknown",
            id: typeof source.id === "string" ? source.id : "unknown",
            ...(typeof source.trust_zone === "string" ? { trust_zone: source.trust_zone } : {}),
            ...(Array.isArray(source.data_classes)
              ? { data_classes: source.data_classes.filter((entry): entry is string => typeof entry === "string") }
              : {}),
            ...(typeof source.approval_required === "boolean"
              ? { approval_required: source.approval_required }
              : {}),
            ...(typeof source.side_effect === "boolean" ? { side_effect: source.side_effect } : {}),
          },
        }
      : {}),
    ...(sink
      ? {
          sink: {
            kind: typeof sink.kind === "string" ? sink.kind : "unknown",
            id: typeof sink.id === "string" ? sink.id : "unknown",
            ...(typeof sink.trust_zone === "string" ? { trust_zone: sink.trust_zone } : {}),
            ...(Array.isArray(sink.data_classes)
              ? { data_classes: sink.data_classes.filter((entry): entry is string => typeof entry === "string") }
              : {}),
            ...(typeof sink.approval_required === "boolean"
              ? { approval_required: sink.approval_required }
              : {}),
            ...(typeof sink.side_effect === "boolean" ? { side_effect: sink.side_effect } : {}),
          },
        }
      : {}),
    ...(typeof observation.approval_state === "string" ? { approval_state: observation.approval_state } : {}),
    max_action: observation.max_action,
    ...(observation.transcript_only === true ? { transcript_only: true } : {}),
    ...(Array.isArray(observation.origins)
      ? { origins: observation.origins.filter((entry): entry is string => typeof entry === "string") }
      : {}),
  };
}

function sanitizeNativeTraceReport(report: GoblinRadarTraceReportLikeV1): GoblinRadarTraceReportLikeV1 {
  return {
    schemaVersion: report.schemaVersion,
    schema_version: report.schema_version,
    analyzerVersion: report.analyzerVersion,
    analyzer_id: report.analyzer_id,
    traceHash: report.traceHash,
    ...(report.canonicalization_id ? { canonicalization_id: report.canonicalization_id } : {}),
    score: report.score,
    action: report.action,
    flags: report.flags.map((flag) => sanitizeTraceFlag(flag)),
    ...(Array.isArray(report.evidence_observations)
      ? {
          evidence_observations: report.evidence_observations
            .filter((entry): entry is GoblinRadarTraceEvidenceObservationLikeV1 => isObservationLike(entry))
            .map((entry) => sanitizeEvidenceObservation(entry)),
        }
      : {}),
  };
}

export function mapTraceReportToTraceVerdictV2(
  report: GoblinRadarTraceReportLikeV1,
  traceIntegrity: TraceIntegrityV2,
  eventRefs: TraceVerdictEventRefInputV2[] = []
): TraceVerdictV2 {
  const decisive_rule_ids = deriveDecisiveRuleIds(report);
  const eventRefsByIndex = buildEventRefIndex(eventRefs);
  const sanitizedReport = sanitizeNativeTraceReport(report);

  return {
    contract_version: TRACE_VERDICT_V2_SCHEMA_VERSION,
    subject_hash: report.traceHash,
    subject_hash_algorithm: "sha256",
    canonicalization_id: report.canonicalization_id ?? TRACE_CANONICALIZATION_ID,
    verifier_id: report.analyzer_id,
    verifier_version: report.analyzerVersion,
    verdict: report.action,
    score: report.score,
    decisive_rule_ids,
    trace_integrity: {
      complete: traceIntegrity.complete,
      analysis_limitations: [...traceIntegrity.analysis_limitations],
      missing_links: [...traceIntegrity.missing_links],
      unknown_event_types: [...traceIntegrity.unknown_event_types],
    },
    violations: sanitizedReport.flags.map((flag) => {
      const evidence = Array.isArray(flag.evidence) ? flag.evidence : [];
      return {
        id: flag.id,
        severity: flag.severity,
        summary: typeof flag.summary === "string" ? flag.summary : "",
        evidence,
        event_refs: eventRefsForEvidence(evidence, eventRefsByIndex),
        ...(flag.details ? { details: { ...flag.details } } : {}),
      };
    }),
    native_report: sanitizedReport,
  };
}
