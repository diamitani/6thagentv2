import meta from "@/generated/agent.json";

export interface Tier { id: string; name: string; seats_max: number | null; price_monthly: number | null; contact_sales?: boolean }
export const AGENT = meta as {
  slug: string; name: string; description: string; greeting: string;
  byok_discount_pct: number; tiers: Tier[]; credits_enabled: boolean; composio_toolkits: string[];
};

export function byokPrice(price: number | null) {
  if (price == null) return null;
  return Math.round(price * (1 - AGENT.byok_discount_pct / 100) * 100) / 100;
}
