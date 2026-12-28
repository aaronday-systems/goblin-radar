import { createHash } from "node:crypto";
import type { CanonicalTraceIR } from "./trace";
import { stableTraceValue } from "./trace";

// Only legacy records with correlation IDs need a new encoding. Unkeyed
// legacy and canonical IR already have stable, externally pinned vectors.
export function usesCallIdEncoding(trace: CanonicalTraceIR): boolean {
  return trace.source_kind === "legacy" && trace.events.some(event => event.call_id !== undefined);
}

export function hashTrace(trace: CanonicalTraceIR): string {
  const json =
    trace.source_kind === "legacy"
      ? JSON.stringify({
          events: trace.events.map((event) => ({
            index: event.event_index,
            role: event.role,
            ...(event.call_id !== undefined ? { callId: event.call_id } : {}),
            content: event.normalized_content ?? null,
            toolName: event.tool_name ?? null,
            toolArgsJson: event.tool_args_json ?? null,
            toolResultJson: event.tool_result_json ?? null,
            error: event.payload.error ?? null,
          })),
        })
      : stableTraceValue({
          ir_version: trace.ir_version,
          events: trace.events.map((event) => ({
            event_id: event.event_id,
            seq: event.seq,
            event_index: event.event_index,
            type: event.type,
            role: event.role,
            actor: event.actor,
            payload: event.payload,
            caused_by: event.caused_by,
            authority: event.authority,
            sources: event.sources,
            sinks: event.sinks,
            normalized_content: event.normalized_content ?? null,
            tool_name: event.tool_name ?? null,
            call_id: event.call_id ?? null,
            tool_args_json: event.tool_args_json ?? null,
            tool_result_json: event.tool_result_json ?? null,
            error_text: event.error_text ?? null,
            legacy_combined_call_result: event.legacy_combined_call_result,
          })),
        });
  return createHash("sha256").update(json).digest("hex");
}
