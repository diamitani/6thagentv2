"use client";
import { use } from "react";
import { useApi } from "@/lib/client";
import { Badge, ErrorNote, PageHeader, statusTone } from "@/components/ui";

interface Step { kind: string; name: string; input: unknown; output: unknown; created_at: string }
interface Detail { run: Record<string, string | number | null>; steps: Step[]; approvals: Array<Record<string, string>> }

export default function Trace({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error } = useApi<Detail>(`/runs/${id}`);
  const run = data?.run;
  return (
    <div>
      <PageHeader title="Trace" sub={id} />
      <ErrorNote error={error} />
      {run ? (
        <div className="card mb-6 grid gap-3 text-sm sm:grid-cols-4">
          <div><div className="label">Status</div><Badge tone={statusTone(run.status)}>{String(run.status)}</Badge></div>
          <div><div className="label">Mode / model</div>{String(run.mode)} · {String(run.model)}</div>
          <div><div className="label">Tokens</div>{String(run.input_tokens ?? 0)} in / {String(run.output_tokens ?? 0)} out</div>
          <div><div className="label">Duration</div>{run.ms ? `${run.ms} ms` : "—"}</div>
          <div className="sm:col-span-4"><div className="label">Request</div>{String(run.request)}</div>
          {run.text ? <div className="sm:col-span-4"><div className="label">Answer</div><div className="whitespace-pre-wrap">{String(run.text)}</div></div> : null}
        </div>
      ) : null}
      <ol className="space-y-3">
        {(data?.steps ?? []).map((s, i) => (
          <li key={i} className="card">
            <div className="mb-2 flex items-center gap-2 text-sm"><span className="text-muted">#{i + 1}</span><Badge>{s.kind}</Badge><span className="font-medium">{s.name}</span><span className="ml-auto text-xs text-muted">{new Date(s.created_at).toLocaleTimeString()}</span></div>
            {s.input != null ? <pre className="mono max-h-64 overflow-auto whitespace-pre-wrap rounded bg-bg p-2 text-xs">{JSON.stringify(s.input, null, 2)}</pre> : null}
            {s.output != null ? <pre className="mono mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded bg-bg p-2 text-xs">{typeof s.output === "string" ? s.output : JSON.stringify(s.output, null, 2)}</pre> : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
