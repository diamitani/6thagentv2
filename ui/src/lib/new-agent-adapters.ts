const CLOUD_ADAPTERS = new Set([
  "claude_local",
  "codex_local",
  "opencode_local",
  "grok_local",
  // Remote runtime (no local process), so it is safe on cloud instances.
  "pal_cloudflare",
]);

/** Creation policy shared by the picker and direct setup links. */
export function isNewAgentAdapterAllowed(
  type: string,
  {
    cloud,
    nativeRunnerEnabled,
  }: { cloud: boolean; nativeRunnerEnabled: boolean },
) {
  if (type === "paperclip_runner") return nativeRunnerEnabled;
  if (cloud) return CLOUD_ADAPTERS.has(type);
  return true;
}

/** The default agent backend: listed first in the picker and preselected for new agents. */
export const DEFAULT_NEW_AGENT_ADAPTER = "pal_cloudflare";
