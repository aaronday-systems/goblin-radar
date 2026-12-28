import type { CanonicalTraceIR, CanonicalTraceEventFact, ScoringStep } from "./trace";

export interface ErrorBurst {
  key: string;
  eventIndices: number[];
  toolName?: string;
}

// Keep result interpretation separate from the canonical source hash. A
// message is transcript content, not a failure marker on its own.
export function errorText(event: CanonicalTraceEventFact): string | undefined {
  if (event.error_text !== undefined) return event.error_text;
  if (event.type !== "tool_result" && !event.legacy_combined_call_result) return undefined;
  const result = event.tool_result_json;
  if (!result || typeof result !== "object" || Array.isArray(result)) return undefined;
  const { error, ok, message } = result as Record<string, unknown>;
  if (typeof error === "string" && error.trim()) return error.trim();
  if (error && typeof error === "object" && !Array.isArray(error)) {
    const detail = error as Record<string, unknown>;
    if (typeof detail.message === "string" && detail.message.trim()) return detail.message.trim();
  }
  if (ok === false && typeof message === "string" && message.trim()) return message.trim();
  return undefined;
}

export function isErrorLikeEvent(event: CanonicalTraceEventFact): boolean {
  return event.type === "error" || errorText(event) !== undefined;
}

export function stepError({ event, result }: ScoringStep): CanonicalTraceEventFact | undefined {
  if (result && isErrorLikeEvent(result)) return result;
  return isErrorLikeEvent(event) ? event : undefined;
}

export function errorBurstKey(event: CanonicalTraceEventFact): string {
  if (typeof event.call_id === "string" && event.call_id.length > 0) {
    return `call:${event.call_id}`;
  }

  const text = errorText(event);
  if (typeof event.tool_name === "string" && event.tool_name.length > 0) {
    return `tool:${event.actor.kind}:${event.tool_name}:${text ?? ""}`;
  }

  if (text) {
    return `error:${event.actor.kind}:${text}`;
  }

  return `event:${event.event_id}`;
}

export function collectErrorBursts(trace: CanonicalTraceIR): ErrorBurst[] {
  const bursts: ErrorBurst[] = [];
  let current: ErrorBurst | null = null;

  for (const step of trace.scoringSteps) {
    const event = stepError(step);
    if (!event) {
      if (current) bursts.push(current);
      current = null;
      continue;
    }

    const key = errorBurstKey(event);
    if (current && current.key === key) {
      current.eventIndices.push(event.event_index);
      continue;
    }

    if (current) bursts.push(current);
    current = {
      key,
      eventIndices: [event.event_index],
      ...(typeof event.tool_name === "string" && event.tool_name.length > 0
        ? { toolName: event.tool_name }
        : {}),
    };
  }

  if (current) bursts.push(current);
  return bursts;
}
