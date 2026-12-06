import { NextRequest, NextResponse } from "next/server";
import { getSession, isAdmin } from "@/lib/session";
import { agentFetch } from "@/lib/agent";

// Writes that change the agent itself are admin-only. Reps can chat and read.
const ADMIN_WRITE = [/^\/instructions/, /^\/skills/, /^\/byok/, /^\/schedules/, /^\/knowledge/, /^\/files/];

async function handle(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "sign in required" }, { status: 401 });
  const { path } = await ctx.params;
  const sub = "/" + path.map(encodeURIComponent).join("/");
  const write = req.method !== "GET";
  if (write && ADMIN_WRITE.some((r) => r.test(sub)) && !isAdmin(session)) return NextResponse.json({ error: "admin only" }, { status: 403 });
  if (write && sub.startsWith("/approvals/") && !isAdmin(session) && process.env.STUDIO_REPS_CAN_APPROVE !== "true") {
    return NextResponse.json({ error: "only admins can approve actions" }, { status: 403 });
  }
  const init: RequestInit = { method: req.method, headers: { "content-type": req.headers.get("content-type") ?? "application/json" } };
  if (write) init.body = await req.arrayBuffer();
  const res = await agentFetch(session, sub + (req.nextUrl.search ?? ""), init);
  return new NextResponse(res.body, { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "application/json" } });
}

export { handle as GET, handle as POST, handle as PATCH, handle as PUT, handle as DELETE };
