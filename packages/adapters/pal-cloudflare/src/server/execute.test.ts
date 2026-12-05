import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdapterExecutionContext } from "@paperclipai/adapter-utils";
import { execute } from "./execute.js";
import { parsePalStdoutLine } from "../ui/parse-stdout.js";

type Call = { url: string; init: RequestInit };

function mockFetch(handler: (url: string, init: RequestInit) => { status: number; body: unknown }) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    const r = handler(url, init);
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json" } });
  }));
  return calls;
}

function ctx(overrides: Partial<AdapterExecutionContext> = {}) {
  const logs: string[] = [];
  const c = {
    runId: "run-1",
    agent: { id: "agent-1", companyId: "company-1", name: "Markus", adapterType: "pal_cloudflare", adapterConfig: {} },
    runtime: { sessionId: null, sessionParams: null, sessionDisplayId: null, taskKey: null },
    config: { agentUrl: "https://markus-agent.example.workers.dev", env: { PAL_AGENT_SHARED_SECRET: "s3cret" }, promptTemplate: "Work for {{agent.name}}" },
    context: {},
    onLog: async (_s: "stdout" | "stderr", chunk: string) => { logs.push(chunk); },
    ...overrides,
  } as unknown as AdapterExecutionContext;
  return Object.assign(c, { logs });
}

const RUN = { run: { input_tokens: 1200, output_tokens: 80, cost_cents: 3, model: "openai/gpt-4.1-mini" }, steps: [{ kind: "tool_call", name: "load_skill", input: { slug: "x" }, output: null, created_at: "" }], approvals: [] };

afterEach(() => vi.unstubAllGlobals());

describe("pal_cloudflare execute", () => {
  it("fails fast without config", async () => {
    const c = ctx({ config: { env: {} } });
    const r = await execute(c);
    expect(r.exitCode).toBe(1);
    expect(r.errorCode).toBe("pal_config_missing");
  });

  it("runs a chat turn with the company as workspace and maps credits usage", async () => {
    const calls = mockFetch((url) => url.endsWith("/api/chat")
      ? { status: 200, body: { runId: "abc12345-0000", status: "completed", text: "done", mode: "credits", pendingApprovals: ["ap-1"] } }
      : { status: 200, body: RUN });
    const c = ctx();
    const r = await execute(c);
    expect(r.exitCode).toBe(0);
    expect(r.usage).toEqual({ inputTokens: 1200, outputTokens: 80 });
    expect(r.costUsd).toBeCloseTo(0.03);
    expect(r.billingType).toBe("credits");
    expect(r.resultJson?.pendingApprovals).toEqual(["ap-1"]);
    const headers = new Headers(calls[0].init.headers);
    expect(headers.get("authorization")).toBe("Bearer s3cret");
    expect(headers.get("x-workspace-id")).toBe("company-1");
    expect(JSON.parse(String(calls[0].init.body)).message).toContain("Work for Markus");
    const entries = c.logs.flatMap((l) => parsePalStdoutLine(l.trim(), "t"));
    expect(entries.some((e) => e.kind === "tool_call")).toBe(true);
    expect(entries.some((e) => e.kind === "assistant" && e.text === "done")).toBe(true);
  });

  it("reports no-model-access (never fronted spend) as a distinct error", async () => {
    mockFetch((url) => url.endsWith("/api/chat")
      ? { status: 402, body: { runId: "r2", status: "blocked", text: "No model access", mode: "none", pendingApprovals: [] } }
      : { status: 200, body: { run: {}, steps: [], approvals: [] } });
    const r = await execute(ctx());
    expect(r.exitCode).toBe(1);
    expect(r.errorCode).toBe("pal_no_model_access");
    expect(r.costUsd).toBe(0);
  });

  it("syncs a PAL manifest once, keyed by hash", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pal-"));
    const seed = path.join(dir, "apps/agent/src/seed");
    fs.mkdirSync(seed, { recursive: true });
    fs.writeFileSync(path.join(seed, "agent.config.json"), JSON.stringify({ persona: { system_prompt: "You are Markus." } }));
    fs.writeFileSync(path.join(seed, "skills.json"), JSON.stringify({ skills: [{ slug: "s1", name: "S1", description: "Use when", body: "---\nname: s1\ndescription: Use when\n---\nbody" }] }));
    const calls = mockFetch((url) => url.endsWith("/api/instructions") ? { status: 200, body: { version: 2 } }
      : url.endsWith("/api/skills") ? { status: 200, body: { slug: "s1" } }
      : url.endsWith("/api/chat") ? { status: 200, body: { runId: "r3", status: "completed", text: "ok", mode: "byok", pendingApprovals: [] } }
      : { status: 200, body: RUN });
    const c = ctx({ config: { agentUrl: "https://a.workers.dev", env: { PAL_AGENT_SHARED_SECRET: { type: "plain", value: "s3cret" } }, palManifestPath: dir } } as Partial<AdapterExecutionContext>);
    const r1 = await execute(c);
    expect(calls.filter((x) => x.url.endsWith("/api/instructions")).length).toBe(1);
    expect(r1.billingType).toBe("api");
    expect(r1.costUsd).toBe(0);
    const c2 = ctx({ config: c.config, runtime: { sessionId: null, sessionParams: r1.sessionParams ?? null, sessionDisplayId: null, taskKey: null } } as Partial<AdapterExecutionContext>);
    await execute(c2);
    expect(calls.filter((x) => x.url.endsWith("/api/instructions")).length).toBe(1);
  });
});
