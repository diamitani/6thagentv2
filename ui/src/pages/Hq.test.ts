import { describe, expect, it } from "vitest";
import { buildHqTree, currentWork } from "./Hq";

const agent = (id: string, reportsTo: string | null, status = "idle") => ({ id, reportsTo, status, name: id }) as never;

describe("HQ tree", () => {
  it("nests reports, drops terminated, and keeps orphans visible", () => {
    const roots = buildHqTree([agent("cos", null), agent("dir", "cos"), agent("gone", "cos", "terminated"), agent("lost", "missing")]);
    expect(roots.map((n) => n.agent.id)).toEqual(["cos", "lost"]);
    expect(roots[0]!.reports.map((n) => n.agent.id)).toEqual(["dir"]);
  });

  it("prefers the live run's task", () => {
    const work = currentWork(
      agent("a", null),
      [{ agentId: "a", status: "running", issueId: "2" }] as never,
      [{ id: "1", title: "queued", assigneeAgentId: "a", status: "todo" }, { id: "2", title: "now", assigneeAgentId: "a", status: "in_progress" }] as never,
    );
    expect(work).toMatchObject({ live: true, label: "now" });
  });
});
