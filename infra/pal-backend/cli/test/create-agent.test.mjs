import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build, chunkText, compileConfig, parseSkillMd, splitSpec, loadSpec } from "../src/create-agent.mjs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const PAL = require("../vendor/pal-agent-builder/generator.cjs");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");

test("chunkText splits with overlap", () => {
  const c = chunkText("a".repeat(3000), 1200, 100);
  assert.ok(c.length >= 3);
});

test("parseSkillMd reads frontmatter", () => {
  const s = parseSkillMd("---\nname: my-skill\ndescription: Use when testing\n---\n# My Skill\nbody", "x");
  assert.equal(s.slug, "my-skill");
  assert.equal(s.description, "Use when testing");
  assert.equal(s.name, "My Skill");
});

test("PAL gates become approval rules; write tools gated", () => {
  const { intake, backend } = splitSpec(loadSpec(path.join(root, "examples/tiny-faq/agent.yaml")));
  intake.classification.type = "write";
  intake.tools_needed = [
    { capability: "send email", suggested_provider: "Gmail", access: "write", already_connected: false },
    { capability: "update the lead sheet", suggested_provider: "Google Sheets", access: "write", already_connected: false },
  ];
  intake.approval_gates.always_gate = ["sending any email or message"];
  backend.billing.byok_discount_pct = 50;
  const m = PAL.buildManifest(intake);
  const cfg = compileConfig(intake, backend, m, "soul");
  assert.ok(cfg.approvals.rules.some((r) => r.match === "GMAIL_*" && r.action === "require_approval"));
  assert.ok(cfg.composio.toolkits.includes("googlesheets"));
  assert.equal(cfg.billing.byok_discount_pct, 50);
  assert.match(cfg.persona.system_prompt, /Non-goals/);
});

test("invalid intake is rejected", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pal-"));
  fs.writeFileSync(path.join(dir, "agent.yaml"), "agent_slug: x\n");
  await assert.rejects(build({ from: path.join(dir, "agent.yaml"), dryRun: true, offline: true }, () => {}), /PAL intake invalid/);
});

test("secrets in prompts are redacted", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pal-"));
  const spec = fs.readFileSync(path.join(root, "examples/tiny-faq/agent.yaml"), "utf8")
    .replace("file_gathering:", "file_gathering_unused:")
    .concat("\n  inputs:\n    prompts:\n      - \"my key is sk-abcdefghijklmnopqrstuvwxyz0123456789\"\n");
  fs.writeFileSync(path.join(dir, "agent.yaml"), spec);
  const out = path.join(dir, "out");
  await build({ from: path.join(dir, "agent.yaml"), out, offline: true }, () => {});
  const k = fs.readFileSync(path.join(out, "apps/agent/src/seed/knowledge.json"), "utf8");
  assert.ok(!k.includes("sk-abcdefghijklmnopqrstuvwxyz0123456789"));
  assert.ok(fs.existsSync(path.join(out, "agent/pal/soul.md")));
  assert.ok(fs.existsSync(path.join(out, "agent/covenant.md")));
  assert.match(fs.readFileSync(path.join(out, "apps/agent/wrangler.jsonc"), "utf8"), /"artis-faq-agent"/);
});
