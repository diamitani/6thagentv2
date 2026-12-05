"use client";
import Link from "next/link";
import { useApi } from "@/lib/client";
import { Badge, ErrorNote, PageHeader, statusTone } from "@/components/ui";

interface Run { id: string; created_at: string; trigger: string; request: string; status: string; mode: string; model: string; instructions_version: number; input_tokens: number | null; output_tokens: number | null; cost_cents: number | null; ms: number | null; error: string | null }

export default function Traces() {
  const { data, error, reload } = useApi<{ runs: Run[] }>("/runs");
  return (
    <div>
      <PageHeader title="Run traces" sub="Every run: PAL manifest, skills loaded, tool calls and results, approvals, tokens and cost.">
        <button className="btn-ghost" onClick={reload}>Refresh</button>
      </PageHeader>
      <ErrorNote error={error} />
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase text-muted"><tr><th className="p-3">When</th><th className="p-3">Request</th><th className="p-3">Status</th><th className="p-3">Mode</th><th className="p-3">Instr.</th><th className="p-3">Tokens</th><th className="p-3">Cost</th></tr></thead>
          <tbody>
            {(data?.runs ?? []).map((r) => (
              <tr key={r.id} className="border-t border-line">
                <td className="p-3 text-xs text-muted">{new Date(r.created_at).toLocaleString()}<div>{r.trigger}</div></td>
                <td className="p-3"><Link href={`/traces/${r.id}`} className="hover:text-brand">{r.request}</Link>{r.error ? <div className="text-xs text-red-500">{r.error}</div> : null}</td>
                <td className="p-3"><Badge tone={statusTone(r.status)}>{r.status}</Badge></td>
                <td className="p-3 text-xs">{r.mode}<div className="text-muted">{r.model}</div></td>
                <td className="p-3 text-xs">{r.instructions_version === -1 ? "draft" : `v${r.instructions_version}`}</td>
                <td className="p-3 text-xs">{(r.input_tokens ?? 0) + (r.output_tokens ?? 0)}</td>
                <td className="p-3 text-xs">{r.cost_cents != null ? `$${(r.cost_cents / 100).toFixed(2)}` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
