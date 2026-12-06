"use client";
import { useState } from "react";
import Link from "next/link";
import { api, useApi } from "@/lib/client";
import { Badge, ErrorNote, PageHeader, statusTone } from "@/components/ui";

interface Approval { id: string; run_id: string; tool: string; args: Record<string, unknown>; status: string; created_at: string; decided_at: string | null; result: string | null }

export default function Approvals() {
  const { data, error, reload } = useApi<{ approvals: Approval[] }>("/approvals");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  async function decide(id: string, decision: "approve" | "reject") {
    setBusy(id); setErr(null);
    try { await api(`/approvals/${id}`, { method: "POST", body: JSON.stringify({ decision }) }); await reload(); } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  }
  return (
    <div>
      <PageHeader title="Approvals" sub="Sends, posts, CRM writes and other side effects wait here. Approving executes exactly the arguments shown." />
      <ErrorNote error={error ?? err} />
      <div className="space-y-3">
        {(data?.approvals ?? []).map((a) => (
          <div key={a.id} className="card">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
              <span className="mono font-medium">{a.tool}</span>
              <Badge tone={statusTone(a.status)}>{a.status}</Badge>
              <Link href={`/traces/${a.run_id}`} className="text-xs text-brand">trace</Link>
              <span className="ml-auto text-xs text-muted">{new Date(a.created_at).toLocaleString()}</span>
            </div>
            <pre className="mono max-h-72 overflow-auto whitespace-pre-wrap rounded bg-bg p-2 text-xs">{JSON.stringify(a.args, null, 2)}</pre>
            {a.status === "pending" ? (
              <div className="mt-3 flex gap-2">
                <button className="btn" disabled={busy === a.id} onClick={() => decide(a.id, "approve")}>Approve & run</button>
                <button className="btn-ghost" disabled={busy === a.id} onClick={() => decide(a.id, "reject")}>Reject</button>
              </div>
            ) : null}
          </div>
        ))}
        {data && !data.approvals.length ? <div className="card text-sm text-muted">Nothing waiting for approval.</div> : null}
      </div>
    </div>
  );
}
