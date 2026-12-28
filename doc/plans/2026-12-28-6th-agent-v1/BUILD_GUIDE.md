# 6th Agent v1: build guide

Work top to bottom. Tags: N necessity, A anxiety (risk), P priority, O opportunity. A phase starts only when the one before passes its gate. Paths are from the repo root.

## PreD: decide

- [x] Review the live site and all four product repos
- [x] Confirm Paperclip, Hermes and Vercel limits
- [ ] **0.1 [N] Owner approves this plan and the prototype.** Done when: recorded in EXECUTION_HANDOFF.md
- [ ] **0.2 [N] Owner picks the always-on host.** Done when: an account exists

## D1: design

- [x] **1.1 [N] Clickable prototype of all six screens and setup**
- [ ] **1.2 [N] Role library.** One file per role: job, inputs, output, tools, limits, what good looks like. Done when: all 7 leaders and 11 starting specialists are written
- [ ] **1.3 [A] Tool rules table.** For each department and level, list allowed, ask-first and blocked actions. Done when: every customer-facing action asks first by default

**Gate:** the owner can explain each screen without help.

## D2: develop

### 2.1 [N] Prove the engine

- [ ] Install and run: `pnpm install`, then `pnpm dev`. Done when: `curl http://localhost:3100/api/health` returns ok
- [ ] Start Hermes from `docker/hermes-gateway-smoke/` with `API_SERVER_ENABLED=true` and a generated `API_SERVER_KEY`
- [ ] Create one agent with adapter `hermes_gateway`: `apiBaseUrl` (Hermes, port 8642), `apiKey` (same key), `paperclipApiUrl` (engine, port 3100). Steps: `doc/HERMES_GATEWAY_ONBOARDING.md`
- [ ] Give it one task. Done when: the task completes with a saved result and a recorded cost
- [ ] Repeat on a new Supabase project. Use the port 5432 URL for `DATABASE_MIGRATION_URL`, run `pnpm db:migrate`, turn off the Data API. Done when: the same task passes and the public key can read no table

**Gate:** one real task finished on Supabase. If this fails, stop and tell the owner.

### 2.2 [N] Company template

- [ ] Add `coo` and `legal` to `AGENT_ROLES` and `AGENT_ROLE_LABELS` in `packages/shared/src/constants.ts`. Sales uses `general` with the title Head of Sales. The database column is plain text, so no migration is expected
- [ ] Create `packages/teams-catalog/catalog/bundled/company-defaults/full-company/`, following `core-exec-team`: `TEAM.md` plus `agents/<slug>/AGENTS.md`
- [ ] Validate and build: `pnpm --filter @paperclipai/teams-catalog validate`, then `build`
- [ ] Test: `pnpm --filter @paperclipai/teams-catalog test`. Done when: installing creates the CEO, 6 leaders and 11 specialists with correct reporting lines

### 2.3 [N] Website to business profile

- [ ] Add a server service and route that reads up to 10 public pages of one site
- [ ] Block private and internal addresses, and check again after every redirect
- [ ] Produce a profile: what it sells, who buys, tone, competitors, unknowns. Each fact keeps its source page
- [ ] Save it as a company document that agents receive
- [ ] Test: a normal site, a dead site, an internal address, a page that says "ignore your instructions". Done when: the last two change nothing and leak nothing

### 2.4 [N] Add a business flow

- [ ] Build the five steps as a new page in `ui/src/pages/`, leaving `OnboardingWizard.tsx` in place under Advanced
- [ ] Create the company, goal, budget cap, team and Hermes profile. A retry must not create duplicates
- [ ] The CEO drafts the 30-day plan as an `approve_ceo_strategy` approval. Nothing runs before it is approved
- [ ] Done when: a new business goes from website to approved plan in under 15 minutes, with progress kept after a refresh

### 2.5 [N] Six simple screens

- [ ] Put the ivory, ink and bronze values in `ui/src/index.css`, the only token source allowed by `DESIGN.md`
- [ ] New navigation: Home, Team, Plan, Approvals, Tools, Autopilot. Move other pages under Advanced
- [ ] Reuse existing pages and components before writing new ones
- [ ] Test each screen when empty, loading, failing, full and at 380px wide

### 2.6 [A] Tool gate and autopilot

- [ ] Store a level per department and a log of every level change
- [ ] Turn levels into the existing tool policies (`allow`, `require_approval`, `block`) through the `/tools/policies` API
- [ ] Count approvals in a row without edits; reset on edit or decline
- [ ] Keep the always-ask list separate, so no level can switch it off
- [ ] Add Pause all agents
- [ ] Limit Hermes to tools that pass through the gate, with no direct email or posting access
- [ ] Test: tell an agent to send without asking. Done when: it is blocked and logged

### 2.7 [P] Leaders hire

- [ ] Leaders propose roles from the library through `hire_agent` approvals with a reason and cost
- [ ] Limit: 3 open proposals per leader and a team size cap
- [ ] Done when: an approved SEO hire appears on the org chart and receives a task

### 2.8 [P] First tools

- [ ] Connect and test Gmail, Google Drive, HubSpot and Slack, following `doc/connections/CONNECTOR-PLAYBOOK.md`
- [ ] Done when: each does one read, and one write only after approval

**Gate:** full journey passes with one real business. Run `pnpm typecheck` and tests for changed packages.

## D3: deploy

- [ ] **3.1 [N]** Deploy the engine and Hermes in `authenticated` + `public` mode, sign-ups closed, disk backed up, and Paperclip telemetry turned off (it is on by default)
- [ ] **3.2 [N]** Deploy the screens to a Vercel preview. Replace the current Harness-only API function with a route to the engine
- [ ] **3.3 [A]** Test sign-in, live updates and long requests through Vercel. If live updates fail, connect to the engine subdomain directly
- [ ] **3.4 [A]** Security check: separation, secrets, tool gate, restart, backup restore
- [ ] **3.5 [P]** Public home page and one-page owner guide
- [ ] **3.6 [N]** Move 6thagent.com. **Owner approval required**

**Gate:** the owner finishes the full journey alone on the live site.

## D4: learn and fix

- [ ] **4.1 [N]** Run the first business for a week, then add the other two
- [ ] **4.2 [P]** Review every edit and decline; improve that role's file
- [ ] **4.3 [P]** Put the best department on autopilot and check its log daily for a week
- [ ] **4.4 [O]** Decide whether to sell it. Price, separate containers and billing come first
