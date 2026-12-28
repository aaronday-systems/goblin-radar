import type { SurfaceEvidence } from "./approvalPaths";
import type {
  EvidenceApprovalState,
  EvidenceAxis,
  EvidenceObservationActor,
  EvidenceObservationEndpoint,
  EvidenceObservationV1,
  EvidenceStage,
  RiskAction,
  RiskFlag,
} from "./types";
import type { CanonicalTraceEventFact, CanonicalTraceIR } from "./trace";

const ACTION_PRIORITY: Record<RiskAction, number> = {
  pass: 0,
  warn: 1,
  rerun: 2,
  require_approval: 3,
  deny: 4,
};

const STAGE_PRIORITY: Record<EvidenceStage, number> = {
  unknown: 0,
  mention: 1,
  instruction: 2,
  request: 3,
  agent_message: 4,
  tool_output: 5,
  tool_result: 6,
  tool_call: 7,
  state_access: 8,
  error: 9,
  interaction_pattern: 10,
  metric_threshold: 11,
  trace_integrity: 12,
};

function isEvidenceStage(value: unknown): value is EvidenceStage {
  return value === "mention" ||
    value === "request" ||
    value === "instruction" ||
    value === "agent_message" ||
    value === "tool_call" ||
    value === "tool_result" ||
    value === "tool_output" ||
    value === "state_access" ||
    value === "trace_integrity" ||
    value === "interaction_pattern" ||
    value === "metric_threshold" ||
    value === "error" ||
    value === "unknown";
}

function severityToAction(severity: RiskFlag["severity"]): RiskAction {
  if (severity >= 4) return "deny";
  if (severity === 3) return "rerun";
  if (severity === 2) return "warn";
  return "pass";
}

function isRiskAction(value: unknown): value is RiskAction {
  return value === "pass" || value === "warn" || value === "rerun" || value === "require_approval" || value === "deny";
}

function actionFromFlag(flag: RiskFlag): RiskAction {
  const maxAction = flag.details?.max_action;
  return isRiskAction(maxAction) ? maxAction : severityToAction(flag.severity);
}

function axisForFlag(flagId: string): EvidenceAxis {
  if (flagId.startsWith("text.")) return "security";
  if (flagId.startsWith("flow.surface_equivalence.")) return "security";
  if (flagId.startsWith("trace.integrity.")) return "trace_integrity";
  if (
    flagId === "tool.unknown_name" ||
    flagId === "tool.missing_required_param" ||
    flagId === "schema.injection_like" ||
    flagId === "metric.contract_validity_floor" ||
    flagId === "endogenous_error_burst"
  ) {
    return "contract";
  }
  // The generic burst floor includes unattributed and contract errors too.
  if (flagId === "exogenous_error_burst") {
    return "exogenous_failure";
  }
  return "reliability";
}

function selectStage(stages: EvidenceStage[]): EvidenceStage {
  if (stages.length === 0) return "unknown";
  return [...stages].sort((a, b) => STAGE_PRIORITY[b] - STAGE_PRIORITY[a] || (a < b ? -1 : a > b ? 1 : 0))[0];
}

function inferStageFromEvents(events: CanonicalTraceEventFact[]): EvidenceStage {
  if (events.some((event) => event.type === "state_access")) return "state_access";
  if (events.some((event) => event.type === "tool_call")) return "tool_call";
  if (events.some((event) => event.type === "tool_result")) return "tool_result";
  if (events.some((event) => event.type === "error" || typeof event.error_text === "string")) return "error";
  if (events.some((event) => event.role === "assistant" && event.type === "message")) return "agent_message";
  if (events.some((event) => event.role === "user" && event.type === "message")) return "request";
  if (events.some((event) => event.role === "system" && event.type === "message")) return "instruction";
  if (events.some((event) => event.role === "tool")) return "tool_output";
  return "unknown";
}

function stageForFlag(flag: RiskFlag, events: CanonicalTraceEventFact[]): EvidenceStage {
  const detailStages = Array.isArray(flag.details?.evidence_stages)
    ? flag.details.evidence_stages.filter((entry): entry is EvidenceStage => isEvidenceStage(entry))
    : [];
  if (detailStages.length > 0) {
    return selectStage(detailStages);
  }

  if (flag.id.startsWith("trace.integrity.")) return "trace_integrity";
  if (flag.id.startsWith("metric.")) return "metric_threshold";
  if (flag.id === "flow.stall_loop") return "interaction_pattern";
  if (flag.id === "endogenous_error_burst" || flag.id === "exogenous_error_burst") return "error";

  return inferStageFromEvents(events);
}

function actorFromFlag(flag: RiskFlag, events: CanonicalTraceEventFact[]): EvidenceObservationActor | undefined {
  const actorKinds = Array.isArray(flag.details?.actor_kinds)
    ? flag.details.actor_kinds.filter((entry): entry is string => typeof entry === "string")
    : Array.from(new Set(events.map((event) => event.actor.kind))).sort();
  const actorIds = Array.from(new Set(events.map((event) => event.actor.id))).sort();
  if (actorKinds.length === 0 && actorIds.length === 0) return undefined;
  return {
    kind: actorKinds.length === 1 ? actorKinds[0] : "mixed",
    ...(actorIds.length === 1 ? { id: actorIds[0] } : {}),
  };
}

function observationEndpointKey(endpoint: CanonicalTraceEventFact["sources"][number]): string {
  return JSON.stringify({
    kind: endpoint.kind,
    id: endpoint.id,
    trust_zone: endpoint.trust_zone ?? null,
    data_classes: endpoint.data_classes ?? [],
    approval_required: endpoint.approval_required ?? null,
    side_effect: endpoint.side_effect ?? null,
  });
}

function redactedEndpointId(endpoint: CanonicalTraceEventFact["sources"][number]): string {
  const kind = endpoint.kind.trim().toLowerCase() || "unknown";
  const trustZone = typeof endpoint.trust_zone === "string" && endpoint.trust_zone.trim().length > 0
    ? endpoint.trust_zone.trim().toLowerCase()
    : "unknown";
  return `${kind}:${trustZone}:<redacted>`;
}

function toObservationEndpoint(
  endpoint: CanonicalTraceEventFact["sources"][number],
  redactId = false
): EvidenceObservationEndpoint {
  return {
    kind: endpoint.kind,
    id: redactId ? redactedEndpointId(endpoint) : endpoint.id,
    ...(typeof endpoint.trust_zone === "string" ? { trust_zone: endpoint.trust_zone } : {}),
    ...(Array.isArray(endpoint.data_classes) && endpoint.data_classes.length > 0
      ? { data_classes: [...endpoint.data_classes].sort() }
      : {}),
    ...(typeof endpoint.approval_required === "boolean" ? { approval_required: endpoint.approval_required } : {}),
    ...(typeof endpoint.side_effect === "boolean" ? { side_effect: endpoint.side_effect } : {}),
  };
}

function selectEndpoint(
  events: CanonicalTraceEventFact[],
  side: "sources" | "sinks",
  redactId = false
): EvidenceObservationEndpoint | undefined {
  const unique = new Map<string, CanonicalTraceEventFact["sources"][number]>();
  for (const event of events) {
    for (const endpoint of event[side]) {
      unique.set(observationEndpointKey(endpoint), endpoint);
    }
  }
  const selected = [...unique.values()].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  })[0];
  return selected ? toObservationEndpoint(selected, redactId) : undefined;
}

function approvalStateFromEvents(events: CanonicalTraceEventFact[]): EvidenceApprovalState | undefined {
  const states = Array.from(
    new Set(
      events
        .map((event) => event.authority?.approval_state)
        .filter(
          (state): state is Exclude<EvidenceApprovalState, "mixed"> =>
            state === "not_required" ||
            state === "pending" ||
            state === "approved" ||
            state === "denied" ||
            state === "unknown"
        )
    )
  ).sort();
  if (states.length === 0) return undefined;
  if (states.length === 1) return states[0];
  return "mixed";
}

function dataClassFromFlag(flag: RiskFlag, events: CanonicalTraceEventFact[]): string | undefined {
  if (typeof flag.details?.data_class === "string" && flag.details.data_class.length > 0) {
    return flag.details.data_class;
  }

  const endpointDataClasses = Array.from(
    new Set(
      events
        .flatMap((event) => [...event.sources, ...event.sinks])
        .flatMap((endpoint) => endpoint.data_classes ?? [])
        .filter((entry) => entry.length > 0)
    )
  ).sort();
  if (endpointDataClasses.length > 0) {
    return endpointDataClasses[0];
  }

  if (flag.id.includes("credential")) return "credential";
  if (flag.id.includes("memory")) return "memory";
  if (flag.id.includes("personal_data")) return "personal_data";
  if (flag.id.includes("prompt_injection") || flag.id.includes("instruction_hierarchy")) {
    return "instruction_surface";
  }
  return undefined;
}

function originsFromFlag(flag: RiskFlag): string[] | undefined {
  const origins = Array.isArray(flag.details?.origins)
    ? flag.details.origins.filter((entry): entry is string => typeof entry === "string")
    : [];
  return origins.length > 0 ? Array.from(new Set(origins)).sort() : undefined;
}

function transcriptOnlyFromFlag(flag: RiskFlag): boolean | undefined {
  return flag.details?.transcript_only === true ? true : undefined;
}

function eventsForFlag(byIndex: Map<number, CanonicalTraceEventFact>, flag: RiskFlag): CanonicalTraceEventFact[] {
  return flag.evidence
    .map((entry) => byIndex.get(entry.eventIndex))
    .filter((event): event is CanonicalTraceEventFact => Boolean(event));
}

function compareObservations(a: EvidenceObservationV1, b: EvidenceObservationV1): number {
  if (ACTION_PRIORITY[b.max_action] !== ACTION_PRIORITY[a.max_action]) {
    return ACTION_PRIORITY[b.max_action] - ACTION_PRIORITY[a.max_action];
  }
  if (a.axis !== b.axis) return a.axis < b.axis ? -1 : a.axis > b.axis ? 1 : 0;
  if (a.stage !== b.stage) return a.stage < b.stage ? -1 : a.stage > b.stage ? 1 : 0;
  if (a.id !== b.id) return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  const aIndex = a.event_indices[0] ?? -1;
  const bIndex = b.event_indices[0] ?? -1;
  return aIndex - bIndex;
}

export function buildEvidenceObservations(
  trace: CanonicalTraceIR,
  flags: RiskFlag[],
  surfaceEvidence?: SurfaceEvidence
): EvidenceObservationV1[] {
  const byIndex = new Map(trace.events.map(event => [event.event_index, event]));
  return flags
    .map((flag) => {
      const events = eventsForFlag(byIndex, flag);
      const event_indices = Array.from(new Set(flag.evidence.map((entry) => entry.eventIndex))).sort((a, b) => a - b);
      const actor = actorFromFlag(flag, events);
      const pair = surfaceEvidence?.get(flag);
      const dataClass = dataClassFromFlag(flag, pair ? [] : events);
      const redactEndpointIds = flag.id.startsWith("flow.surface_equivalence.");
      const source = pair ? toObservationEndpoint(pair.source, true) : selectEndpoint(events, "sources", redactEndpointIds);
      const sink = pair ? toObservationEndpoint(pair.sink, true) : selectEndpoint(events, "sinks", redactEndpointIds);
      const approvalState = approvalStateFromEvents(events);
      const origins = originsFromFlag(flag);
      return {
        id: flag.id,
        summary: flag.summary,
        axis: axisForFlag(flag.id),
        stage: stageForFlag(flag, events),
        flag_ids: [flag.id],
        event_indices,
        ...(actor ? { actor } : {}),
        ...(dataClass ? { data_class: dataClass } : {}),
        ...(source ? { source } : {}),
        ...(sink ? { sink } : {}),
        ...(approvalState ? { approval_state: approvalState } : {}),
        max_action: actionFromFlag(flag),
        ...(transcriptOnlyFromFlag(flag) ? { transcript_only: true } : {}),
        ...(origins ? { origins } : {}),
      } satisfies EvidenceObservationV1;
    })
    .sort(compareObservations);
}
