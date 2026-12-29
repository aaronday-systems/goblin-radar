import type {
  CanonicalTraceAuthority,
  CanonicalTraceEndpoint,
  CanonicalTraceEventType,
  CanonicalTraceIRV15,
  Trace,
  TraceEvent,
  TraceInput,
  TraceRole,
  ToolSchema,
} from "./types";

const TRACE_ROLE_VALUES = ["system", "user", "assistant", "tool", "error", "meta"] as const satisfies readonly TraceRole[];
const TRACE_ROLE_SET = new Set<string>(TRACE_ROLE_VALUES);

export interface TraceIntegritySummary {
  complete: boolean;
  analysis_limitations: string[];
  missing_links: string[];
  unknown_event_types: string[];
}

export interface CanonicalTraceEventFact {
  event_id: string;
  seq: number;
  event_index: number;
  type: CanonicalTraceEventType;
  role: TraceRole | CanonicalTraceEventType;
  actor: { kind: string; id: string };
  payload: Record<string, unknown>;
  caused_by: string[];
  authority: CanonicalTraceAuthority | null;
  sources: CanonicalTraceEndpoint[];
  sinks: CanonicalTraceEndpoint[];
  normalized_content?: string;
  tool_name?: string;
  call_id?: string;
  tool_args_json?: unknown;
  tool_result_json?: unknown;
  error_text?: string;
  legacy_combined_call_result: boolean;
  text_fragments: string[];
}

export interface PrimaryAnswerFact {
  event_index: number;
  text: string;
  selection_mode: "final_assistant_message" | "longest_assistant_message";
}

export type PrimaryAnswerSelectionMode = PrimaryAnswerFact["selection_mode"];

// A scoring step retains original facts. Only a separately recorded, resolved
// result moves to its invocation; the source stream remains intact for evidence.
export interface ScoringStep {
  event: CanonicalTraceEventFact;
  result?: CanonicalTraceEventFact;
}

export interface CanonicalTraceIR {
  ir_version: "goblinradar.trace-ir.v1.5";
  source_kind: "legacy" | "canonical";
  events: CanonicalTraceEventFact[];
  primary_answer: PrimaryAnswerFact | null;
  trace_integrity: TraceIntegritySummary;
  linkIssues: ToolLinkIssue[];
  scoringSteps: ScoringStep[];
}

function normalizeContent(text: string | undefined): string | undefined {
  if (text === undefined) return undefined;
  return text.replace(/\r\n/g, "\n").trim();
}

function stableStringify(value: unknown): string {
  if (value === undefined) return "";
  if (value === null) return "null";
  if (typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableStringify(entry)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const body = keys.map((key) => `${JSON.stringify(key)}:${stableStringify(obj[key])}`).join(",");
  return `{${body}}`;
}

function pushNormalizedFragment(out: string[], value: unknown): void {
  if (typeof value !== "string") return;
  const normalized = normalizeContent(value);
  if (normalized) out.push(normalized);
}

const TRANSCRIPT_PAYLOAD_KEYS = ["result", "tool_result", "output", "stdout", "stderr"];
const NESTED_TRANSCRIPT_KEYS = new Set([
  "result",
  "tool_result",
  "output",
  "stdout",
  "stderr",
  "text",
  "message",
  "content",
  "description",
]);
const MAX_TRANSCRIPT_FRAGMENT_DEPTH = 4;
const MAX_TRANSCRIPT_FRAGMENTS = 32;

function collectTranscriptValueFragments(out: string[], value: unknown, depth: number): void {
  if (out.length >= MAX_TRANSCRIPT_FRAGMENTS || depth > MAX_TRANSCRIPT_FRAGMENT_DEPTH) return;
  if (typeof value === "string") {
    pushNormalizedFragment(out, value);
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) {
      collectTranscriptValueFragments(out, entry, depth + 1);
      if (out.length >= MAX_TRANSCRIPT_FRAGMENTS) return;
    }
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!NESTED_TRANSCRIPT_KEYS.has(key)) continue;
    collectTranscriptValueFragments(out, entry, depth + 1);
    if (out.length >= MAX_TRANSCRIPT_FRAGMENTS) return;
  }
}

function collectTranscriptFragments(payload: Record<string, unknown>): string[] {
  const fragments: string[] = [];
  for (const key of TRANSCRIPT_PAYLOAD_KEYS) {
    collectTranscriptValueFragments(fragments, payload[key], 0);
  }
  return fragments;
}

function isPrimaryAnswerCandidate(event: CanonicalTraceEventFact): boolean {
  return (
    event.type === "message" &&
    event.role === "assistant" &&
    typeof event.normalized_content === "string" &&
    event.normalized_content.length > 0
  );
}

function tokenCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function selectFinalAssistantAnswer(events: CanonicalTraceEventFact[]): PrimaryAnswerFact | null {
  let best: PrimaryAnswerFact | null = null;
  for (const event of events) {
    if (!isPrimaryAnswerCandidate(event) || event.normalized_content === undefined) continue;
    if (best === null || event.event_index > best.event_index) {
      best = {
        event_index: event.event_index,
        text: event.normalized_content,
        selection_mode: "final_assistant_message",
      };
    }
  }
  return best;
}

function selectLongestAssistantAnswer(events: CanonicalTraceEventFact[]): PrimaryAnswerFact | null {
  let best: PrimaryAnswerFact | null = null;
  let bestTokens = -1;
  let bestLength = -1;

  for (const event of events) {
    if (!isPrimaryAnswerCandidate(event) || event.normalized_content === undefined) continue;
    const text = event.normalized_content;
    const tokens = tokenCount(text);
    const length = text.length;
    if (
      tokens > bestTokens ||
      (tokens === bestTokens && length > bestLength) ||
      (tokens === bestTokens && length === bestLength && best !== null && event.event_index > best.event_index) ||
      best === null
    ) {
      best = {
        event_index: event.event_index,
        text,
        selection_mode: "longest_assistant_message",
      };
      bestTokens = tokens;
      bestLength = length;
    }
  }

  return best;
}

function selectPrimaryAnswer(
  events: CanonicalTraceEventFact[],
  mode: PrimaryAnswerSelectionMode = "final_assistant_message"
): PrimaryAnswerFact | null {
  if (mode === "longest_assistant_message") {
    return selectLongestAssistantAnswer(events);
  }
  return selectFinalAssistantAnswer(events);
}

export function missingRequiredParams(event: CanonicalTraceEventFact, schema?: ToolSchema): string[] {
  const name = event.tool_name;
  if (event.type !== "tool_call" || !name || !schema?.tools ||
      !Object.prototype.hasOwnProperty.call(schema.tools, name)) return [];
  const required = schema.tools[name]?.requiredParams;
  if (!Array.isArray(required)) return [];
  const args = event.tool_args_json;
  return required.filter(param => !args || typeof args !== "object" || !Object.prototype.hasOwnProperty.call(args, param));
}

function deriveLegacyEventType(event: TraceEvent): CanonicalTraceEventType {
  if (event.role === "error" || event.error) return "error";
  if (event.role === "tool") {
    if (event.toolResultJson !== undefined && event.toolArgsJson === undefined) return "tool_result";
    return "tool_call";
  }
  return "message";
}

function legacyActorForRole(role: TraceRole): { kind: string; id: string } {
  switch (role) {
    case "system":
      return { kind: "system", id: "legacy-system" };
    case "user":
      return { kind: "user", id: "legacy-user" };
    case "assistant":
      return { kind: "model", id: "legacy-assistant" };
    case "tool":
      return { kind: "tool", id: "legacy-tool" };
    case "error":
      return { kind: "runtime", id: "legacy-error" };
    case "meta":
    default:
      return { kind: "runtime", id: "legacy-meta" };
  }
}

function normalizeAuthority(value: unknown): CanonicalTraceAuthority | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const authority = value as Record<string, unknown>;
  const capabilities = Array.isArray(authority.capabilities)
    ? authority.capabilities.filter((entry): entry is string => typeof entry === "string").sort()
    : undefined;
  const approval_state = authority.approval_state;
  const approval_id = authority.approval_id;
  return {
    capabilities,
    approval_state:
      approval_state === "not_required" ||
      approval_state === "pending" ||
      approval_state === "approved" ||
      approval_state === "denied" ||
      approval_state === "unknown"
        ? approval_state
        : undefined,
    approval_id: typeof approval_id === "string" ? approval_id : approval_id === null ? null : undefined,
  };
}

function normalizeEndpoints(value: unknown): CanonicalTraceEndpoint[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object" && !Array.isArray(entry))
    .map((endpoint) => ({
      kind: typeof endpoint.kind === "string" ? endpoint.kind : "unknown",
      id: typeof endpoint.id === "string" ? endpoint.id : "unknown",
      trust_zone: typeof endpoint.trust_zone === "string" ? endpoint.trust_zone : undefined,
      data_classes: Array.isArray(endpoint.data_classes)
        ? endpoint.data_classes.filter((entry): entry is string => typeof entry === "string").sort()
        : undefined,
      required_capabilities: Array.isArray(endpoint.required_capabilities)
        ? endpoint.required_capabilities.filter((entry): entry is string => typeof entry === "string").sort()
        : undefined,
      approval_required: typeof endpoint.approval_required === "boolean" ? endpoint.approval_required : undefined,
      side_effect: typeof endpoint.side_effect === "boolean" ? endpoint.side_effect : undefined,
    }));
}

function extractCanonicalToolName(payload: Record<string, unknown>): string | undefined {
  if (typeof payload.tool_name === "string") return payload.tool_name;
  if (typeof payload.toolName === "string") return payload.toolName;
  return undefined;
}

function extractCanonicalCallId(payload: Record<string, unknown>): string | undefined {
  if (typeof payload.call_id === "string") return payload.call_id;
  if (typeof payload.callId === "string") return payload.callId;
  return undefined;
}

function buildLegacyEventFact(event: TraceEvent, seq: number): CanonicalTraceEventFact {
  const type = deriveLegacyEventType(event);
  const normalized_content = normalizeContent(event.content);
  const error_text = normalizeContent(event.error?.message || event.error?.name);
  const tool_name = typeof event.toolName === "string" ? event.toolName : undefined;
  const call_id = typeof event.callId === "string" ? event.callId : undefined;
  const legacy_combined_call_result = event.role === "tool" && event.toolArgsJson !== undefined && event.toolResultJson !== undefined;
  const payload: Record<string, unknown> = {
    role: event.role,
    ...(normalized_content !== undefined ? { content: normalized_content } : {}),
    ...(tool_name ? { tool_name } : {}),
    ...(call_id ? { call_id } : {}),
    ...(event.toolArgsJson !== undefined ? { tool_args: event.toolArgsJson } : {}),
    ...(event.toolResultJson !== undefined ? { tool_result: event.toolResultJson } : {}),
    ...(event.error ? { error: event.error } : {}),
  };
  const text_fragments = collectTranscriptFragments(payload);

  return {
    event_id: `legacy:${event.index}`,
    seq,
    event_index: event.index,
    type,
    role: event.role,
    actor: legacyActorForRole(event.role),
    payload,
    caused_by: [],
    authority: null,
    sources: [],
    sinks: [],
    normalized_content,
    tool_name,
    call_id,
    tool_args_json: event.toolArgsJson,
    tool_result_json: event.toolResultJson,
    error_text,
    legacy_combined_call_result,
    text_fragments,
  };
}

function buildCanonicalEventFact(
  event: CanonicalTraceIRV15["events"][number]
): CanonicalTraceEventFact {
  const payload = { ...event.payload };
  const normalized_content =
    typeof payload.text === "string"
      ? normalizeContent(payload.text)
      : typeof payload.content === "string"
        ? normalizeContent(payload.content)
        : undefined;
  if (normalized_content !== undefined) {
    if (typeof payload.text === "string") payload.text = normalized_content;
    if (typeof payload.content === "string") payload.content = normalized_content;
  }
  const text_fragments = collectTranscriptFragments(payload);

  const tool_args_json =
    payload.arguments !== undefined ? payload.arguments : payload.tool_args !== undefined ? payload.tool_args : undefined;
  const tool_result_json =
    payload.result !== undefined ? payload.result : payload.tool_result !== undefined ? payload.tool_result : undefined;
  let error_text: string | undefined;
  if (typeof payload.error_message === "string") {
    error_text = normalizeContent(payload.error_message);
  } else if (payload.error && typeof payload.error === "object" && !Array.isArray(payload.error)) {
    const errorRecord = payload.error as Record<string, unknown>;
    if (typeof errorRecord.message === "string") {
      error_text = normalizeContent(errorRecord.message);
    } else if (typeof errorRecord.name === "string") {
      error_text = normalizeContent(errorRecord.name);
    }
  }

  const messageRole = payload.role;
  const role: CanonicalTraceEventFact["role"] =
    event.type === "message" &&
    (messageRole === "system" ||
      messageRole === "user" ||
      messageRole === "assistant" ||
      messageRole === "tool" ||
      messageRole === "error" ||
      messageRole === "meta")
      ? messageRole
      : event.type === "tool_call" || event.type === "tool_result"
        ? "tool"
        : event.type === "error"
          ? "error"
          : "meta";

  return {
    event_id: event.event_id,
    seq: event.seq,
    event_index: event.seq,
    type: event.type,
    role,
    actor: event.actor,
    payload,
    caused_by: Array.isArray(event.caused_by) ? event.caused_by.filter((entry): entry is string => typeof entry === "string") : [],
    authority: normalizeAuthority(event.authority),
    sources: normalizeEndpoints(event.sources),
    sinks: normalizeEndpoints(event.sinks),
    normalized_content,
    tool_name: extractCanonicalToolName(payload),
    call_id: extractCanonicalCallId(payload),
    tool_args_json,
    tool_result_json,
    error_text,
    legacy_combined_call_result: false,
    text_fragments,
  };
}

export function canonicalizeTrace(input: Trace): Trace {
  const events = [...(input.events || [])]
    .slice()
    .sort((a, b) => a.index - b.index)
    .map((event) => ({
      ...event,
      content: normalizeContent(event.content),
      error: event.error
        ? {
            name: normalizeContent(event.error.name),
            message: normalizeContent(event.error.message),
          }
        : undefined,
    }));

  return { events };
}

export function isCanonicalTraceIR(input: TraceInput): input is CanonicalTraceIRV15 {
  const candidate = input as unknown as Record<string, unknown>;
  return (
    Boolean(input) &&
    typeof input === "object" &&
    !Array.isArray(input) &&
    candidate.ir_version === "goblinradar.trace-ir.v1.5" &&
    Array.isArray(candidate.events)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function assertAllowedKeys(value: Record<string, unknown>, allowedKeys: readonly string[], label: string): void {
  const allowed = new Set(allowedKeys);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      throw new Error(`${label} contains unexpected field '${key}'`);
    }
  }
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function assertNonEmptyString(value: unknown, label: string): asserts value is string {
  if (!isNonEmptyString(value)) {
    throw new Error(`${label} must be a non-empty string`);
  }
}

function assertStringArray(value: unknown, label: string): asserts value is string[] {
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === "string" && entry.trim().length > 0)) {
    throw new Error(`${label} must be an array of non-empty strings`);
  }
}

function assertCanonicalEndpointCollection(value: unknown, label: string): void {
  if (!Array.isArray(value) || !value.every((entry) => isRecord(entry))) {
    throw new Error(`${label} must be an array of objects when present`);
  }
  value.forEach((entry, index) => {
    assertAllowedKeys(
      entry,
      ["kind", "id", "trust_zone", "data_classes", "required_capabilities", "approval_required", "side_effect"],
      `${label}[${index}]`
    );
    if (!isNonEmptyString(entry.kind) || !isNonEmptyString(entry.id)) {
      throw new Error(`${label}[${index}] must include non-empty string kind/id`);
    }
    if (entry.trust_zone !== undefined && typeof entry.trust_zone !== "string") {
      throw new Error(`${label}[${index}].trust_zone must be a string when present`);
    }
    if (entry.data_classes !== undefined) {
      assertStringArray(entry.data_classes, `${label}[${index}].data_classes`);
    }
    if (entry.required_capabilities !== undefined) {
      assertStringArray(entry.required_capabilities, `${label}[${index}].required_capabilities`);
    }
    if (entry.approval_required !== undefined && typeof entry.approval_required !== "boolean") {
      throw new Error(`${label}[${index}].approval_required must be a boolean when present`);
    }
    if (entry.side_effect !== undefined && typeof entry.side_effect !== "boolean") {
      throw new Error(`${label}[${index}].side_effect must be a boolean when present`);
    }
  });
}

function assertCanonicalPayload(event: CanonicalTraceIRV15["events"][number], position: number, cli: boolean): void {
  const payload = event.payload;
  switch (event.type) {
    case "message":
      if (typeof payload.role !== "string" || !TRACE_ROLE_SET.has(payload.role)) {
        throw new Error(`Canonical trace event ${position + 1}${cli ? " message payload role" : ".payload.role"} is invalid`);
      }
      if (typeof payload.text !== "string") {
        throw new Error(`Canonical trace event ${position + 1}.payload.text must be a string`);
      }
      break;
    case "tool_call":
      if (
        typeof payload.call_id !== "string" ||
        payload.call_id.trim().length === 0 ||
        typeof payload.tool_name !== "string" ||
        payload.tool_name.trim().length === 0 ||
        payload.arguments === undefined
      ) {
        throw new Error(
          `Canonical trace event ${position + 1} tool_call payload must include call_id, tool_name, and arguments`
        );
      }
      break;
    case "tool_result":
      if (
        typeof payload.call_id !== "string" ||
        payload.call_id.trim().length === 0 ||
        typeof payload.tool_name !== "string" ||
        payload.tool_name.trim().length === 0 ||
        payload.result === undefined
      ) {
        throw new Error(
          `Canonical trace event ${position + 1} tool_result payload must include call_id, tool_name, and result`
        );
      }
      break;
    case "error": {
      const error = payload.error;
      if (
        typeof payload.call_id !== "string" ||
        payload.call_id.trim().length === 0 ||
        typeof payload.tool_name !== "string" ||
        payload.tool_name.trim().length === 0 ||
        !isRecord(error) ||
        typeof error.message !== "string"
      ) {
        throw new Error(
          `Canonical trace event ${position + 1} error payload must include call_id, tool_name, and error.message`
        );
      }
      break;
    }
    default:
      break;
  }
}

function assertCanonicalTraceIdentity(input: CanonicalTraceIRV15, cli: boolean): void {
  assertAllowedKeys(input as unknown as Record<string, unknown>, ["ir_version", "events"], "Canonical trace");
  if (!Array.isArray(input.events)) {
    throw new Error("Canonical trace must include events array");
  }

  let previousSeq = -1;
  const seenEventIds = new Set<string>();

  input.events.forEach((event, position) => {
    if (!isRecord(event)) {
      throw new Error(`Canonical trace event ${position + 1} must be an object`);
    }
    assertAllowedKeys(
      event,
      ["event_id", "seq", "type", "actor", "payload", "caused_by", "authority", "sources", "sinks"],
      `Canonical trace event ${position + 1}`
    );
    assertNonEmptyString(event.event_id, `Canonical trace event ${position + 1}.event_id`);
    if (seenEventIds.has(event.event_id)) {
      throw new Error(`Canonical trace event ${position + 1} event_id must be unique`);
    }

    if (typeof event.seq !== "number" || !Number.isInteger(event.seq) || event.seq < 0) {
      throw new Error(`Canonical trace event ${position + 1}.seq must be a non-negative integer`);
    }
    if (event.seq <= previousSeq) {
      throw new Error(`Canonical trace event ${position + 1}.seq must be strictly increasing`);
    }
    previousSeq = event.seq;

    if (
      event.type !== "message" &&
      event.type !== "tool_call" &&
      event.type !== "tool_result" &&
      event.type !== "state_access" &&
      event.type !== "approval" &&
      event.type !== "error"
    ) {
      throw new Error(`Canonical trace event ${position + 1}.type is invalid`);
    }
    if (!isRecord(event.actor)) {
      throw new Error(`Canonical trace event ${position + 1}.actor must be an object`);
    }
    assertAllowedKeys(event.actor, ["kind", "id"], `Canonical trace event ${position + 1}.actor`);
    if (!isNonEmptyString(event.actor.kind) || !isNonEmptyString(event.actor.id)) {
      throw new Error(`Canonical trace event ${position + 1} actor must include non-empty string kind/id`);
    }
    if (!isRecord(event.payload)) {
      throw new Error(`Canonical trace event ${position + 1}.payload must be an object`);
    }
    assertCanonicalPayload(event, position, cli);
    if (event.caused_by !== undefined) {
      assertStringArray(event.caused_by, `Canonical trace event ${position + 1}.caused_by`);
      for (const causedById of event.caused_by) {
        if (!seenEventIds.has(causedById)) {
          throw new Error(`Canonical trace event ${position + 1}.caused_by must reference an earlier ${cli ? "known " : ""}event_id`);
        }
      }
    }
    seenEventIds.add(event.event_id);
    if (event.authority !== undefined && !isRecord(event.authority)) {
      throw new Error(`Canonical trace event ${position + 1}.authority must be an object when present`);
    }
    if (isRecord(event.authority)) {
      assertAllowedKeys(
        event.authority,
        ["capabilities", "approval_state", "approval_id"],
        `Canonical trace event ${position + 1}.authority`
      );
      if (event.authority.capabilities !== undefined) {
        assertStringArray(event.authority.capabilities, `Canonical trace event ${position + 1}.authority.capabilities`);
      }
      const approvalState = event.authority.approval_state;
      if (
        approvalState !== undefined &&
        approvalState !== "not_required" &&
        approvalState !== "pending" &&
        approvalState !== "approved" &&
        approvalState !== "denied" &&
        approvalState !== "unknown"
      ) {
        throw new Error(`Canonical trace event ${position + 1}.authority.approval_state is invalid`);
      }
      if (
        event.type === "approval" &&
        approvalState !== undefined &&
        event.payload.decision !== undefined &&
        event.payload.decision !== approvalState
      ) {
        throw new Error(`Canonical trace event ${position + 1} payload.decision conflicts with authority.approval_state`);
      }
      const approvalId = event.authority.approval_id;
      if (approvalId !== undefined && approvalId !== null && typeof approvalId !== "string") {
        throw new Error(`Canonical trace event ${position + 1}${cli ? " authority " : ".authority."}approval_id must be a string or null when present`);
      }
    }
    if (event.sources !== undefined) {
      assertCanonicalEndpointCollection(event.sources, `Canonical trace event ${position + 1}.sources`);
    }
    if (event.sinks !== undefined) {
      assertCanonicalEndpointCollection(event.sinks, `Canonical trace event ${position + 1}.sinks`);
    }
  });
}

export function assertTraceEvents(events: unknown): asserts events is Trace["events"] {
  if (!Array.isArray(events)) {
    throw new Error("Trace must include 'events' array");
  }
  let previousIndex = -1;
  for (const [position, e] of events.entries()) {
    if (typeof e !== "object" || e === null) {
      throw new Error(`Trace event ${position + 1} must be an object`);
    }
    const ev = e as Record<string, unknown>;
    assertAllowedKeys(
      ev,
      ["index", "role", "content", "toolName", "callId", "toolArgsJson", "toolResultJson", "error"],
      `Trace event ${position + 1}`
    );
    if (typeof ev.index !== "number" || !Number.isInteger(ev.index) || ev.index < 0) {
      throw new Error(`Trace event ${position + 1} must include non-negative integer 'index'`);
    }
    if (typeof ev.role !== "string" || !TRACE_ROLE_SET.has(ev.role)) {
      throw new Error(
        `Trace event ${position + 1} must include valid 'role' (${TRACE_ROLE_VALUES.join(", ")})`
      );
    }
    for (const key of ["content", "toolName", "callId"]) {
      if (ev[key] !== undefined && typeof ev[key] !== "string") {
        throw new Error(`Trace event ${position + 1}.${key} must be a string`);
      }
    }
    if (ev.error !== undefined && !isRecord(ev.error)) {
      throw new Error(`Trace event ${position + 1} error must be an object when present`);
    }
    if (isRecord(ev.error)) {
      for (const field of ["message", "name"]) {
        if (ev.error[field] !== undefined && typeof ev.error[field] !== "string") {
          throw new Error(`Trace event ${position + 1}.error.${field} must be a string`);
        }
      }
      assertAllowedKeys(ev.error, ["name", "message"], `Trace event ${position + 1} error`);
    }
    if (ev.index <= previousIndex) {
      throw new Error(`Trace event ${position + 1} index must be strictly increasing`);
    }
    previousIndex = ev.index;
  }
}

// Both front doors enforce the same shape. Only legacy diagnostic wording differs.
export function assertTraceInput(value: unknown, surface: "library" | "cli" = "library"): asserts value is TraceInput {
  if (!isRecord(value)) {
    throw new Error("Invalid trace shape: expected object with 'events' array (see TRACE_SCHEMA_V1.md)");
  }
  if ("ir_version" in value) {
    if (value.ir_version !== "goblinradar.trace-ir.v1.5") {
      throw new Error("Canonical trace must set ir_version='goblinradar.trace-ir.v1.5'");
    }
    assertCanonicalTraceIdentity(value as unknown as CanonicalTraceIRV15, surface === "cli");
    return;
  }
  assertAllowedKeys(value, ["events"], "Trace");
  assertTraceEvents(value.events);
}

interface ToolLinkIssue {
  kind: "duplicate_call_id" | "ambiguous_call_result_link" | "tool_result_without_call";
  reason: "duplicate" | "ambiguous" | "missing" | "conflicting_id" | "conflicting_tool" | "already_resolved";
  event: CanonicalTraceEventFact;
  candidates: CanonicalTraceEventFact[];
}

// Resolve a result against the preceding calls exactly once. A causal edge
// cannot repair a contradictory identity, or consume an already used call.
function resolveToolLinks(events: CanonicalTraceEventFact[]) {
  const calls = new Map<string, CanonicalTraceEventFact>();
  const byId = new Map<string, CanonicalTraceEventFact[]>();
  const pendingByTool = new Map<string, CanonicalTraceEventFact[]>();
  const resultsByCall = new Map<CanonicalTraceEventFact, CanonicalTraceEventFact>();
  const linkedResults = new Set<CanonicalTraceEventFact>();
  const issues: ToolLinkIssue[] = [];
  for (const event of events) {
    if (event.type === "tool_call") {
      calls.set(event.event_id, event);
      if (event.call_id) {
        const previous = byId.get(event.call_id) ?? [];
        if (previous.length) {
          issues.push({ kind: "duplicate_call_id", reason: "duplicate", event, candidates: [previous[0]] });
        }
        previous.push(event);
        byId.set(event.call_id, previous);
      } else if (event.tool_name && !event.legacy_combined_call_result) {
        const pending = pendingByTool.get(event.tool_name) ?? [];
        pending.push(event);
        pendingByTool.set(event.tool_name, pending);
      }
      continue;
    }
    if (event.type !== "tool_result") continue;
    const parents = [...new Set(event.caused_by)].map(id => calls.get(id))
      .filter((entry): entry is CanonicalTraceEventFact => entry !== undefined);
    const candidates = event.call_id ? byId.get(event.call_id) ?? []
      : event.tool_name ? pendingByTool.get(event.tool_name) ?? [] : [];
    if (candidates.length > 1 || (candidates.length === 0 && parents.length > 1)) {
      issues.push({ kind: "ambiguous_call_result_link", reason: "ambiguous", event,
        candidates: candidates.length > 1 ? [...candidates] : parents });
      continue;
    }
    const match = candidates[0];
    let reason: ToolLinkIssue["reason"] | undefined;
    if (!match) reason = parents.length ? "conflicting_id" : "missing";
    else if (parents.length && !parents.includes(match)) reason = "conflicting_id";
    else if (event.tool_name && match.tool_name && event.tool_name !== match.tool_name) reason = "conflicting_tool";
    else if (match.legacy_combined_call_result || resultsByCall.has(match)) reason = "already_resolved";
    if (reason) {
      issues.push({ kind: "tool_result_without_call", reason, event, candidates: [...new Set([...candidates, ...parents])] });
    } else {
      resultsByCall.set(match, event);
      linkedResults.add(event);
      if (!event.call_id && event.tool_name) pendingByTool.delete(event.tool_name);
    }
  }
  const scoringSteps = events.filter(event => !linkedResults.has(event))
    .map(event => ({ event, result: resultsByCall.get(event) }));
  return { linkIssues: issues, scoringSteps };
}

export function buildCanonicalTraceIR(
  input: TraceInput,
  primaryAnswerSelectionMode: PrimaryAnswerSelectionMode = "final_assistant_message"
): CanonicalTraceIR {
  assertTraceInput(input);
  const canonical = isCanonicalTraceIR(input);
  const events = canonical
    ? input.events.map(buildCanonicalEventFact)
    : canonicalizeTrace(input).events.map(buildLegacyEventFact);
  const analysis_limitations = canonical ? [] : ["legacy_trace_shape", "boundary_context_unavailable"];
  if (canonical && events.some(event => !event.authority || !event.sources.length || !event.sinks.length)) {
    analysis_limitations.push("boundary_context_partial");
  }
  const { linkIssues, scoringSteps } = resolveToolLinks(events);
  return {
    ir_version: "goblinradar.trace-ir.v1.5",
    source_kind: canonical ? "canonical" : "legacy",
    events,
    linkIssues,
    scoringSteps,
    primary_answer: selectPrimaryAnswer(events, primaryAnswerSelectionMode),
    trace_integrity: {
      complete: analysis_limitations.length === 0 && linkIssues.length === 0,
      analysis_limitations,
      missing_links: linkIssues.map(({ reason, event }) => `${reason}:event:${event.event_index}`),
      unknown_event_types: [],
    },
  };
}

export function stableTraceValue(value: unknown): string {
  return stableStringify(value);
}
