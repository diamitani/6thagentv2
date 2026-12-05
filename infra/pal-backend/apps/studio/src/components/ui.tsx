import type { ReactNode } from "react";

export function PageHeader({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {sub ? <p className="mt-1 text-sm text-muted">{sub}</p> : null}
      </div>
      {children}
    </div>
  );
}

export function ErrorNote({ error }: { error: string | null }) {
  if (!error) return null;
  return <div className="mb-4 rounded-lg border border-red-400/40 bg-red-500/10 px-3 py-2 text-sm text-red-600 dark:text-red-300">{error}</div>;
}

export function Badge({ children, tone = "default" }: { children: ReactNode; tone?: "default" | "ok" | "warn" | "bad" }) {
  const t = { default: "border-line text-muted", ok: "border-emerald-500/40 text-emerald-600 dark:text-emerald-300", warn: "border-amber-500/40 text-amber-600 dark:text-amber-300", bad: "border-red-500/40 text-red-600 dark:text-red-300" }[tone];
  return <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs ${t}`}>{children}</span>;
}

export function statusTone(s: unknown): "default" | "ok" | "warn" | "bad" {
  const v = String(s);
  if (["completed", "executed", "approve", "active"].includes(v)) return "ok";
  if (["pending", "running", "blocked", "queued_for_approval"].includes(v)) return "warn";
  if (["failed", "rejected", "denied"].includes(v)) return "bad";
  return "default";
}
