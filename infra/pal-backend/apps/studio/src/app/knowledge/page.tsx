"use client";
import { useState } from "react";
import { api, useApi } from "@/lib/client";
import { Badge, ErrorNote, PageHeader } from "@/components/ui";

interface Source { id: string; kind: string; title: string; uri: string | null; r2_key: string | null; status: string; chunks: number; created_at: string }

export default function Knowledge() {
  const { data, error, reload } = useApi<{ sources: Source[] }>("/knowledge");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  async function addText() {
    try { await api("/knowledge", { method: "POST", body: JSON.stringify({ title: title || "Note", text, kind: "prompt" }) }); setTitle(""); setText(""); await reload(); } catch (e) { setErr((e as Error).message); }
  }
  async function upload(f: File | undefined) {
    if (!f) return;
    setErr(null);
    const res = await fetch(`/api/agent/files/uploads/${encodeURIComponent(f.name)}`, { method: "PUT", headers: { "content-type": f.type || "application/octet-stream" }, body: f });
    if (!res.ok) setErr((await res.json().catch(() => ({ error: res.statusText }))).error);
    await reload();
  }
  return (
    <div>
      <PageHeader title="Knowledge" sub="Prompts, files (stored in R2, text files chunked) and links the agent can search." />
      <ErrorNote error={error ?? err} />
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-muted"><tr><th className="p-3">Source</th><th className="p-3">Kind</th><th className="p-3">Chunks</th><th className="p-3">Status</th></tr></thead>
            <tbody>{(data?.sources ?? []).map((s) => (
              <tr key={s.id} className="border-t border-line"><td className="p-3">{s.title}<div className="mono text-xs text-muted">{s.uri ?? s.r2_key ?? ""}</div></td><td className="p-3"><Badge>{s.kind}</Badge></td><td className="p-3">{s.chunks}</td><td className="p-3 text-xs text-muted">{s.status}</td></tr>
            ))}</tbody>
          </table>
        </div>
        <div className="space-y-6">
          <div className="card"><div className="label">Upload a file (max 25 MB)</div><input type="file" className="text-xs" onChange={(e) => upload(e.target.files?.[0])} /></div>
          <div className="card">
            <div className="label">Add text</div>
            <input className="input mb-2" placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
            <textarea className="input h-40" value={text} onChange={(e) => setText(e.target.value)} />
            <button className="btn mt-2" disabled={!text.trim()} onClick={addText}>Add</button>
          </div>
        </div>
      </div>
    </div>
  );
}
