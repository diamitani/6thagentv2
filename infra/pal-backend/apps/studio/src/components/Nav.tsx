import Link from "next/link";

const LINKS = [
  ["/", "Overview"],
  ["/playground", "Playground"],
  ["/instructions", "Instructions"],
  ["/skills", "Skills"],
  ["/knowledge", "Knowledge"],
  ["/traces", "Traces"],
  ["/approvals", "Approvals"],
  ["/billing", "Billing & BYOK"],
] as const;

export function Nav({ name, devMode, role }: { name: string; devMode: boolean; role: string }) {
  return (
    <aside className="flex w-56 shrink-0 flex-col border-r border-line bg-panel p-4">
      <div className="mb-6">
        <div className="text-xs uppercase tracking-widest text-muted">Studio</div>
        <div className="text-lg font-semibold">{name}</div>
      </div>
      <nav className="flex flex-col gap-1 text-sm">
        {LINKS.map(([href, label]) => (
          <Link key={href} href={href} className="rounded-md px-2 py-1.5 hover:bg-bg">{label}</Link>
        ))}
      </nav>
      <div className="mt-auto space-y-1 pt-6 text-xs text-muted">
        <div>Role: {role}</div>
        {devMode ? <div className="rounded bg-amber-500/15 px-2 py-1 text-amber-700 dark:text-amber-300">Dev mode (no Supabase auth)</div> : null}
      </div>
    </aside>
  );
}
