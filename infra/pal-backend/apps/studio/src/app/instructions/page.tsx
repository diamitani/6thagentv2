"use client";
import { useEffect, useState } from "react";
import { api, useApi } from "@/lib/client";
import { Badge, ErrorNote, PageHeader } from "@/components/ui";

interface Version { version: number; body: string; note: string; author: string; active: number; created_at: string }

export default function Instructions() {
  const { data, error, reload } = useApi<{ versions: Version[] }>("/instructions");
  const versions = data?.versions ?? [];
  const active = versions.find((v) => v.active);
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (active && !draft) setDraft(active.body); }, [active, draft]);

  async function save(activate: boolean) {
    setBusy(true); setErr(null);
    try { await api("/instructions", { method: "POST", body: JSON.stringify({ body: draft, note, activate }) }); setNote(""); await reload(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function activate(v: number) {
    try { await api("/instructions/activate", { method: "POST", body: JSON.stringify({ version: v }) }); await reload(); } catch (e) { setErr((e as Error).message); }
  }

  return (
    <div>
      <PageHeader title="System instructions" sub="Every save creates a new version. Test a draft in the Playground before activating." />
      <ErrorNote error={error ?? err} />
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="card">
          <label className="label">Draft</label>
          <textarea className="input mono h-[480px]" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <input className="input mt-3" placeholder="Change note (what and why)" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="mt-3 flex gap-2">
            <button className="btn" disabled={busy || !draft.trim()} onClick={() => save(true)}>Save & activate</button>
            <button className="btn-ghost" disabled={busy || !draft.trim()} onClick={() => save(false)}>Save as draft version</button>
            <button className="btn-ghost" onClick={() => { localStorage.setItem("pal:draft-instructions", draft); location.href = "/playground?draft=1"; }}>Test in playground</button>
          </div>
        </div>
        <div className="card">
          <div className="label">Versions</div>
          <ul className="space-y-2 text-sm">
            {versions.map((v) => (
              <li key={v.version} className="rounded-lg border border-line p-2">
                <div className="flex items-center justify-between">
                  <span className="font-medium">v{v.version}</span>
                  {v.active ? <Badge tone="ok">active</Badge> : <button className="text-xs text-brand" onClick={() => activate(v.version)}>activate</button>}
                </div>
                <div className="text-xs text-muted">{v.note || "—"} · {v.author} · {new Date(v.created_at).toLocaleString()}</div>
                <button className="mt-1 text-xs text-brand" onClick={() => setDraft(v.body)}>load into editor</button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
