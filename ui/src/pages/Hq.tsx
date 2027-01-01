import { useEffect, useMemo, useState } from "react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import type { Agent, Company, Issue } from "@paperclipai/shared";
import { Link } from "@/lib/router";
import { agentsApi } from "../api/agents";
import { heartbeatsApi, type LiveRunForIssue } from "../api/heartbeats";
import { issuesApi } from "../api/issues";
import { useBreadcrumbs } from "../context/BreadcrumbContext";
import { useCompany } from "../context/CompanyContext";
import { agentStatusDot, agentStatusDotDefault } from "../lib/status-colors";
import { cn } from "../lib/utils";
import { Button } from "@/components/ui/button";

const REFRESH_MS = 5000;

export type HqNode = { agent: Agent; reports: HqNode[] };

/** Oldest first, so every business lists its team in the order it was set up. */
const byCreated = (a: { createdAt?: Date | string }, b: { createdAt?: Date | string }) =>
  (new Date(a.createdAt ?? 0).getTime() || 0) - (new Date(b.createdAt ?? 0).getTime() || 0);

/** Build the reporting tree. Agents whose manager is missing surface as roots. */
export function buildHqTree(agents: Agent[]): HqNode[] {
  const live = agents.filter((a) => a.status !== "terminated").sort(byCreated);
  const nodes = new Map<string, HqNode>(live.map((agent) => [agent.id, { agent, reports: [] }]));
  const roots: HqNode[] = [];
  for (const node of nodes.values()) {
    const manager = node.agent.reportsTo ? nodes.get(node.agent.reportsTo) : undefined;
    if (manager && manager !== node) manager.reports.push(node);
    else roots.push(node);
  }
  return roots;
}

/** What an agent is working on: its live run first, then its open assigned task. */
export function currentWork(agent: Agent, runs: LiveRunForIssue[], issues: Issue[]) {
  const run = runs.find((r) => r.agentId === agent.id && (r.status === "running" || r.status === "queued"));
  const issue =
    (run?.issueId ? issues.find((i) => i.id === run.issueId) : undefined) ??
    issues.find((i) => i.assigneeAgentId === agent.id && i.status === "in_progress") ??
    issues.find((i) => i.assigneeAgentId === agent.id);
  if (run) return { live: true, label: issue?.title ?? "Running", issue };
  return { live: false, label: issue?.title ?? "", issue };
}

type Board = { company: Company; agents: Agent[]; runs: LiveRunForIssue[]; issues: Issue[]; loading: boolean; error: boolean };

function AgentRow({ node, board, onSelect, compact }: { node: HqNode; board: Board; onSelect: (a: Agent) => void; compact?: boolean }) {
  const work = currentWork(node.agent, board.runs, board.issues);
  return (
    <button
      type="button"
      onClick={() => onSelect(node.agent)}
      className={cn(
        "min-w-0 rounded-md border border-border text-left hover:bg-accent/50",
        compact ? "px-2 py-1" : "w-full px-3 py-1.5",
        work.live && "border-blue-400",
      )}
    >
      <span className="flex items-center gap-2">
        <span className={cn("h-2 w-2 shrink-0 rounded-full", agentStatusDot[node.agent.status] ?? agentStatusDotDefault)} />
        <span className={cn("truncate font-medium", compact ? "text-xs" : "text-sm")}>{node.agent.name}</span>
        {!compact && node.agent.title ? <span className="truncate text-xs text-muted-foreground">{node.agent.title}</span> : null}
      </span>
      {work.label ? <span className="block max-w-56 truncate pl-4 text-xs text-muted-foreground">{work.label}</span> : null}
    </button>
  );
}

function Branch({ node, board, onSelect }: { node: HqNode; board: Board; onSelect: (a: Agent) => void }) {
  const leaves = node.reports.filter((r) => r.reports.length === 0);
  const managers = node.reports.filter((r) => r.reports.length > 0);
  return (
    <div className="space-y-1">
      <AgentRow node={node} board={board} onSelect={onSelect} />
      {node.reports.length > 0 ? (
        <div className="ml-3 space-y-1 border-l border-border pl-3">
          {managers.map((child) => (
            <Branch key={child.agent.id} node={child} board={board} onSelect={onSelect} />
          ))}
          {leaves.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {leaves.map((child) => (
                <AgentRow key={child.agent.id} node={child} board={board} onSelect={onSelect} compact />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function AgentPanel({ board, agent, onClose }: { board: Board; agent: Agent; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [task, setTask] = useState("");
  const [report, setReport] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const work = currentWork(agent, board.runs, board.issues);
  const prefix = board.company.issuePrefix;

  async function act(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    setMessage("");
    try {
      await fn();
      setMessage(done);
      await queryClient.invalidateQueries({ queryKey: ["hq"] });
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  const field = "w-full rounded-md border border-border bg-transparent px-2 py-1.5 text-sm";
  return (
    <aside className="fixed inset-y-0 right-0 z-50 w-full max-w-sm space-y-4 overflow-y-auto border-l border-border bg-background p-4 shadow-xl">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">{agent.name}</h2>
          <p className="text-sm text-muted-foreground">{[agent.title, board.company.name].filter(Boolean).join(" · ")}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>
      </div>
      <dl className="space-y-2 text-sm">
        <div><dt className="text-xs text-muted-foreground">Status</dt><dd>{agent.status}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Working on</dt><dd>{work.label || "Nothing assigned"}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Can do</dt><dd>{agent.capabilities || "Not described yet"}</dd></div>
      </dl>
      <div className="flex flex-wrap gap-2">
        {agent.status === "paused" ? (
          <Button size="sm" disabled={busy} onClick={() => act(() => agentsApi.resume(agent.id, board.company.id), "Resumed")}>Resume</Button>
        ) : (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => act(() => agentsApi.pause(agent.id, board.company.id), "Paused")}>Pause</Button>
        )}
        <Button size="sm" variant="outline" asChild><Link to={`/${prefix}/agents/${agent.id}`}>Open agent</Link></Button>
        {work.issue ? <Button size="sm" variant="outline" asChild><Link to={`/${prefix}/issues/${work.issue.id}`}>Open task</Link></Button> : null}
      </div>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!task.trim()) return;
          void act(async () => {
            await issuesApi.create(board.company.id, { title: task.trim(), assigneeAgentId: agent.id, status: "todo" });
            setTask("");
          }, "Task assigned");
        }}
      >
        <input className={field} value={task} onChange={(e) => setTask(e.target.value)} placeholder="Give a task" aria-label="Give a task" />
        <Button type="submit" size="sm" disabled={busy || !task.trim()}>Assign</Button>
      </form>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!report.trim()) return;
          void act(async () => {
            await agentsApi.hire(board.company.id, {
              name: report.trim(),
              reportsTo: agent.id,
              adapterType: agent.adapterType,
              // A new hire runs on their manager's Rostr profile until they get their own.
              adapterConfig: agent.adapterType === "rostr" ? agent.adapterConfig : {},
            });
            setReport("");
          }, "Added to the team");
        }}
      >
        <input className={field} value={report} onChange={(e) => setReport(e.target.value)} placeholder="New employee reporting here" aria-label="New employee name" />
        <Button type="submit" size="sm" variant="outline" disabled={busy || !report.trim()}>Add employee</Button>
      </form>
      {message ? <p role="status" className="text-sm">{message}</p> : null}
    </aside>
  );
}

export function Hq() {
  const { companies } = useCompany();
  const { setBreadcrumbs } = useBreadcrumbs();
  const [selected, setSelected] = useState<{ companyId: string; agentId: string } | null>(null);
  const active = useMemo(() => companies.filter((c) => c.status !== "archived").sort(byCreated), [companies]);

  useEffect(() => setBreadcrumbs([{ label: "HQ" }]), [setBreadcrumbs]);

  const agentQueries = useQueries({
    queries: active.map((c) => ({ queryKey: ["hq", "agents", c.id], queryFn: () => agentsApi.list(c.id), refetchInterval: REFRESH_MS })),
  });
  const runQueries = useQueries({
    queries: active.map((c) => ({ queryKey: ["hq", "runs", c.id], queryFn: () => heartbeatsApi.liveRunsForCompany(c.id), refetchInterval: REFRESH_MS })),
  });
  const issueQueries = useQueries({
    queries: active.map((c) => ({
      queryKey: ["hq", "issues", c.id],
      queryFn: () => issuesApi.list(c.id, { status: "todo,in_progress,in_review,blocked" }),
      refetchInterval: REFRESH_MS,
    })),
  });

  const boards: Board[] = active.map((company, i) => ({
    company,
    agents: agentQueries[i]?.data ?? [],
    runs: runQueries[i]?.data ?? [],
    issues: issueQueries[i]?.data ?? [],
    loading: Boolean(agentQueries[i]?.isLoading),
    error: Boolean(agentQueries[i]?.isError || runQueries[i]?.isError || issueQueries[i]?.isError),
  }));

  const everyone = boards.flatMap((b) => b.agents.filter((a) => a.status !== "terminated"));
  const running = boards.reduce((n, b) => n + new Set(b.runs.filter((r) => r.status === "running").map((r) => r.agentId)).size, 0);
  const board = boards.find((b) => b.company.id === selected?.companyId);
  const agent = board?.agents.find((a) => a.id === selected?.agentId);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="text-2xl font-semibold">HQ</h1>
        <p className="text-sm text-muted-foreground">
          {active.length} businesses · {everyone.length} employees · {running} working now ·{" "}
          {everyone.filter((a) => a.status === "paused").length} paused · {everyone.filter((a) => a.status === "error").length} with errors
        </p>
      </div>
      <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(20rem, 1fr))" }}>
        {boards.map((b) => (
          <section key={b.company.id} className="space-y-2 rounded-lg border border-border p-3" aria-label={b.company.name}>
            <h2 className="font-semibold">{b.company.name}</h2>
            {b.error ? <p className="text-sm text-red-500">Could not load the latest data for this business.</p> : null}
            {b.loading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
            {!b.loading && !b.error && b.agents.length === 0 ? <p className="text-sm text-muted-foreground">No employees yet.</p> : null}
            {buildHqTree(b.agents).map((node) => (
              <Branch key={node.agent.id} node={node} board={b} onSelect={(a) => setSelected({ companyId: b.company.id, agentId: a.id })} />
            ))}
          </section>
        ))}
      </div>
      {board && agent ? <AgentPanel key={agent.id} board={board} agent={agent} onClose={() => setSelected(null)} /> : null}
    </div>
  );
}
