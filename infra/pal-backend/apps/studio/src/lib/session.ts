import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";

export interface StudioSession {
  workspaceId: string;
  actor: string;
  role: "owner" | "admin" | "rep";
  devMode: boolean;
}

const supabaseConfigured = () => !!(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

export async function supabaseServer() {
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try { for (const c of list) store.set(c.name, c.value, c.options); } catch { /* called from a server component */ }
      },
    },
  });
}

/** Resolves the signed-in user's workspace (org) and role. Dev mode when Supabase isn't configured. */
export async function getSession(): Promise<StudioSession | null> {
  if (!supabaseConfigured()) {
    if (process.env.NODE_ENV === "production" && !process.env.DEV_WORKSPACE_ID) return null;
    return { workspaceId: process.env.DEV_WORKSPACE_ID ?? "dev-workspace", actor: "dev@localhost", role: "owner", devMode: true };
  }
  const sb = await supabaseServer();
  const { data } = await sb.auth.getUser();
  if (!data.user) return null;
  const { data: m } = await sb.from("memberships").select("org_id, role").eq("user_id", data.user.id).order("created_at").limit(1).maybeSingle();
  const admins = (process.env.STUDIO_ADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const email = (data.user.email ?? "").toLowerCase();
  if (!m) return null;
  const role = admins.includes(email) ? "owner" : ((m.role as StudioSession["role"]) ?? "rep");
  return { workspaceId: String(m.org_id), actor: email || data.user.id, role, devMode: false };
}

export const isAdmin = (s: StudioSession) => s.role === "owner" || s.role === "admin";
