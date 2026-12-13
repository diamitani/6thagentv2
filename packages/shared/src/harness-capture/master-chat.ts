import { harnessLabel } from "./catalog.js";
import { mostQuotaRemaining } from "./usage.js";
import type {
  HarnessMasterChatAnswer,
  HarnessMasterChatContextItem,
  HarnessMasterChatSnapshot,
} from "./types.js";

function includesAny(text: string, words: string[]): boolean {
  return words.some((word) => text.includes(word));
}

function withinWindow(activityAt: string | null, now: string, question: string): boolean {
  if (!activityAt) return !includesAny(question, ["today", "this week", "week"]);
  const at = new Date(activityAt).getTime();
  const current = new Date(now).getTime();
  if (!Number.isFinite(at) || !Number.isFinite(current)) return true;
  if (question.includes("today")) return new Date(activityAt).toISOString().slice(0, 10) === new Date(now).toISOString().slice(0, 10);
  if (question.includes("week")) return current - at <= 7 * 24 * 60 * 60 * 1000;
  return true;
}

function categoryMatch(item: HarnessMasterChatContextItem, question: string): boolean {
  const name = item.categoryName?.toLowerCase() ?? "";
  const slug = item.categorySlug?.toLowerCase() ?? "";
  if (!name && !slug) return false;
  return question.includes(name) || (slug.length > 2 && question.includes(slug)) || (question.includes("gtm") && (slug === "gtm" || name.includes("gtm"))) || (question.includes("engineering") && slug === "engineering");
}

function searchPhrase(question: string): string | null {
  const quoted = question.match(/"([^"]+)"|'([^']+)'/);
  const quotedValue = quoted?.[1] ?? quoted?.[2];
  if (quotedValue?.trim()) return quotedValue.trim().toLowerCase();
  const discussed = question.match(/discuss(?:ed|ing)?\s+(.+?)(?:\?|$)/i);
  if (discussed?.[1]) return discussed[1].replace(/^the\s+/i, "").trim().toLowerCase();
  const mention = question.match(/mention(?:ed|ing)?\s+(.+?)(?:\?|$)/i);
  if (mention?.[1]) return mention[1].trim().toLowerCase();
  return null;
}

function listLines(items: HarnessMasterChatContextItem[]): string {
  if (items.length === 0) return "No captured conversations match that scope.";
  return items.slice(0, 8).map((item) => `- ${item.title} (${harnessLabel(item.harness)}, ${item.categoryName ?? "Uncategorized"}): ${item.excerpt}`).join("\n");
}

export function answerMasterChatLocally(question: string, snapshot: HarnessMasterChatSnapshot): HarnessMasterChatAnswer {
  const normalized = question.trim().toLowerCase();
  if (!normalized) {
    return { runtime: "local", answer: "Ask about remaining quota, a category, or a phrase that appears in captured conversations." };
  }
  if (includesAny(normalized, ["quota", "remaining", "left", "budget"]) && includesAny(normalized, ["most", "highest", "which", "who"])) {
    const winner = mostQuotaRemaining(snapshot.usage);
    if (!winner) return { runtime: "local", answer: "No quota snapshots are stored yet. Sync provider usage from the Sources panel." };
    const percent = winner.remainingPercent == null ? "an unknown share" : `${winner.remainingPercent}%`;
    const reset = winner.resetsAt ? ` It resets at ${winner.resetsAt}.` : "";
    return {
      runtime: "local",
      answer: `${winner.harnessLabel} has the most quota left on ${winner.label}: ${percent} remaining.${reset} This answer uses the local capture store.`,
    };
  }
  if (includesAny(normalized, ["summar", "summary", "recap"])) {
    const matched = snapshot.conversations.filter((item) => categoryMatch(item, normalized) && withinWindow(item.activityAt, snapshot.now, normalized));
    const label = matched[0]?.categoryName ?? "matching";
    return {
      runtime: "local",
      answer: `${label} conversations in this scope:\n${listLines(matched)}\nThis summary was assembled locally from captured titles and excerpts.`,
    };
  }
  if (includesAny(normalized, ["find", "where", "discuss", "mention", "thread"])) {
    const phrase = searchPhrase(question) ?? normalized.replace(/[^a-z0-9 ._-]+/g, " ").trim();
    const matched = snapshot.conversations.filter((item) => `${item.title} ${item.excerpt} ${item.harness}`.toLowerCase().includes(phrase));
    return {
      runtime: "local",
      answer: matched.length === 0
        ? `No captured thread mentions “${phrase}”.`
        : `Threads that mention “${phrase}”:\n${listLines(matched)}`,
    };
  }
  const winner = mostQuotaRemaining(snapshot.usage);
  const byCategory = new Map<string, number>();
  for (const item of snapshot.conversations) {
    const key = item.categoryName ?? "Uncategorized";
    byCategory.set(key, (byCategory.get(key) ?? 0) + 1);
  }
  const categories = [...byCategory.entries()].sort((left, right) => right[1] - left[1]).slice(0, 4).map(([name, count]) => `${name} ${count}`).join(", ");
  return {
    runtime: "local",
    answer: `Captured ${snapshot.conversations.length} conversations${categories ? ` across ${categories}` : ""}. ${winner ? `${winner.harnessLabel} currently shows the most remaining quota (${winner.remainingPercent ?? "unknown"}%).` : "No quota snapshot is available yet."} Ask a narrower question about quota, a category, or a phrase.`,
  };
}

export function buildMasterChatContext(question: string, snapshot: HarnessMasterChatSnapshot): string {
  const usage = snapshot.usage.slice(0, 12).map((item) => `${item.harnessLabel} ${item.label}: ${item.remainingPercent ?? "unknown"}% remaining, status ${item.status}`).join("\n");
  const conversations = snapshot.conversations.slice(0, 20).map((item) => `${item.title} | ${harnessLabel(item.harness)} | ${item.categoryName ?? "Uncategorized"} | ${item.excerpt}`).join("\n");
  return `Question: ${question}\n\nUsage:\n${usage || "none"}\n\nConversations:\n${conversations || "none"}`;
}
