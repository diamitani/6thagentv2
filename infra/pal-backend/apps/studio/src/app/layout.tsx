import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import "./globals.css";
import { AGENT } from "@/lib/agent-meta";
import { getSession } from "@/lib/session";
import { Nav } from "@/components/Nav";

export const metadata: Metadata = { title: `${AGENT.name} Studio`, description: AGENT.description };
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const path = (await headers()).get("x-pathname") ?? "";
  const session = await getSession();
  const publicPage = path.startsWith("/login") || path.startsWith("/auth");
  if (!session && !publicPage) redirect("/login");
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        {session && !publicPage ? (
          <div className="flex min-h-screen">
            <Nav name={AGENT.name} devMode={session.devMode} role={session.role} />
            <main className="flex-1 overflow-x-hidden p-8">{children}</main>
          </div>
        ) : (
          <main className="p-8">{children}</main>
        )}
      </body>
    </html>
  );
}
