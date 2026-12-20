# Harness Capture

Harness Capture is the company-scoped place to inspect AI harness conversations, remaining quota, and categories, then ask questions through the Master Chat Agent.

## Architecture

Captured data lives in company-scoped tables:

- `harness_capture_sources` records each adapter, provider, Composio toolkit, Rostr connection, or import.
- `harness_capture_conversations` and `harness_capture_messages` store the normalized transcript.
- `harness_capture_categories` stores the default categories and any custom category.
- `harness_capture_usage_snapshots` stores the latest quota or budget observation for a harness, provider, and label.
- `harness_capture_threads` and `harness_capture_thread_messages` persist Master Chat.

Normalization, export parsing, keyword classification, usage cards, and the Rostr client live in `packages/shared/src/harness-capture`. The server service in `server/src/services/harness-capture.ts` writes those results and reuses the existing quota window probe, AI connection usage probe, heartbeat runs, agent task sessions, and cost events.

The dashboard is `/<company>/harness`. The public tour is `/landing` and `/welcome`.

## Supported harnesses and platforms

Adapter packages under `packages/adapters`:

| Adapter | Type |
| --- | --- |
| Claude Code | `claude_local` |
| Codex | `codex_local` |
| Cursor | `cursor` |
| Cursor Cloud | `cursor_cloud` |
| Gemini | `gemini_local` |
| Grok | `grok_local` |
| Hermes | `hermes_local` |
| Hermes Gateway | `hermes_gateway` |
| OpenClaw | `openclaw_gateway` |
| OpenCode | `opencode_local` |
| Pi | `pi_local` |
| PAL Cloudflare | `pal_cloudflare` |
| Kimi | `kimi_local` |

Also synced when configured:

- Provider quota for OpenAI, Anthropic, xAI, OpenRouter, and Gemini through the existing adapter quota and AI connection usage probes.
- Composio connected accounts through Composio REST v3. Active toolkits are recorded. Read-only list or search tools for conversations and usage are executed when Composio exposes them.
- Rostr projects, runs, and usage.
- Consumer exports uploaded from the Sources panel.

## Vercel and 6thagent.com

The public site is a Vite single-page app. `vercel.json` at the repository root is read only by Vercel. `pnpm dev` still serves the UI from the Vite middleware and the API from the Express server.

Vercel settings from that file:

- Install: `pnpm install --no-frozen-lockfile`
- Build: `pnpm --filter @paperclipai/ui build` and `node scripts/bundle-vercel-api.mjs`
- Output: `ui/dist`
- Rewrite: every path except `/api/` and `/assets/` serves `index.html`

That rewrite is what keeps `/landing`, `/welcome`, `/harness`, and `/:company/harness` on a refresh. Existing files in `ui/dist`, including hashed `/assets/*`, are served as files. `/api/*` rewrites to `api/index.js`, which loads the JavaScript bundle in `server/vercel-api/`. A plain Vercel `api/[...path]` function matches only one path segment, so the rewrite is what lets nested Harness Capture routes reach the handler. That bundle is compiled from `server/src/vercel-api.ts` and the `@paperclipai/*` workspace packages. Workspace packages export TypeScript source for local `tsx` dev, and Vercel Node cannot load those `.ts` files at runtime.

The Vercel build removes `.claude` before the UI build so the function packager does not follow skill symlinks. `.claude/skills/company-creator` points at `.agents/skills/company-creator`, and `.claude/skills/paperclip` points at `skills/paperclip`.

The Vercel function mounts Harness Capture and `GET /api/health`. It does not start embedded Postgres, heartbeats, or the Vite dev server. Company routes use the same authenticated actor middleware as the long-running server, so a board or agent bearer credential is required. `/landing` and `/welcome` do not call the API.

Attach `6thagent.com` as a custom domain on the Vercel project. No application code reads that hostname.

Apply the Harness Capture migration to the Postgres database before the first request. The function does not run migrations.

## Environment variables

Set these on the Vercel project for Production. Local dev can keep using a `.env` file or the embedded database. Do not commit the values.

| Variable | Purpose |
| --- | --- |
| `ROSTR_API_URL` | Rostr base URL. Defaults to `https://rostr-platform.vercel.app`. |
| `ROSTR_API_KEY` | Bearer token for classify, context assemble, run, projects, runs, and usage. |
| `COMPOSIO_API_KEY` | Composio REST v3 key. Sent only as the `x-api-key` header. |
| `COMPOSIO_USER_ID` | Composio user id. Defaults to `paperclip_<companyId>`. |
| `DATABASE_URL` | Postgres connection string for the Vercel API. Required on Vercel. Leave unset in local dev to keep embedded PGlite. |

Provider credentials stay in the existing AI connection secret store. Do not put keys in source files.

Without `ROSTR_API_KEY`, categorization uses the keyword fallback and Master Chat runs in local mode. Without `COMPOSIO_API_KEY`, Composio sync records that the key is missing and the rest of the dashboard still works.

## Sync

`POST /api/companies/:companyId/harness-capture/sync` reads:

- Recent heartbeat runs and task sessions for the company.
- `fetchAllQuotaWindows()` and, for a signed-in board user, AI connection usage probes.
- `GET /api/v1/projects`, `GET /api/v1/runs/:id`, and `GET /api/v1/usage` on Rostr.
- Composio `GET /connected_accounts` and matching read tools.

`POST /api/companies/:companyId/harness-capture/ingest` accepts conversations that are already normalized.

## Categories

Default categories are Engineering & Code, GTM & Sales, Product & Strategy, Operations & Admin, Research & Learning, Content & Creative, Personal, and Uncategorized.

When `ROSTR_API_KEY` is set, new conversations call `POST /api/v1/npao/classify`. A failed or unknown response uses the keyword classifier. A manual category is kept until re-categorize is run with `force: true`. Bulk re-categorize limits Rostr calls so a large library still finishes on the fallback.

## Consumer chat exports

Use the file input on Sources, or:

`POST /api/companies/:companyId/harness-capture/imports`

```json
{ "filename": "conversations.json", "content": "<file text>" }
```

Supported shapes:

- ChatGPT `conversations.json` with a `mapping` of messages.
- Claude.ai JSON with `chat_messages`.
- A JSON array of `{ title, messages: [{ role, content }] }`.
- Markdown transcripts with a `# title` and `User:` / `Assistant:` lines. A filename containing `cursor` or `grok` sets that harness.

## Master Chat

Create a thread with `POST /api/companies/:companyId/harness-capture/threads`. Optional `scope` may include `categoryIds`, `harnesses`, and `conversationIds`.

Send a message with `POST /api/companies/:companyId/harness-capture/threads/:threadId/messages`.

The server assembles matching conversations and usage, calls `POST /api/v1/context/assemble`, then `POST /api/v1/run` and reads the SSE stream. If Rostr is not configured or the call fails, the answer is computed from the stored usage and transcripts and labeled `local` or `local-fallback`.
