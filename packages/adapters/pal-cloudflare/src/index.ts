export const type = "pal_cloudflare";
export const label = "PAL Agent (Cloudflare)";

export const models: Array<{ id: string; label: string }> = [];

export const agentConfigurationDoc = `# pal_cloudflare agent configuration

Adapter: pal_cloudflare — the default agent backend (PAL template).

Use when:
- You want the agent to run on your own Cloudflare Agents SDK runtime: one Durable Object per company
  holding versioned system instructions, skills (progressive disclosure), knowledge, memory, run traces,
  an approvals queue and schedules.
- You want AI usage paid by the customer (BYOK key stored encrypted in their Durable Object) or by
  prepaid credits with a hard stop — never fronted by the operator.
- You built the agent from a PAL intake (agent.yaml) with \`create-agent\` (infra/pal-backend).

Don't use when:
- The agent must edit a local git worktree (use a local or sandboxed coding adapter instead).

Core fields:
- agentUrl (string, required): Worker URL, e.g. https://my-agent-agent.<sub>.workers.dev
- workspaceId (string, optional): Durable Object / Supabase org id. Defaults to the Paperclip company id.
- palManifestPath (string, optional): path to a create-agent output dir (or its apps/agent/src/seed dir).
  When set, the adapter syncs the PAL-compiled instructions and skills to the runtime whenever they change.
- timeoutSec (number, optional, default 300)
- promptTemplate (string, optional): heartbeat prompt template
- env.PAL_AGENT_SHARED_SECRET (secret, required): the worker's AGENT_SHARED_SECRET

Notes:
- A run with no BYOK key and no paid credit balance fails fast with errorCode pal_no_model_access (HTTP 402).
- Side-effecting tools (send, post, CRM writes) are queued in the runtime's approvals queue; the run
  result lists pending approval ids. Nothing executes until a human approves in the studio.
`;

/**
 * The backend skill agent for the default PAL backend (source: github.com/diamitani/pal-agent-setup-skill,
 * vendored at repo-root skills/pal-agent-setup). Attached by default to every new pal_cloudflare agent.
 */
export const PAL_BACKEND_SKILL_KEY = "paperclipai/paperclip/pal-agent-setup";

export { createServerAdapter } from "./server/index.js";
