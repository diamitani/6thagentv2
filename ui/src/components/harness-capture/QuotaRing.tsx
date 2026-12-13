export function QuotaRing({
  percent,
  label,
  detail,
  tone,
}: {
  percent: number | null;
  label: string;
  detail?: string | null;
  tone?: "good" | "warn" | "accent";
}) {
  const remaining = percent == null ? null : Math.max(0, Math.min(100, percent));
  const used = remaining == null ? 0 : 100 - remaining;
  const resolved = tone ?? (remaining == null ? "accent" : remaining < 25 ? "warn" : remaining > 60 ? "good" : "accent");
  return (
    <div className="flex items-center gap-3">
      <svg viewBox="0 0 36 36" className="harness-ring-svg shrink-0" aria-hidden="true">
        <circle className="harness-ring-track" cx="18" cy="18" r="15.5" pathLength={100} />
        <circle
          className="harness-ring-value"
          data-tone={resolved}
          cx="18"
          cy="18"
          r="15.5"
          pathLength={100}
          strokeDasharray={`${used} ${100 - used}`}
        />
      </svg>
      <div className="min-w-0">
        <div className="text-2xl font-semibold tabular-nums tracking-tight">{remaining == null ? "—" : `${remaining}%`}</div>
        <div className="truncate text-sm">{label}</div>
        {detail ? <div className="harness-faint truncate text-xs">{detail}</div> : null}
      </div>
    </div>
  );
}
