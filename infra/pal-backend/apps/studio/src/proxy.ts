import { NextResponse, type NextRequest } from "next/server";

// Exposes the pathname to server layouts (used to leave /login public).
export function proxy(req: NextRequest) {
  const headers = new Headers(req.headers);
  headers.set("x-pathname", req.nextUrl.pathname);
  return NextResponse.next({ request: { headers } });
}

export const config = { matcher: ["/((?!_next/|favicon.ico|api/).*)"] };
