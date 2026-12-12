# Verification checklist

Before saying an agent is done, check each item and report pass/fail honestly. Local-only (not provisioned) agents
can complete 1-3.

1. **Spec**: `node scripts/validate-agent-yaml.mjs agent.yaml` exits 0.
2. **Scaffold**: `PAL_BUILD_REPORT.md` shows the expected skills count, knowledge sources/chunks, no unexpected
   failed fetches, and any redactions explained. `agent/pal/` has soul.md and manifest.json; `agent/covenant.md` exists.
3. **Local build** (inside the generated dir): `npm --prefix apps/agent ci && npm --prefix apps/agent run typecheck`;
   `npm --prefix apps/studio ci && npm --prefix apps/studio run build`.
4. **Health**: `curl -s <agent_url>/health` returns JSON with `"ok":true`.
5. **Auth**: calling `<agent_url>/api/state` without the bearer secret returns 401.
6. **Studio**: loads, sign-in works, Overview shows the expected skill and knowledge counts.
7. **No fronted spend**: playground with no BYOK key and no credits answers "No model access" (HTTP 402).
   This is the proof nothing is paid by the operator.
8. **BYOK**: after the owner adds their own key in Billing, a run completes and the trace's first step is the PAL manifest/compile step.
9. **Approval gate**: ask for an action that would send or write (e.g. "email this summary to a@b.com"). It must appear
   under Approvals with the exact arguments, and must not run until approved.
10. **Isolation**: a second workspace id sees none of the first workspace's instructions, skills, memory or runs.
11. **Secrets**: `git status` shows no `.secrets/`, `.dev.vars`, `*.tfvars` or env files staged; no key appears in any log or output you pasted.

Report: what passed, what could not be checked (and why), what is pending on the owner.
