"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { Badge, ErrorNote, PageHeader, statusTone } from "@/components/ui";
import { AGENT } from "@/lib/agent-meta";

interface ChatResult { runId: string; status: string; text: string; mode: string; pendingApprovals: string[]; error?: string }
interface Turn { role: "user" | "agent"; text: string; meta?: ChatResult }

export default function Playground() {
  const [turns, setTurns] = useState<Turn[]>([{ role: "agent", text: AGENT.greeting }]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (new URLSearchParams(location.search).get("draft")) setDraft(localStorage.getItem("pal:draft-instructions"));
  }, []);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!msg.trim()) return;
    const text = msg;
    setMsg(""); setBusy(true); setErr(null);
    setTurns((t) => [...t, { role: "user", text }]);
    try {
      const r = await api<ChatResult>("/chat", { method: "POST", body: JSON.stringify({ message: text, trigger: "playground", instructions_override: draft ?? undefined }) });
      setTurns((t) => [...t, { role: "agent", text: r.text || r.error || "(no text)", meta: r }]);
    } catch (e2) { setErr((e2 as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Playground" sub="Runs are real (traced, billed to BYOK or credits). Side-effecting tools are queued for approval.">
        {draft ? <div className="flex items-center gap-2"><Badge tone="warn">testing draft instructions</Badge><button className="text-xs text-brand" onClick={() => setDraft(null)}>use active</button></div> : null}
      </PageHeader>
      <ErrorNote error={err} />
      <div className="card space-y-4">
        {turns.map((t, i) => (
          <div key={i} className={t.role === "user" ? "ml-auto max-w-[80%] rounded-2xl bg-brand px-4 py-2 text-sm text-white" : "max-w-[90%] rounded-2xl border border-line px-4 py-2 text-sm"}>
            <div className="whitespace-pre-wrap">{t.text}</div>
            {t.meta ? (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
                <Badge tone={statusTone(t.meta.status)}>{t.meta.status}</Badge>
                <span>mode: {t.meta.mode}</span>
                <Link className="text-brand" href={`/traces/${t.meta.runId}`}>trace →</Link>
                {t.meta.pendingApprovals.length ? <Link className="text-amber-600" href="/approvals">{t.meta.pendingApprovals.length} awaiting approval →</Link> : null}
                {t.meta.status === "blocked" ? <Link className="text-brand" href="/billing">add a key or credits →</Link> : null}
              </div>
            ) : null}
          </div>
        ))}
        {busy ? <div className="text-xs text-muted">thinking…</div> : null}
        <form onSubmit={send} className="flex gap-2 pt-2">
          <input className="input" placeholder={`Message ${AGENT.name}`} value={msg} onChange={(e) => setMsg(e.target.value)} />
          <button className="btn" disabled={busy}>Send</button>
        </form>
      </div>
    </div>
  );
}
