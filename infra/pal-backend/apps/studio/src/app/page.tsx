"use client";
import Link from "next/link";
import { useApi } from "@/lib/client";
import { PageHeader, ErrorNote } from "@/components/ui";
import { AGENT } from "@/lib/agent-meta";

interface State {
  workspace: string;
  agent: { name: string; description: string };
  instructions: { version: number; body: string };
  counts: Record<string, number>;
  composio_toolkits: string[];
}

export default function Overview() {
  const { data, error } = useApi<State>("/state");
  const c = data?.counts ?? {};
  const cards = [
    ["Active instructions", data ? `v${data.instructions.version}` : "—", "/instructions"],
    ["Skills enabled", c.skills ?? "—", "/skills"],
    ["Knowledge sources", c.knowledge_sources ?? "—", "/knowledge"],
    ["Runs", c.runs ?? "—", "/traces"],
    ["Pending approvals", c.pending_approvals ?? "—", "/approvals"],
  ] as const;
  return (
    <div>
      <PageHeader title={AGENT.name} sub={AGENT.description} />
      <ErrorNote error={error} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {cards.map(([label, value, href]) => (
          <Link key={label} href={href} className="card hover:border-brand">
            <div className="text-xs uppercase tracking-wide text-muted">{label}</div>
            <div className="mt-2 text-2xl font-semibold">{String(value)}</div>
          </Link>
        ))}
      </div>
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <div className="card">
          <div className="label">Workspace</div>
          <div className="mono text-sm">{data?.workspace ?? "—"}</div>
          <div className="label mt-4">Composio toolkits</div>
          <div className="flex flex-wrap gap-2 text-sm">{(data?.composio_toolkits ?? AGENT.composio_toolkits).map((t) => <span key={t} className="rounded-md border border-line px-2 py-0.5">{t}</span>)}</div>
        </div>
        <div className="card">
          <div className="label">Active system instructions (preview)</div>
          <pre className="mono max-h-64 overflow-auto whitespace-pre-wrap text-xs text-muted">{data?.instructions.body.slice(0, 1500) ?? ""}</pre>
        </div>
      </div>
    </div>
  );
}
