import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { AdapterSkillContext, AdapterSkillSnapshot } from "@paperclipai/adapter-utils";
import {
  buildRuntimeMountedSkillSnapshot,
  readPaperclipRuntimeSkillEntries,
  readPaperclipSkillSyncPreference,
  resolvePaperclipDesiredSkillNames,
} from "@paperclipai/adapter-utils/server-utils";
import { parseFrontmatterMarkdown } from "@paperclipai/shared";

const __moduleDir = path.dirname(fileURLToPath(import.meta.url));
const PAPERCLIP_PREFIX = "paperclipai/paperclip/";
/**
 * Paperclip control-plane skills drive the Paperclip API from a shell. The PAL runtime has no Paperclip
 * access, so they stay in Paperclip and are not pushed. Every other desired skill is delivered.
 */
const CONTROL_PLANE_SKILLS = new Set([
  "paperclip", "paperclip-board", "paperclip-converting-plans-to-tasks", "paperclip-create-agent",
  "para-memory-files", "first-task", "slack", "agentmail",
]);
const MAX_SKILL_CHARS = 60_000;
const MAX_REFERENCE_CHARS = 20_000;

export function isPalDeliverableSkill(key: string): boolean {
  const k = key.trim().toLowerCase();
  if (!k.startsWith(PAPERCLIP_PREFIX)) return true;
  return !CONTROL_PLANE_SKILLS.has(k.slice(PAPERCLIP_PREFIX.length));
}

async function buildSnapshot(config: Record<string, unknown>): Promise<AdapterSkillSnapshot> {
  const availableEntries = await readPaperclipRuntimeSkillEntries(config, __moduleDir);
  const desiredSkills = resolvePaperclipDesiredSkillNames(config, availableEntries);
  return buildRuntimeMountedSkillSnapshot({
    adapterType: "pal_cloudflare",
    availableEntries,
    desiredSkills,
    configuredDetail: (entry) =>
      isPalDeliverableSkill(entry.key)
        ? "Will be pushed to the PAL runtime (/api/skills) when its content changes, on the next run."
        : "Paperclip control-plane skill: stays in Paperclip. The PAL runtime has no Paperclip API access.",
  });
}

export async function listPalCloudflareSkills(ctx: AdapterSkillContext): Promise<AdapterSkillSnapshot> {
  return buildSnapshot(ctx.config);
}

export async function syncPalCloudflareSkills(ctx: AdapterSkillContext, _desiredSkills: string[]): Promise<AdapterSkillSnapshot> {
  return buildSnapshot(ctx.config);
}

export interface PalDeliverySkill {
  key: string;
  slug: string;
  name: string;
  description: string;
  body: string;
}

const slugOf = (key: string) => key.split("/").pop()!.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");

/**
 * Desired (assigned) company skills that should be delivered to the PAL runtime: SKILL.md plus its top-level
 * references/*.md folded in as sections, because the runtime loads a skill as one document (load_skill).
 */
export async function collectPalSkills(config: Record<string, unknown>): Promise<{ hash: string; skills: PalDeliverySkill[]; skipped: string[] }> {
  if (!readPaperclipSkillSyncPreference(config).explicit) return { hash: "", skills: [], skipped: [] };
  const available = await readPaperclipRuntimeSkillEntries(config, __moduleDir);
  const desired = new Set(resolvePaperclipDesiredSkillNames(config, available));
  const skills: PalDeliverySkill[] = [];
  const skipped: string[] = [];
  for (const entry of available) {
    if (!desired.has(entry.key) || entry.sourceStatus === "missing") continue;
    if (!isPalDeliverableSkill(entry.key)) continue;
    let raw: string;
    try {
      raw = await fs.readFile(path.join(entry.source, "SKILL.md"), "utf8");
    } catch {
      skipped.push(entry.key);
      continue;
    }
    const doc = parseFrontmatterMarkdown(raw);
    const slug = slugOf(entry.key);
    const description = typeof doc.frontmatter.description === "string" ? doc.frontmatter.description.replace(/\s+/g, " ").trim() : "";
    if (!slug || !description) { skipped.push(entry.key); continue; }
    let body = raw;
    const refsDir = path.join(entry.source, "references");
    const refs = (await fs.readdir(refsDir, { withFileTypes: true }).catch(() => [])).filter((e) => e.isFile() && e.name.endsWith(".md")).map((e) => e.name).sort();
    for (const name of refs) {
      const text = (await fs.readFile(path.join(refsDir, name), "utf8").catch(() => "")).slice(0, MAX_REFERENCE_CHARS);
      if (text) body += `\n\n---\n\n<!-- references/${name} -->\n${text}`;
    }
    skills.push({ key: entry.key, slug, name: typeof doc.frontmatter.name === "string" ? doc.frontmatter.name : slug, description, body: body.slice(0, MAX_SKILL_CHARS) });
  }
  skills.sort((a, b) => a.slug.localeCompare(b.slug));
  const hash = skills.length ? createHash("sha256").update(JSON.stringify(skills.map((s) => [s.slug, s.description, s.body]))).digest("hex").slice(0, 16) : "";
  return { hash, skills, skipped };
}
