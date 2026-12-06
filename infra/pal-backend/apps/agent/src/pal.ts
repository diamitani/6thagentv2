/**
 * PAL — Prompt Abstraction Layer.
 * Deterministic, zero-token pre-pass that turns a raw request into a typed run manifest:
 *   Parse -> Ambiguity Scan -> Latent Intent -> Expand -> Compile
 * The manifest is stored as the first trace step of every run (so you can SEE what the
 * agent understood) and injected into the system prompt for the model loop.
 */
import type { AgentConfig } from "./types";

export interface SkillCard { slug: string; name: string; description: string; category?: string }

export interface RunManifest {
  request: string;
  parsed: { quantities: string[]; urls: string[]; emails_mentioned: number; words: number };
  ambiguity: { score: number; missing_inputs: string[]; questions: string[] };
  intent: { verbs: string[]; candidate_skills: Array<{ slug: string; score: number }> };
  expanded: Record<string, string | number | boolean>;
  wholeness: { complete: boolean; required: string[]; present: string[] };
  escalation: "auto-proceed" | "require-approval";
}

const STOP = new Set("the a an and or to of for in on with my our your me we is are be this that it at by from as please can you i".split(" "));

export function tokenize(s: string): string[] {
  return s.toLowerCase().replace(/[^a-z0-9\s-]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));
}

const ACTION_VERBS = ["find", "build", "draft", "send", "write", "research", "enrich", "score", "report", "update", "create", "clean", "schedule", "summarize", "analyze", "compare", "list", "post", "sync", "import", "export"];
const SIDE_EFFECT_VERBS = new Set(["send", "post", "update", "create", "sync", "import", "delete"]);

export function compile(request: string, cfg: AgentConfig, skills: SkillCard[]): RunManifest {
  const text = request.trim();
  const lower = text.toLowerCase();
  // 1. Parse
  const quantities = text.match(/\b\d+(?:[.,]\d+)?\s*(?:%|k|m|leads|companies|contacts|days|weeks|emails|rows)?\b/gi) ?? [];
  const urls = text.match(/https?:\/\/[^\s)]+/g) ?? [];
  const emails = text.match(/[\w.+-]+@[\w-]+\.[\w.]+/g) ?? [];
  const words = tokenize(text);

  // 2. Ambiguity scan + One Must Act wholeness against config.pal.required_inputs
  const required = cfg.pal.required_inputs ?? [];
  const present = required.filter((r) => tokenize(r).some((t) => lower.includes(t)));
  const missing = required.filter((r) => !present.includes(r));
  const questions = missing.map((m) => `What ${m} should I use?`);
  const ambiguity = Math.min(1, (missing.length ? 0.4 : 0) + (words.length < 4 ? 0.4 : 0) + (quantities.length ? 0 : 0.1));

  // 3. Latent intent: verbs + skill matching (keyword overlap with name/description)
  const verbs = ACTION_VERBS.filter((v) => lower.includes(v));
  const wordSet = new Set(words);
  const candidate_skills = skills
    .map((s) => {
      const toks = tokenize(`${s.name} ${s.description} ${s.slug.replace(/-/g, " ")}`);
      const hit = toks.filter((t) => wordSet.has(t)).length;
      return { slug: s.slug, score: toks.length ? Number((hit / Math.sqrt(toks.length)).toFixed(3)) : 0 };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  // 4. Expand with bounded defaults
  const expanded = { ...cfg.pal.defaults };

  // 5. Compile
  return {
    request: text,
    parsed: { quantities, urls, emails_mentioned: emails.length, words: words.length },
    ambiguity: { score: Number(ambiguity.toFixed(2)), missing_inputs: missing, questions },
    intent: { verbs, candidate_skills },
    expanded,
    wholeness: { complete: missing.length === 0, required, present },
    escalation: verbs.some((v) => SIDE_EFFECT_VERBS.has(v)) ? "require-approval" : "auto-proceed",
  };
}

export function systemPrompt(cfg: AgentConfig, instructions: string, skills: SkillCard[], manifest: RunManifest, memory: string[]): string {
  const menu = skills.map((s) => `- ${s.slug}: ${s.description}`).join("\n") || "- (no skills installed)";
  return [
    instructions,
    "",
    "## How you work (PAL)",
    "A run manifest compiled from the user's request is below. If wholeness.complete is false, ask the listed questions (or proceed with the expanded defaults and say so) before doing anything consequential.",
    "Skills use progressive disclosure: you only see names and descriptions. Call `load_skill` to read a skill's full instructions before using it.",
    "Use `search_knowledge` for facts from the agent's knowledge base and cite the source titles you used.",
    "External actions go through `composio_execute`. Anything that sends, posts, writes to a CRM, deletes or spends is queued for human approval; never claim it happened until approval is recorded.",
    "",
    "## Skill menu",
    menu,
    "",
    "## Run manifest",
    "```json",
    JSON.stringify(manifest, null, 2),
    "```",
    memory.length ? `\n## Workspace memory\n${memory.map((m) => `- ${m}`).join("\n")}` : "",
    `\nAgent: ${cfg.name}.`,
  ].join("\n");
}
