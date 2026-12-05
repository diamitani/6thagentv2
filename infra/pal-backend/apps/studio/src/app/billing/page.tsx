"use client";
import { useState } from "react";
import { api, useApi } from "@/lib/client";
import { Badge, ErrorNote, PageHeader } from "@/components/ui";
import { AGENT, byokPrice } from "@/lib/agent-meta";

interface Billing {
  mode: "byok" | "credits" | "none";
  byok: { provider: string; model: string; key: string } | null;
  byok_discount_pct: number;
  credits: { enabled: boolean; balance_cents: number | null; max_run_cents: number };
  presets: string[];
}

export default function BillingPage() {
  const { data, error, reload } = useApi<Billing>("/billing");
  const [provider, setProvider] = useState("openai");
  const [model, setModel] = useState("gpt-4.1-mini");
  const [key, setKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [err, setErr] = useState<string | null>(null);

  async function saveKey(e: React.FormEvent) {
    e.preventDefault(); setErr(null);
    try { await api("/byok", { method: "POST", body: JSON.stringify({ provider, model, api_key: key, base_url: baseUrl || undefined }) }); setKey(""); await reload(); }
    catch (e2) { setErr((e2 as Error).message); }
  }
  async function removeKey() { try { await api("/byok", { method: "DELETE" }); await reload(); } catch (e) { setErr((e as Error).message); } }

  return (
    <div>
      <PageHeader title="Billing & model access" sub="This platform never fronts AI spend: runs use your own key (BYOK) or prepaid credits with a hard stop at zero." />
      <ErrorNote error={error ?? err} />
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card">
          <div className="mb-3 flex items-center gap-2"><span className="font-medium">Bring your own key</span><Badge tone="ok">{AGENT.byok_discount_pct}% off plans</Badge></div>
          {data?.byok ? (
            <div className="mb-4 rounded-lg border border-line p-3 text-sm">Active: {data.byok.provider} · {data.byok.model} · key {data.byok.key} <button className="ml-2 text-xs text-red-500" onClick={removeKey}>remove</button></div>
          ) : null}
          <form onSubmit={saveKey} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label">Provider</label><select className="input" value={provider} onChange={(e) => setProvider(e.target.value)}>{(data?.presets ?? ["openai"]).map((p) => <option key={p}>{p}</option>)}<option value="custom">custom (OpenAI-compatible)</option></select></div>
              <div><label className="label">Model</label><input className="input" value={model} onChange={(e) => setModel(e.target.value)} /></div>
            </div>
            {provider === "custom" ? <div><label className="label">Base URL</label><input className="input" placeholder="https://.../v1" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} /></div> : null}
            <div><label className="label">API key</label><input className="input mono" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} /></div>
            <p className="text-xs text-muted">Encrypted (AES-GCM) inside your workspace&apos;s agent. Only the last 4 characters are ever shown again.</p>
            <button className="btn" disabled={key.length < 10}>Save key</button>
          </form>
        </div>
        <div className="card">
          <div className="mb-3 font-medium">Prepaid credits</div>
          {AGENT.credits_enabled ? (
            <>
              <div className="text-3xl font-semibold">{data?.credits.balance_cents != null ? `$${(data.credits.balance_cents / 100).toFixed(2)}` : "—"}</div>
              <p className="mt-2 text-sm text-muted">Each run reserves up to ${((data?.credits.max_run_cents ?? 0) / 100).toFixed(2)} before calling the model and settles the actual cost after. No balance, no run. Credits are added only after your payment clears.</p>
            </>
          ) : <p className="text-sm text-muted">This agent is BYOK-only.</p>}
          <div className="mt-4 text-sm">Current mode: <Badge tone={data?.mode === "none" ? "bad" : "ok"}>{data?.mode ?? "—"}</Badge></div>
        </div>
      </div>
      <div className="mt-6 card">
        <div className="mb-3 font-medium">Plans</div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {AGENT.tiers.map((t) => (
            <div key={t.id} className="rounded-lg border border-line p-4">
              <div className="font-medium">{t.name}</div>
              <div className="text-xs text-muted">{t.seats_max ? `up to ${t.seats_max} seat${t.seats_max > 1 ? "s" : ""}` : "volume pricing"}</div>
              {t.price_monthly != null ? (
                <div className="mt-2 text-sm"><div><span className="text-xl font-semibold">${t.price_monthly}</span>/mo with credits</div>{AGENT.byok_discount_pct ? <div className="text-emerald-600 dark:text-emerald-300">${byokPrice(t.price_monthly)}/mo with BYOK</div> : null}</div>
              ) : <div className="mt-2 text-sm">Contact sales</div>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
