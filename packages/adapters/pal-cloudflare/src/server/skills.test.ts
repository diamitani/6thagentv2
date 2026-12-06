import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdapterExecutionContext } from "@paperclipai/adapter-utils";
import { collectPalSkills, isPalDeliverableSkill, listPalCloudflareSkills } from "./skills.js";
import { execute } from "./execute.js";
import { PAL_BACKEND_SKILL_KEY } from "../index.js";

const REPO_SKILL = path.resolve(__dirname, "../../../../../skills/pal-agent-setup");

function skillDir(root: string, slug: string, description = "Use when testing", refs: Record<string, string> = {}) {
  const dir = path.join(root, slug);
  fs.mkdirSync(path.join(dir, "references"), { recursive: true });
  fs.writeFileSync(path.join(dir, "SKILL.md"), `---\nname: ${slug}\ndescription: >-\n  ${description}\n  across two lines.\n---\n# ${slug}\nbody`);
  for (const [n, t] of Object.entries(refs)) fs.writeFileSync(path.join(dir, "references", n), t);
  return dir;
}
function config(entries: Array<{ key: string; source: string }>, desired: string[]) {
  return {
    agentUrl: "https://a.workers.dev",
    env: { PAL_AGENT_SHARED_SECRET: "s3cret" },
    paperclipRuntimeSkills: entries.map((e) => ({ key: e.key, runtimeName: e.key.split("/").pop(), source: e.source })),
    paperclipSkillSync: { desiredSkills: desired },
  } as Record<string, unknown>;
}

afterEach(() => vi.unstubAllGlobals());

describe("pal_cloudflare skill delivery", () => {
  it("treats Paperclip control-plane skills as non-deliverable and everything else as deliverable", () => {
    expect(isPalDeliverableSkill(PAL_BACKEND_SKILL_KEY)).toBe(true);
    expect(isPalDeliverableSkill("company/c1/my-skill")).toBe(true);
    for (const k of ["paperclip", "paperclip-board", "paperclip-create-agent", "para-memory-files", "first-task", "slack"]) {
      expect(isPalDeliverableSkill(`paperclipai/paperclip/${k}`)).toBe(false);
    }
  });

  it("collects only desired, deliverable skills, folding references into the body", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "palsk-"));
    const a = skillDir(root, "pal-agent-setup", "Build PAL agents", { "schema.md": "SCHEMA TEXT", "notes.txt": "ignored" });
    const b = skillDir(root, "paperclip");
    const c = skillDir(root, "not-desired");
    const entries = [
      { key: PAL_BACKEND_SKILL_KEY, source: a },
      { key: "paperclipai/paperclip/paperclip", source: b },
      { key: "company/c1/not-desired", source: c },
    ];
    const out = await collectPalSkills(config(entries, [PAL_BACKEND_SKILL_KEY, "paperclipai/paperclip/paperclip"]));
    expect(out.skills.map((s) => s.slug)).toEqual(["pal-agent-setup"]);
    expect(out.skills[0].description).toBe("Build PAL agents across two lines.");
    expect(out.skills[0].body).toContain("SCHEMA TEXT");
    expect(out.skills[0].body).not.toContain("ignored");
    expect(out.hash).toMatch(/^[0-9a-f]{16}$/);
    // no explicit preference -> nothing is delivered
    const none = await collectPalSkills({ paperclipRuntimeSkills: entries.map((e) => ({ ...e, runtimeName: "x" })) });
    expect(none.skills).toEqual([]);
  });

  it("lists skills as ephemeral/supported with the PAL skill configured", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "palsk-"));
    const a = skillDir(root, "pal-agent-setup");
    const snap = await listPalCloudflareSkills({ agentId: "a", companyId: "c", adapterType: "pal_cloudflare", config: config([{ key: PAL_BACKEND_SKILL_KEY, source: a }], [PAL_BACKEND_SKILL_KEY]) });
    expect(snap.supported).toBe(true);
    expect(snap.mode).toBe("ephemeral");
    expect(snap.entries.find((e) => e.key === PAL_BACKEND_SKILL_KEY)?.state).toBe("configured");
  });

  it("execute pushes skills to /api/skills once per content hash", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "palsk-"));
    const a = skillDir(root, "pal-agent-setup", "Build PAL agents", { "schema.md": "S" });
    const calls: Array<{ url: string; body: string }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url, body: String(init.body ?? "") });
      const body = url.endsWith("/api/chat") ? { runId: "r1", status: "completed", text: "ok", mode: "byok", pendingApprovals: [] }
        : url.endsWith("/api/skills") ? { slug: "pal-agent-setup" } : { run: {}, steps: [], approvals: [] };
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }));
    const base = { runId: "run-1", agent: { id: "agent-1", companyId: "company-1", name: "P", adapterType: "pal_cloudflare", adapterConfig: {} }, context: {}, onLog: async () => {} };
    const cfg = config([{ key: PAL_BACKEND_SKILL_KEY, source: a }], [PAL_BACKEND_SKILL_KEY]);
    const r1 = await execute({ ...base, config: cfg, runtime: { sessionId: null, sessionParams: null, sessionDisplayId: null, taskKey: null } } as unknown as AdapterExecutionContext);
    const pushes = calls.filter((c) => c.url.endsWith("/api/skills"));
    expect(pushes).toHaveLength(1);
    const sent = JSON.parse(pushes[0].body);
    expect(sent.slug).toBe("pal-agent-setup");
    expect(sent.skill_md).toContain("references/schema.md");
    expect(r1.sessionParams?.skillsHash).toMatch(/^[0-9a-f]{16}$/);
    await execute({ ...base, config: cfg, runtime: { sessionId: null, sessionParams: r1.sessionParams ?? null, sessionDisplayId: null, taskKey: null } } as unknown as AdapterExecutionContext);
    expect(calls.filter((c) => c.url.endsWith("/api/skills"))).toHaveLength(1);
  });

  it("a failed skill push never blocks the run", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "palsk-"));
    const a = skillDir(root, "pal-agent-setup");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.endsWith("/api/skills")) throw new Error("network down");
      const body = url.endsWith("/api/chat") ? { runId: "r1", status: "completed", text: "ok", mode: "byok", pendingApprovals: [] } : { run: {}, steps: [], approvals: [] };
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }));
    const r = await execute({ runId: "r", agent: { id: "a", companyId: "company-1", name: "P", adapterType: "pal_cloudflare", adapterConfig: {} }, context: {}, onLog: async () => {}, config: config([{ key: PAL_BACKEND_SKILL_KEY, source: a }], [PAL_BACKEND_SKILL_KEY]), runtime: { sessionId: null, sessionParams: null, sessionDisplayId: null, taskKey: null } } as unknown as AdapterExecutionContext);
    expect(r.exitCode).toBe(0);
    expect(r.sessionParams?.skillsHash).toBeNull();
  });

  it("the vendored repo skill is a valid deliverable (frontmatter, references folded)", async () => {
    const out = await collectPalSkills(config([{ key: PAL_BACKEND_SKILL_KEY, source: REPO_SKILL }], [PAL_BACKEND_SKILL_KEY]));
    expect(out.skills).toHaveLength(1);
    expect(out.skills[0].slug).toBe("pal-agent-setup");
    expect(out.skills[0].description).toMatch(/custom AI agent/);
    expect(out.skills[0].body).toContain("references/agent-yaml-schema.md");
    expect(out.skills[0].body.length).toBeLessThanOrEqual(60_000);
  });
});
