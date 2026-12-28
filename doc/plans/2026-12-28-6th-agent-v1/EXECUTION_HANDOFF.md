# 6th Agent v1: execution handoff

**Done:** research, plan, prototype. **Not started:** product code. **Waiting on:** owner approval (task 0.1).

## Prompt for the builder

```
Build 6th Agent v1 in diamitani/6thagentv2, a Paperclip fork.
Read AGENTS.md, then doc/plans/2026-12-28-6th-agent-v1/MASTER_PLAN.md and BUILD_GUIDE.md.
Match the flows in prototype.html.

Start with 2.1: get the engine running, connect one Hermes agent through
hermes_gateway, and have it finish one real task. Then repeat on Supabase.
Do not begin 2.2 until that gate passes. Then work in order through 2.6.

Tick each box only after its "Done when" is true. Report what you ran and what failed.
The owner does not code, so explain decisions in plain language.
```

## Guardrails

**Never without the owner's explicit yes:** deploy to production, change the domain, send or post anything externally, spend money, delete data or files outside the project, run destructive database commands, expose secrets, write to Asana.

**Ask first:** creating paid services, writing to live systems, changing more than 10 records at once, work outside the build guide, new skills.

**Go ahead:** read, write project code, run tests, commit to the working branch, use local test data.

## Stop and tell the owner if

- The 2.1 gate fails after a real attempt
- An agent acts without a required approval
- One business can see another's data
- A key is missing or found in the repo
- The work needs something this plan rules out

## Chain

Planning (Claude Code) → **owner approval** → build (Claude Code) → owner test → launch approval

Resume with: "Continue the 6th Agent v1 plan."
