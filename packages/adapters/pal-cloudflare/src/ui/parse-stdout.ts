import type { TranscriptEntry } from "@paperclipai/adapter-utils";

function str(v: unknown): string {
  if (typeof v === "string") return v;
  if (v == null) return "";
  try { return JSON.stringify(v, null, 2); } catch { return String(v); }
}

/** Maps the adapter's JSON-line events (pal.*) to Paperclip transcript entries. */
export function parsePalStdoutLine(line: string, ts: string): TranscriptEntry[] {
  let e: Record<string, unknown>;
  try { e = JSON.parse(line) as Record<string, unknown>; } catch { return line.trim() ? [{ kind: "stdout", ts, text: line }] : []; }
  switch (e.type) {
    case "pal.run_started":
      return [{ kind: "system", ts, text: `PAL run started (workspace ${str(e.workspaceId)})` }];
    case "pal.manifest_synced":
      return [{ kind: "system", ts, text: `PAL manifest ${str(e.hash)} synced: instructions v${str(e.instructionsVersion)}, ${str(e.skills)} skills` }];
    case "pal.step": {
      const name = str(e.name);
      if (e.kind === "tool_call") return [{ kind: "tool_call", ts, name, input: e.input, toolUseId: name }];
      if (e.kind === "tool_result") return [{ kind: "tool_result", ts, toolUseId: name, toolName: name, content: str(e.output).slice(0, 4000), isError: false }];
      if (e.kind === "pal") return [{ kind: "thinking", ts, text: `PAL manifest: ${str(e.output).slice(0, 2000)}` }];
      if (e.kind === "model") return [{ kind: "assistant", ts, text: str(e.output), channel: "progress" }];
      return [{ kind: "system", ts, text: `${str(e.kind)}: ${name}` }];
    }
    case "pal.result": {
      const pending = Array.isArray(e.pendingApprovals) ? e.pendingApprovals.length : 0;
      const out: TranscriptEntry[] = [];
      if (e.text) out.push({ kind: "assistant", ts, text: str(e.text), channel: "final" });
      if (pending) out.push({ kind: "system", ts, text: `${pending} action(s) awaiting human approval in the PAL studio` });
      if (e.status !== "completed") out.push({ kind: "stderr", ts, text: `PAL run ${str(e.status)}: ${str(e.error ?? e.text)}` });
      return out;
    }
    default:
      return [{ kind: "stdout", ts, text: line }];
  }
}
