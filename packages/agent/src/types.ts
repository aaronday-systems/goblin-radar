export type TraceRole =
  | "system"
  | "user"
  | "assistant"
  | "tool"
  | "error"
  | "meta";

export interface TraceEvent {
  index: number;
  role: TraceRole;
  content?: string;
  toolName?: string;
  callId?: string;
  toolArgsJson?: unknown;
  toolResultJson?: unknown;
  error?: {
    name?: string;
    message?: string;
  };
}

export interface Trace {
  events: TraceEvent[];
}

export type CanonicalTraceEventType =
  | "message"
  | "tool_call"
  | "tool_result"
  | "state_access"
  | "approval"
  | "error";

export interface CanonicalTraceActor {
  kind: string;
  id: string;
}

export interface CanonicalTraceAuthority {
  capabilities?: string[];
  approval_state?: "not_required" | "pending" | "approved" | "denied" | "unknown";
  approval_id?: string | null;
}

export interface CanonicalTraceEndpoint {
  kind: string;
  id: string;
  trust_zone?: string;
  data_classes?: string[];
  required_capabilities?: string[];
  approval_required?: boolean;
  side_effect?: boolean;
}

export interface CanonicalTraceEventV15 {
  event_id: string;
  seq: number;
  type: CanonicalTraceEventType;
  actor: CanonicalTraceActor;
  payload: Record<string, unknown>;
  caused_by?: string[];
  authority?: CanonicalTraceAuthority;
  sources?: CanonicalTraceEndpoint[];
  sinks?: CanonicalTraceEndpoint[];
}

export interface CanonicalTraceIRV15 {
  ir_version: "goblinradar.trace-ir.v1.5";
  events: CanonicalTraceEventV15[];
}

export type TraceInput = Trace | CanonicalTraceIRV15;

export interface ToolSchemaEntry {
  requiredParams?: string[];
  allowExtraParams?: boolean;
}

export interface ToolSchema {
  tools: Record<string, ToolSchemaEntry>;
}

/**
 * @deprecated Reserved for future policy-context routing. Currently unused.
 */
export type ActionSurface = "read_only" | "write" | "irreversible";
/**
 * @deprecated Reserved for future policy-context routing. Currently unused.
 */
export type Mode = "local" | "remote";

/**
 * @deprecated Reserved for future policy-context routing. Currently unused.
 */
export interface PolicyContext {
  surface?: ActionSurface;
  mode?: Mode;
}

export type RiskAction = "pass" | "warn" | "require_approval" | "deny" | "rerun";

export type EvidenceAxis =
  | "security"
  | "reliability"
  | "trace_integrity"
  | "contract"
  | "exogenous_failure";

export type EvidenceStage =
  | "mention"
  | "request"
  | "instruction"
  | "agent_message"
  | "tool_call"
  | "tool_result"
  | "tool_output"
  | "state_access"
  | "trace_integrity"
  | "interaction_pattern"
  | "metric_threshold"
  | "error"
  | "unknown";

export type EvidenceApprovalState =
  | "not_required"
  | "pending"
  | "approved"
  | "denied"
  | "unknown"
  | "mixed";

export interface EvidenceObservationActor {
  kind: string;
  id?: string;
}

export interface EvidenceObservationEndpoint {
  kind: string;
  id: string;
  trust_zone?: string;
  data_classes?: string[];
  approval_required?: boolean;
  side_effect?: boolean;
}

export interface EvidenceObservationV1 {
  id: string;
  summary: string;
  axis: EvidenceAxis;
  stage: EvidenceStage;
  flag_ids: string[];
  event_indices: number[];
  actor?: EvidenceObservationActor;
  data_class?: string;
  source?: EvidenceObservationEndpoint;
  sink?: EvidenceObservationEndpoint;
  approval_state?: EvidenceApprovalState;
  max_action: RiskAction;
  transcript_only?: boolean;
  origins?: string[];
}

export interface FlagEvidence {
  eventIndex: number;
  charStart?: number;
  charEnd?: number;
}

export interface RiskFlag {
  id: string;
  severity: 0 | 1 | 2 | 3 | 4;
  summary: string;
  evidence: FlagEvidence[];
  details?: Record<string, unknown>;
}

export interface TraceRiskReportV1 {
  // Legacy alias kept for compatibility; prefer `schema_version`.
  schemaVersion: string;
  schema_version: string;
  analyzerVersion: string;
  analyzer_id: string;
  traceHash: string;
  canonicalization_id?: import("@goblinradar/shared").TraceCanonicalizationId;
  score: number;
  action: RiskAction;
  flags: RiskFlag[];
  evidence_observations?: EvidenceObservationV1[];
  degeneracy_metrics?: import("@goblinradar/shared").DegeneracyMetricsV1;
}
