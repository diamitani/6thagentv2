"use client";
import { useMemo, useState } from "react";
import { api, useApi } from "@/lib/client";
import { Badge, ErrorNote, PageHeader } from "@/components/ui";

interface Skill { slug: string; name: string; description: string; category: string | null; enabled: number; source: string; chars: number }

export default function Skills() {
  const { data, error, reload } = useApi<{ skills: Skill[] }>("/skills");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<{ slug: string; body: string } | null>(null);
  const [upload, setUpload] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const skills = useMemo(() => (data?.skills ?? []).filter((s) => `${s.slug} ${s.name} ${s.description} ${s.category}`.toLowerCase().includes(q.toLowerCase())), [data, q]);

  async function toggle(s: Skill) {
    try { await api(`/skills/${s.slug}`, { method: "PATCH", body: JSON.stringify({ enabled: !s.enabled }) }); await reload(); } catch (e) { setErr((e as Error).message); }
  }
  async function view(slug: string) {
    try { const r = await api<{ body: string }>(`/skills/${slug}`); setOpen({ slug, body: r.body }); } catch (e) { setErr((e as Error).message); }
  }
  async function add() {
    try { await api("/skills", { method: "POST", body: JSON.stringify({ skill_md: upload }) }); setUpload(""); await reload(); } catch (e) { setErr((e as Error).message); }
  }
  async function readFile(f: File | undefined) { if (f) setUpload(await f.text()); }

  return (
    <div>
      <PageHeader title="Skills" sub="The agent only sees names + descriptions (progressive disclosure) and loads a skill's full SKILL.md when it picks one.">
        <input className="input max-w-xs" placeholder="Search skills" value={q} onChange={(e) => setQ(e.target.value)} />
      </PageHeader>
      <ErrorNote error={error ?? err} />
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-muted"><tr><th className="p-3">Skill</th><th className="p-3">Category</th><th className="p-3">Status</th><th className="p-3" /></tr></thead>
            <tbody>
              {skills.map((s) => (
                <tr key={s.slug} className="border-t border-line align-top">
                  <td className="p-3"><button className="font-medium hover:text-brand" onClick={() => view(s.slug)}>{s.name}</button><div className="mono text-xs text-muted">{s.slug}</div><div className="mt-1 line-clamp-2 text-xs text-muted">{s.description}</div></td>
                  <td className="p-3 text-xs text-muted">{s.category ?? "—"}</td>
                  <td className="p-3">{s.enabled ? <Badge tone="ok">enabled</Badge> : <Badge>disabled</Badge>}</td>
                  <td className="p-3"><button className="btn-ghost" onClick={() => toggle(s)}>{s.enabled ? "Disable" : "Enable"}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="space-y-6">
          <div className="card">
            <div className="label">Add or replace a skill (SKILL.md)</div>
            <input type="file" accept=".md,text/markdown" className="mb-2 text-xs" onChange={(e) => readFile(e.target.files?.[0])} />
            <textarea className="input mono h-48" placeholder={"---\nname: my-skill\ndescription: Use when ...\n---\n# My skill\n..."} value={upload} onChange={(e) => setUpload(e.target.value)} />
            <button className="btn mt-2" disabled={!upload.trim()} onClick={add}>Save skill</button>
          </div>
          {open ? (
            <div className="card">
              <div className="mb-2 flex items-center justify-between"><span className="label">{open.slug}</span><button className="text-xs text-brand" onClick={() => setOpen(null)}>close</button></div>
              <pre className="mono max-h-[480px] overflow-auto whitespace-pre-wrap text-xs">{open.body}</pre>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
