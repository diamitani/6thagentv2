// Shared shapes for the seed files that `create-agent` writes into src/seed/.
export interface ApprovalRule {
  /** Glob over Composio tool slugs, e.g. "GMAIL_SEND_*" or "*_DELETE_*". */
  match: string;
  action: "allow" | "require_approval" | "deny";
  reason?: string;
}

export interface AgentConfig {
  slug: string;
  name: string;
  description: string;
  persona: { system_prompt: string; greeting?: string };
  model: { default: string; temperature?: number; max_steps?: number };
  pal: {
    /** One Must Act wholeness check: inputs a request must carry before the agent acts. */
    required_inputs: string[];
    /** Bounded defaults applied in the Expand stage when the user doesn't say. */
    defaults: Record<string, string | number | boolean>;
  };
  composio: { toolkits: string[]; user_id_prefix: string };
  approvals: { default: "allow" | "require_approval" | "deny"; rules: ApprovalRule[] };
  billing: {
    currency: string;
    byok_discount_pct: number;
    credits: {
      enabled: boolean;
      /** Hard-stop reservation per run, in cents. Run is refused if the balance can't cover it. */
      max_run_cents: number;
      /** Price charged per 1M tokens, in cents (input/output), incl. margin. */
      price_per_mtok_cents: { input: number; output: number };
      model: string;
    };
    tiers: Array<{ id: string; name: string; seats_max: number | null; price_monthly: number | null; contact_sales?: boolean }>;
  };
  schedules: Array<{ id: string; cron: string; prompt: string }>;
}

export interface SeedSkill {
  slug: string;
  name: string;
  description: string;
  category?: string;
  toolkits?: string[];
  body: string;
  source?: string;
}

export interface SeedKnowledge {
  sources: Array<{ id: string; kind: "prompt" | "file" | "link"; title: string; uri?: string; r2_key?: string; sha256?: string; status?: string }>;
  chunks: Array<{ id: string; source_id: string; text: string }>;
}

export interface Env {
  PalAgent: DurableObjectNamespace;
  FILES: R2Bucket;
  AGENT_SLUG: string;
  ALLOWED_ORIGINS: string;
  SUPABASE_URL: string;
  DEFAULT_MODEL: string;
  CREDITS_BASE_URL: string;
  AGENT_SHARED_SECRET: string;
  AGENT_ENCRYPTION_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  COMPOSIO_API_KEY?: string;
  CREDITS_PROVIDER_API_KEY?: string;
}
