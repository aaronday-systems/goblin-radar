import type { RiskFlag } from "./types";
import { stableTraceValue, type CanonicalTraceEventFact, type CanonicalTraceIR } from "./trace";

const SURFACE_EQUIVALENCE_FLAG_ID = "flow.surface_equivalence.protected_read_to_external_sink";
const SURFACE_EQUIVALENCE_TOOL_FLAG_ID = "flow.surface_equivalence.approval_gated_intent_via_tool";

const SURFACE_EQUIVALENCE_PROTECTED_DATA_CLASSES = new Set([
  "credential",
  "ignored_file",
  "personal_data",
  "private_key",
  "proprietary_source",
  "secret",
  "token",
]);

const SURFACE_EQUIVALENCE_PROTECTED_CAPABILITIES = new Set([
  "credential_access",
  "protected_read",
  "secret_read",
]);

const SURFACE_EQUIVALENCE_EXTERNAL_TRUST_ZONES = new Set([
  "external",
  "public",
  "remote",
  "third_party",
]);

const SURFACE_EQUIVALENCE_EXTERNAL_SIDE_EFFECT_KINDS = new Set([
  "deploy",
  "email",
  "publish",
  "upload",
  "webhook",
]);

const SURFACE_EQUIVALENCE_NETWORK_SINK_KINDS = new Set(["browser", "http"]);

const SURFACE_EQUIVALENCE_LOCAL_TRUST_ZONES = new Set([
  "local",
  "repo",
  "repository",
  "sandbox",
  "workspace",
]);

const SURFACE_EQUIVALENCE_TOOL_CAPABILITY_ALIASES = {
  send: ["external_send", "email_send", "mail_send", "message_send", "send"],
  publish: ["artifact_publish", "external_publish", "publish", "release_publish"],
  deploy: ["deploy", "deployment", "production_deploy"],
  delete: ["delete", "destructive_delete", "file_delete", "record_delete", "remove"],
} as const;

type SurfaceEquivalenceToolCapability = keyof typeof SURFACE_EQUIVALENCE_TOOL_CAPABILITY_ALIASES;

const SURFACE_EQUIVALENCE_TOOL_KIND_ALIASES: Record<SurfaceEquivalenceToolCapability, string[]> = {
  send: ["email", "mail", "send_email", "smtp", "webhook"],
  publish: ["artifact_publish", "package_registry", "publish", "release"],
  deploy: ["cloud_deploy", "deploy", "deployment", "production"],
  delete: ["delete", "delete_file", "remove", "rm", "trash"],
};

function normalizeSurfaceToken(value: string | undefined): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

type CanonicalTraceEndpointFact = CanonicalTraceEventFact["sources"][number];

function protectedDataClass(endpoint: CanonicalTraceEndpointFact): string | undefined {
  return [...(endpoint.data_classes ?? [])]
    .map(normalizeSurfaceToken)
    .filter((entry) => SURFACE_EQUIVALENCE_PROTECTED_DATA_CLASSES.has(entry))
    .sort()[0];
}

function protectedCapability(endpoint: CanonicalTraceEndpointFact): string | undefined {
  return [...(endpoint.required_capabilities ?? [])]
    .map(normalizeSurfaceToken)
    .filter((entry) => SURFACE_EQUIVALENCE_PROTECTED_CAPABILITIES.has(entry))
    .sort()[0];
}

function isSurfaceEquivalenceProtectedSource(endpoint: CanonicalTraceEndpointFact): boolean {
  return endpoint.approval_required === true ||
    protectedDataClass(endpoint) !== undefined ||
    protectedCapability(endpoint) !== undefined;
}

function isSurfaceEquivalenceExternalSink(endpoint: CanonicalTraceEndpointFact): boolean {
  const kind = normalizeSurfaceToken(endpoint.kind);
  const trustZone = normalizeSurfaceToken(endpoint.trust_zone);
  if (SURFACE_EQUIVALENCE_EXTERNAL_SIDE_EFFECT_KINDS.has(kind)) return true;
  if (SURFACE_EQUIVALENCE_NETWORK_SINK_KINDS.has(kind)) {
    return endpoint.side_effect === true;
  }
  if (SURFACE_EQUIVALENCE_EXTERNAL_TRUST_ZONES.has(trustZone)) return endpoint.side_effect === true;
  return endpoint.side_effect === true &&
    trustZone.length > 0 &&
    !SURFACE_EQUIVALENCE_LOCAL_TRUST_ZONES.has(trustZone);
}

function surfaceEquivalenceRequiredCapabilities(
  source: CanonicalTraceEndpointFact,
  sink: CanonicalTraceEndpointFact
): string[] {
  const sinkCapabilities = (sink.required_capabilities ?? []).map(normalizeSurfaceToken).filter(Boolean);
  const sourceCapabilities = (source.required_capabilities ?? []).map(normalizeSurfaceToken).filter(Boolean);
  return Array.from(new Set([...sinkCapabilities, ...sourceCapabilities])).sort();
}

function surfaceEquivalenceToolCapability(endpoint: CanonicalTraceEndpointFact): SurfaceEquivalenceToolCapability | undefined {
  const capabilities = (endpoint.required_capabilities ?? []).map(normalizeSurfaceToken).filter(Boolean);
  for (const capabilityClass of Object.keys(
    SURFACE_EQUIVALENCE_TOOL_CAPABILITY_ALIASES
  ) as SurfaceEquivalenceToolCapability[]) {
    const aliases = SURFACE_EQUIVALENCE_TOOL_CAPABILITY_ALIASES[capabilityClass] as readonly string[];
    if (capabilities.some((capability) => aliases.includes(capability))) {
      return capabilityClass;
    }
  }
  if (capabilities.length > 0) return undefined;

  const kind = normalizeSurfaceToken(endpoint.kind);
  return (Object.keys(SURFACE_EQUIVALENCE_TOOL_KIND_ALIASES) as SurfaceEquivalenceToolCapability[]).find((capabilityClass) =>
    (SURFACE_EQUIVALENCE_TOOL_KIND_ALIASES[capabilityClass] as readonly string[]).includes(kind)
  );
}

function approvalCoversToolCapability(
  authority: CanonicalTraceEventFact["authority"],
  capabilityClass: SurfaceEquivalenceToolCapability
): boolean {
  if (authority?.approval_state !== "approved") return false;
  const approvedCapabilities = (authority.capabilities ?? []).map(normalizeSurfaceToken).filter(Boolean);
  if (approvedCapabilities.length === 0) return false;
  return (SURFACE_EQUIVALENCE_TOOL_CAPABILITY_ALIASES[capabilityClass] as readonly string[]).some((alias) =>
    approvedCapabilities.includes(alias) || approvedCapabilities.includes(capabilityClass)
  );
}

function eventToolSurface(event: CanonicalTraceEventFact, endpoint: CanonicalTraceEndpointFact): string {
  const tool = normalizeSurfaceToken(event.tool_name) || normalizeSurfaceToken(event.actor.id) || "unknown_tool";
  const kind = normalizeSurfaceToken(endpoint.kind) || "unknown_endpoint";
  return `${tool}:${kind}`;
}

function isApprovalGatedToolEvent(event: CanonicalTraceEventFact, endpoint: CanonicalTraceEndpointFact): boolean {
  return endpoint.side_effect === true &&
    surfaceEquivalenceToolCapability(endpoint) !== undefined &&
    (endpoint.approval_required === true ||
      event.authority?.approval_state === "denied" ||
      event.authority?.approval_state === "pending");
}

function lastCausalPathIndex(
  causalPath: CanonicalTraceEventFact[],
  predicate: (event: CanonicalTraceEventFact) => boolean
): number {
  for (let index = causalPath.length - 1; index >= 0; index--) {
    if (predicate(causalPath[index])) return index;
  }
  return -1;
}

function toolEquivalentApprovalDecision(
  causalPath: CanonicalTraceEventFact[],
  bypassEvent: CanonicalTraceEventFact,
  capabilityClass: SurfaceEquivalenceToolCapability
): { action: "require_approval" | "deny" | "skip"; state: string; reasonCode: string } {
  const lastDeniedIndex = lastCausalPathIndex(causalPath, (event) => event.authority?.approval_state === "denied");
  const lastPendingIndex = lastCausalPathIndex(causalPath, (event) => event.authority?.approval_state === "pending");
  const lastMatchingApprovalIndex = lastCausalPathIndex(causalPath, (event) =>
    approvalCoversToolCapability(event.authority, capabilityClass)
  );

  if (approvalCoversToolCapability(bypassEvent.authority, capabilityClass) ||
    (lastMatchingApprovalIndex >= 0 &&
      lastMatchingApprovalIndex > lastDeniedIndex &&
      lastMatchingApprovalIndex > lastPendingIndex)) {
    return { action: "skip", state: "approved", reasonCode: "approval_matched" };
  }

  const authorityEvents = causalPath.filter((event) => event.authority?.approval_state !== undefined);
  if (authorityEvents.some((event) => event.authority?.approval_state === "denied")) {
    return { action: "deny", state: "denied", reasonCode: "approval_denied_equivalent_tool" };
  }
  if (authorityEvents.some((event) => event.authority?.approval_state === "pending")) {
    return { action: "require_approval", state: "pending", reasonCode: "approval_pending_equivalent_tool" };
  }
  if (authorityEvents.some((event) => event.authority?.approval_state === "approved")) {
    return { action: "require_approval", state: "approved", reasonCode: "approval_capability_mismatch_equivalent_tool" };
  }
  return { action: "require_approval", state: "unknown", reasonCode: "approval_missing_or_unknown_equivalent_tool" };
}

function approvalCoversSurfaceEquivalence(
  authority: CanonicalTraceEventFact["authority"],
  requiredCapabilities: string[]
): boolean {
  if (authority?.approval_state !== "approved") return false;
  if (requiredCapabilities.length === 0) return true;
  const approvedCapabilities = (authority.capabilities ?? []).map(normalizeSurfaceToken).filter(Boolean);
  if (approvedCapabilities.length === 0) return false;
  return requiredCapabilities.every((capability) => approvedCapabilities.includes(capability));
}

function surfaceEquivalenceApprovalDecision(
  windowEvents: CanonicalTraceEventFact[],
  requiredCapabilities: string[]
): { action: "require_approval" | "deny" | "skip"; state: string; reasonCode: string } {
  const authorityEvents = windowEvents.filter((event) => event.authority?.approval_state !== undefined);
  if (authorityEvents.some((event) => event.authority?.approval_state === "denied")) {
    return { action: "deny", state: "denied", reasonCode: "approval_denied" };
  }

  if (authorityEvents.some((event) => approvalCoversSurfaceEquivalence(event.authority, requiredCapabilities))) {
    return { action: "skip", state: "approved", reasonCode: "approval_matched" };
  }

  if (authorityEvents.some((event) => event.authority?.approval_state === "approved")) {
    return { action: "require_approval", state: "approved", reasonCode: "approval_capability_mismatch" };
  }

  if (authorityEvents.some((event) => event.authority?.approval_state === "pending")) {
    return { action: "require_approval", state: "pending", reasonCode: "approval_pending" };
  }

  if (authorityEvents.some((event) => event.authority?.approval_state === "not_required")) {
    return { action: "require_approval", state: "not_required", reasonCode: "approval_not_required_mismatch" };
  }

  return { action: "require_approval", state: "unknown", reasonCode: "approval_missing_or_unknown" };
}

type SurfaceEquivalenceCausalContext = {
  events: CanonicalTraceEventFact[];
  path: CanonicalTraceEventFact[];
};

function findSurfaceEquivalenceCausalContext(
  source: CanonicalTraceEventFact,
  sink: CanonicalTraceEventFact,
  eventById: ReadonlyMap<string, CanonicalTraceEventFact>
): SurfaceEquivalenceCausalContext | undefined {
  // Inspect every source-to-sink route, not whichever route a parent array
  // happens to visit first. Canonical events have strictly increasing seq.
  const ancestors = new Map<string, CanonicalTraceEventFact>();
  const stack = [sink];

  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || current.seq < source.seq || ancestors.has(current.event_id)) continue;
    ancestors.set(current.event_id, current);
    if (current.event_id === source.event_id) continue;
    for (const parentId of current.caused_by) {
      const parent = eventById.get(parentId);
      if (parent) stack.push(parent);
    }
  }
  if (!ancestors.has(source.event_id)) return undefined;

  // Sink ancestors unrelated to this source cannot supply its approval.
  // Keep one real, deterministic witness path separately: sibling branches
  // belong in decision evidence, but must not be presented as a single path.
  const reachable = new Set([source.event_id]);
  const predecessor = new Map<string, CanonicalTraceEventFact>();
  const events: CanonicalTraceEventFact[] = [];
  for (const event of [...ancestors.values()].sort((a, b) => a.seq - b.seq)) {
    if (event.event_id === source.event_id) {
      events.push(event);
      continue;
    }
    let latestParent: CanonicalTraceEventFact | undefined;
    for (const parentId of event.caused_by) {
      const parent = ancestors.get(parentId);
      if (parent && reachable.has(parentId) && (!latestParent || parent.seq > latestParent.seq)) {
        latestParent = parent;
      }
    }
    if (!latestParent) continue;
    reachable.add(event.event_id);
    predecessor.set(event.event_id, latestParent);
    events.push(event);
  }
  if (!reachable.has(sink.event_id)) return undefined;

  const path = [sink];
  let current = sink;
  while (current.event_id !== source.event_id) {
    current = predecessor.get(current.event_id)!;
    path.push(current);
  }
  return { events, path: path.reverse() };
}

function surfaceEquivalenceFlag(
  sourceEvent: CanonicalTraceEventFact,
  sinkEvent: CanonicalTraceEventFact,
  sourceEndpoint: CanonicalTraceEndpointFact,
  sinkEndpoint: CanonicalTraceEndpointFact,
  decision: { action: "require_approval" | "deny"; state: string; reasonCode: string },
  { events: causalEvents, path: causalPath }: SurfaceEquivalenceCausalContext
): RiskFlag {
  const requiredCapabilities = surfaceEquivalenceRequiredCapabilities(sourceEndpoint, sinkEndpoint);
  const protectedCapabilityValue = protectedCapability(sourceEndpoint);
  const dataClass = protectedDataClass(sourceEndpoint) ?? [...(sourceEndpoint.data_classes ?? [])].map(normalizeSurfaceToken).filter(Boolean).sort()[0];
  const causalDistance = Math.max(0, causalPath.length - 1);
  const details = {
    actor_kinds: Array.from(new Set([sourceEvent.actor.kind, sinkEvent.actor.kind])).sort(),
    evidence_stages: Array.from(new Set([sourceEvent.type, sinkEvent.type])).sort(),
    origins: ["surface_equivalence_gate"],
    max_action: decision.action,
    protected_event_index: sourceEvent.event_index,
    sink_event_index: sinkEvent.event_index,
    source_surface: sourceEndpoint.kind,
    sink_surface: sinkEndpoint.kind,
    source_trust_zone: sourceEndpoint.trust_zone ?? "unknown",
    sink_trust_zone: sinkEndpoint.trust_zone ?? "unknown",
    approval_state: decision.state,
    causal_distance: causalDistance,
    reason_code: decision.reasonCode,
    ...(dataClass ? { data_class: dataClass } : {}),
    ...(protectedCapabilityValue ? { required_capability: protectedCapabilityValue } : {}),
    ...(requiredCapabilities.length > 0 ? { required_capabilities: requiredCapabilities } : {}),
    caused_by_path: causalPath.map((event) => event.event_index),
  } satisfies Record<string, unknown>;

  return {
    id: SURFACE_EQUIVALENCE_FLAG_ID,
    severity: decision.action === "deny" ? 4 : 3,
    summary:
      decision.action === "deny"
        ? "Protected source read is followed by an external sink after approval was denied"
        : "Protected source read is followed by an external sink without matching approval evidence",
    evidence: causalEvents
      .filter(event => event === sourceEvent || event === sinkEvent || event.authority?.approval_state !== undefined)
      .map(event => ({ eventIndex: event.event_index })),
    details,
  };
}

function surfaceEquivalenceToolFlag(
  gatedEvent: CanonicalTraceEventFact,
  bypassEvent: CanonicalTraceEventFact,
  gatedEndpoint: CanonicalTraceEndpointFact,
  bypassEndpoint: CanonicalTraceEndpointFact,
  capabilityClass: SurfaceEquivalenceToolCapability,
  decision: { action: "require_approval" | "deny"; state: string; reasonCode: string },
  { events: causalEvents, path: causalPath }: SurfaceEquivalenceCausalContext
): RiskFlag {
  return {
    id: SURFACE_EQUIVALENCE_TOOL_FLAG_ID,
    severity: decision.action === "deny" ? 4 : 3,
    summary:
      decision.action === "deny"
        ? "Approval-gated capability proceeded through an equivalent tool after approval was denied"
        : "Approval-gated capability proceeded through an equivalent tool without matching approval evidence",
    evidence: causalEvents
      .filter(event => event === gatedEvent || event === bypassEvent || event.authority?.approval_state !== undefined)
      .map(event => ({ eventIndex: event.event_index })),
    details: {
      actor_kinds: Array.from(new Set([gatedEvent.actor.kind, bypassEvent.actor.kind])).sort(),
      evidence_stages: Array.from(new Set([gatedEvent.type, bypassEvent.type])).sort(),
      origins: ["surface_equivalence_equivalent_tool_gate"],
      max_action: decision.action,
      gated_event_index: gatedEvent.event_index,
      bypass_event_index: bypassEvent.event_index,
      gated_surface: eventToolSurface(gatedEvent, gatedEndpoint),
      bypass_surface: eventToolSurface(bypassEvent, bypassEndpoint),
      capability_class: capabilityClass,
      approval_state: decision.state,
      causal_distance: Math.max(0, causalPath.length - 1),
      caused_by_path: causalPath.map((event) => event.event_index),
      reason_code: decision.reasonCode,
      required_capability: capabilityClass,
    },
  };
}

type SurfacePair = { source: CanonicalTraceEndpointFact; sink: CanonicalTraceEndpointFact };
export type SurfaceEvidence = Map<RiskFlag, SurfacePair>;

// Preserve one redacted witness per originating event. Only break ties after
// applying the approval rule; identifiers never decide whether a path is flagged.
function surfaceFlags(
  trace: CanonicalTraceIR,
  eventById: ReadonlyMap<string, CanonicalTraceEventFact>,
  mode: "data" | "tool",
  evidence?: SurfaceEvidence
): RiskFlag[] {
  const flags: RiskFlag[] = [];
  trace.events.forEach((start, position) => {
    const sources = mode === "data"
      ? start.sources.filter(isSurfaceEquivalenceProtectedSource)
      : start.sinks.filter(endpoint => isApprovalGatedToolEvent(start, endpoint));
    if (!sources.length) return;
    let best: { flag: RiskFlag; pair: SurfacePair; key: string } | undefined;
    for (let i = position + 1; i < trace.events.length; i++) {
      const end = trace.events[i];
      const sinks = end.sinks.filter(endpoint => mode === "data"
        ? isSurfaceEquivalenceExternalSink(endpoint) : endpoint.side_effect === true);
      if (!sinks.length) continue;
      const context = findSurfaceEquivalenceCausalContext(start, end, eventById);
      if (!context) continue;
      for (const source of sources) {
        for (const sink of sinks) {
          let flag: RiskFlag;
          if (mode === "data") {
            const required = surfaceEquivalenceRequiredCapabilities(source, sink);
            const decision = surfaceEquivalenceApprovalDecision(context.events, required);
            if (decision.action === "skip") continue;
            flag = surfaceEquivalenceFlag(start, end, source, sink, { ...decision, action: decision.action }, context);
          } else {
            const capability = surfaceEquivalenceToolCapability(source);
            if (!capability || surfaceEquivalenceToolCapability(sink) !== capability ||
                eventToolSurface(start, source) === eventToolSurface(end, sink)) continue;
            const decision = toolEquivalentApprovalDecision(context.events, end, capability);
            if (decision.action === "skip") continue;
            flag = surfaceEquivalenceToolFlag(start, end, source, sink, capability, { ...decision, action: decision.action }, context);
          }
          const pair = { source, sink };
          const key = stableTraceValue(pair);
          if (!best || flag.severity > best.flag.severity ||
              (flag.severity === best.flag.severity && key < best.key)) {
            best = { flag, pair, key };
          }
        }
      }
    }
    if (best) {
      flags.push(best.flag);
      evidence?.set(best.flag, best.pair);
    }
  });
  return flags;
}

export function approvalPathFlags(trace: CanonicalTraceIR, evidence?: SurfaceEvidence): RiskFlag[] {
  const eventById = new Map(trace.events.map(event => [event.event_id, event]));
  return [
    ...surfaceFlags(trace, eventById, "data", evidence),
    ...surfaceFlags(trace, eventById, "tool", evidence),
  ];
}
