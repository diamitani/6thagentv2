import type { AdapterExecutionContext, AdapterExecutionResult } from "../types.js";
import { asNumber, asString, parseObject } from "../utils.js";
import { guardedHttpAdapterFetch } from "../http/remote-fetch.js";
import { buildPaperclipEnv } from "@paperclipai/adapter-utils/server-utils";

type RostrEvent = {
  type?: string;
  text?: string;
  error?: string;
  runId?: string;
  data?: { tasks?: Array<{ title?: string; status?: string; output?: string }> };
};

/** The agent's answer: its voice reply, else the finished task outputs from the run record. */
export function rostrReply(events: RostrEvent[]): string {
  const reply = [...events].reverse().find((e) => e.type === "reply" && e.text)?.text;
  if (reply) return reply;
  const tasks = events.find((e) => e.type === "done")?.data?.tasks ?? [];
  return tasks
    .filter((t) => t.status === "done" && t.output)
    .map((t) => `${t.title ?? "Task"}\n${t.output}`)
    .join("\n\n");
}

/** Parse a complete ROSTR server-sent-event body into its JSON events. */
export function parseRostrEvents(body: string): RostrEvent[] {
  const events: RostrEvent[] = [];
  for (const line of body.split("\n")) {
    if (!line.startsWith("data:")) continue;
    try {
      events.push(JSON.parse(line.slice(5).trim()) as RostrEvent);
    } catch {
      // Ignore partial or non-JSON frames.
    }
  }
  return events;
}

export function buildRostrInput(agent: { name: string }, context: Record<string, unknown>): string {
  const task = asString(context.paperclipTaskMarkdown, "").trim();
  return task
    ? `You are ${agent.name}.\n\n${task}`
    : `You are ${agent.name}. There is no assigned task. Reply with a one line status.`;
}

/**
 * Post the answer on the task and hand it back to whoever asked for it. Without
 * this the task stays open and the server keeps waking the agent to finish it.
 */
export async function handBack(ctx: AdapterExecutionContext, reply: string): Promise<void> {
  const issueId = asString(ctx.context.issueId, "");
  if (!issueId || !ctx.authToken) return;
  const url = `${buildPaperclipEnv(ctx.agent).PAPERCLIP_API_URL}/api/issues/${issueId}`;
  const headers = {
    "content-type": "application/json",
    authorization: `Bearer ${ctx.authToken}`,
    "x-paperclip-run-id": ctx.runId,
  };
  const current = await fetch(url, { headers });
  if (!current.ok) return;
  const owner = ((await current.json()) as { createdByUserId?: string | null }).createdByUserId;
  const patch = (body: Record<string, unknown>) =>
    fetch(url, { method: "PATCH", headers, body: JSON.stringify({ ...body, comment: reply }) });
  if (owner) {
    const review = await patch({ status: "in_review", assigneeAgentId: null, assigneeUserId: owner });
    if (review.ok) return;
  }
  const done = await patch({ status: "done" });
  if (!done.ok) await ctx.onLog("stderr", `Could not close the task (status ${done.status}).\n`);
}

export async function execute(ctx: AdapterExecutionContext): Promise<AdapterExecutionResult> {
  const { config, agent, context } = ctx;
  const baseUrl = asString(config.url, process.env.ROSTR_API_URL ?? "").replace(/\/+$/, "");
  const project = asString(config.project, "");
  const rostrAgent = asString(config.rostrAgent, "");
  const fail = (errorMessage: string): AdapterExecutionResult => ({
    exitCode: 1,
    signal: null,
    timedOut: false,
    errorMessage,
  });
  if (!baseUrl) return fail("Rostr is not connected: set the Rostr URL on this agent or ROSTR_API_URL on the server.");
  if (!project || !rostrAgent) return fail("Rostr agent needs both a project and a rostrAgent id.");

  const apiKey = process.env.ROSTR_API_KEY ?? "";
  // The key is only ever sent to the server-configured Rostr host, never to a URL typed on an agent.
  const envUrl = (process.env.ROSTR_API_URL ?? "").replace(/\/+$/, "");
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...(parseObject(config.headers) as Record<string, string>),
    ...(apiKey && baseUrl === envUrl ? { authorization: `Bearer ${apiKey}` } : {}),
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), asNumber(config.timeoutSec, 1800) * 1000);
  try {
    ctx.onDispatch?.();
    const res = await guardedHttpAdapterFetch(new URL(`${baseUrl}/api/v1/run`), {
      method: "POST",
      headers,
      body: JSON.stringify({ project_id: project, agent: rostrAgent, input: buildRostrInput(agent, context) }),
      signal: controller.signal,
    }, { responseTimeoutMs: asNumber(config.timeoutSec, 1800) * 1000 });
    const body = await res.text();
    if (!res.ok) return fail(`Rostr run failed with status ${res.status}: ${body.slice(0, 300)}`);

    const events = parseRostrEvents(body);
    for (const event of events) {
      const text = event.text ?? event.error;
      if (text) await ctx.onLog("stdout", `[${event.type ?? "event"}] ${text}\n`);
    }
    const error = events.find((event) => event.type === "error");
    if (error) return fail(error.error ?? error.text ?? "Rostr run reported an error.");
    const reply = rostrReply(events);
    if (!reply) return fail("Rostr returned no reply.");
    await handBack(ctx, reply).catch((err) => ctx.onLog("stderr", `Could not close the task: ${String(err)}\n`));
    return { exitCode: 0, signal: null, timedOut: false, summary: reply, resultJson: { summary: reply } };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return { exitCode: null, signal: null, timedOut: true, errorMessage: "Rostr run timed out", errorCode: "timeout" };
    }
    return fail(err instanceof Error ? err.message : "Rostr request failed");
  } finally {
    clearTimeout(timer);
  }
}
