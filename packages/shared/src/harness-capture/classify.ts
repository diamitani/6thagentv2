import { DEFAULT_HARNESS_CATEGORIES } from "./catalog.js";
import type { HarnessClassification } from "./types.js";

export function classifyWithHeuristics(text: string, allowedSlugs?: readonly string[]): HarnessClassification {
  const haystack = text.toLowerCase();
  const allowed = new Set(allowedSlugs ?? DEFAULT_HARNESS_CATEGORIES.map((category) => category.slug));
  let best = DEFAULT_HARNESS_CATEGORIES.find((category) => category.slug === "uncategorized")!;
  let bestScore = 0;
  const matched: string[] = [];
  for (const category of DEFAULT_HARNESS_CATEGORIES) {
    if (category.slug === "uncategorized" || !allowed.has(category.slug)) continue;
    let score = 0;
    const hits: string[] = [];
    for (const keyword of category.keywords) {
      if (haystack.includes(keyword)) {
        score += keyword.includes(" ") ? 2 : 1;
        hits.push(keyword);
      }
    }
    if (score > bestScore) {
      best = category;
      bestScore = score;
      matched.splice(0, matched.length, ...hits);
    }
  }
  if (bestScore === 0 || !allowed.has(best.slug)) {
    return {
      slug: allowed.has("uncategorized") ? "uncategorized" : (allowedSlugs?.[0] ?? "uncategorized"),
      confidence: 15,
      reason: "No category keywords matched.",
      tags: [],
      source: "heuristic",
    };
  }
  return {
    slug: best.slug,
    confidence: Math.min(92, 40 + bestScore * 12),
    reason: `Matched ${matched.slice(0, 4).join(", ")} for ${best.name}.`,
    tags: matched.slice(0, 6),
    source: "heuristic",
  };
}

export function classificationFromRostrPayload(payload: unknown, allowedSlugs: readonly string[]): HarnessClassification | null {
  const object = payload !== null && typeof payload === "object" && !Array.isArray(payload) ? payload as Record<string, unknown> : null;
  if (!object) return null;
  const nested = object.result !== null && typeof object.result === "object" ? object.result as Record<string, unknown> : object;
  const slug = String(nested.slug ?? nested.category ?? nested.label ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (!slug || !allowedSlugs.includes(slug)) return null;
  const rawConfidence = typeof nested.confidence === "number" ? nested.confidence : Number(nested.confidence);
  const confidence = Number.isFinite(rawConfidence) ? Math.max(0, Math.min(100, rawConfidence <= 1 ? Math.round(rawConfidence * 100) : Math.round(rawConfidence))) : 50;
  const tags = Array.isArray(nested.tags) ? nested.tags.filter((tag): tag is string => typeof tag === "string").slice(0, 8) : [];
  const reason = typeof nested.reason === "string" && nested.reason.trim() ? nested.reason.trim().slice(0, 500) : "Classified by Rostr.";
  return { slug, confidence, reason, tags, source: "rostr" };
}

export function resolveClassification(text: string, rostr: HarnessClassification | null, allowedSlugs?: readonly string[]): HarnessClassification {
  if (rostr) return rostr;
  return classifyWithHeuristics(text, allowedSlugs);
}
