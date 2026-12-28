# 6th Agent v1: master plan

Status: proposed, waiting for owner approval. Date: 2026-12-28. Owner: the product owner.
Companions: [BUILD_GUIDE.md](BUILD_GUIDE.md), [EXECUTION_HANDOFF.md](EXECUTION_HANDOFF.md), [prototype.html](prototype.html), architecture.png

## The short version

6th Agent gives every business you own its own AI company: a CEO, department leaders, and the specialists each leader hires. You paste a website, set a goal, approve the team and the plan, and connect tools. Agents start by drafting for your approval. Each department earns autopilot separately.

**Build on `6thagentv2`.** It is already a fork of Paperclip, and Paperclip already has companies, org charts, hiring approvals, budgets, schedules, tool connections and Hermes support. v1 adds what is missing: the website-to-team setup, a full six-department team, the autopilot ladder, and a much simpler set of screens.

**Vercel cannot run the whole thing.** Paperclip keeps timers running all day to wake agents. Vercel stops a function after 800 seconds (1,800 in beta). So Vercel hosts the site and app screens, Supabase holds the data, and one small always-on server runs Paperclip and Hermes.

## 1. Overview

**Problem.** An owner with several products has many AI tools but no team. Nobody owns results, so the owner still manages every step.

**What is true when v1 is done.** Three real businesses each have a working AI team, real work passes through approvals, and at least one department runs on autopilot.

### Jobs to be done

| When I... | I want to... | So that... | Screen |
|---|---|---|---|
| start or buy a business | paste its website and get a team | I do not design agents by hand | Add a business |
| sit down in the morning | see only what needs me | I spend minutes, not hours | Home |
| see a gap | let a leader propose a hire | the team grows with the plan | Team |
| trust a department | let it act alone within limits | work happens without me | Autopilot |
| run several products | switch between them | data and memory never mix | Business menu |

## 2. Where things stand

| Repo | What it is | v1 decision |
|---|---|---|
| `6thagentv2` | Paperclip fork with Hermes adapters. Its Vercel deployment serves only the Harness Capture API, not the agent engine | **Build here** |
| `6th-agent` | Next.js console with job-description-to-agent builder and the ivory, ink and bronze look | Reuse the design and the builder prompts |
| `6th-agent-platform` | Python app now live at 6thagent.com, a plain sign-in page | Replace at launch |
| `6thagent` | Early concept | Leave as is |

This changes decision F10 in the November charter ("patterns only, no fork"). The fork already exists, is MIT licensed, and saves rebuilding the hardest parts. Keep the MIT licence file and credit.

### Already in the engine, and what v1 adds

| Need | Already there | v1 adds |
|---|---|---|
| Separate businesses | Companies with scoped data | One Hermes profile per business |
| Org chart | Agents, reporting lines, org page | Six departments; COO and legal roles |
| Hiring | `hire_agent` approvals | Leaders propose hires from a role library |
| Tools | Connections with allow, block and require-approval rules | A starter set per department |
| Budgets | Company and agent limits | One monthly cap set during setup |
| Website reading | Nothing | Reads public pages, drafts a business profile |
| Autopilot | Policies exist, no levels | Guided, Ask first, Autopilot |
| Simple screens | About 80 page files | Six main screens; the rest move under Advanced |

## 3. Screens

Try them in the prototype. Navigation is always inside one business.

| Screen | Question it answers | Built from |
|---|---|---|
| Home | What needs me, what is happening? | Dashboard, WhatNeedsMe |
| Team | Who works here and who should we hire? | OrgChart, NewAgent |
| Plan | What are we doing and why? | Goals, Issues |
| Approvals | Should this go out? | Approvals, apps/ReviewQueueCard |
| Tools | What can the team use? | apps/Browse, Connections |
| Autopilot | How much freedom does each department have? | New, on top of tool policies |

**Add a business**, five steps: website, review what we learned plus goal and cap, meet the team, connect tools, approve the plan.

**Look:** the November direction: warm ivory, ink, bronze, serif headings. The older orange athletic brand is retired for this product unless the owner says otherwise.

## 4. The team

| Leader | Starts with | Can propose |
|---|---|---|
| CEO | leads everyone | any department |
| CMO | Social media manager, copywriter, paid ads specialist | SEO, video, email |
| Head of Sales | Prospect researcher, outreach writer | Proposal writer |
| COO | Project coordinator, customer support | Automation builder |
| CTO | Web engineer, QA tester | Data analyst |
| CFO | Bookkeeper | Forecast analyst |
| Head of Legal | Contract reviewer | Compliance checker |

Only the CEO and leaders wake on a schedule. Specialists wake when given work, which keeps cost down. Legal and finance agents prepare and flag. A licensed professional or the owner makes the final call.

## 5. Autopilot rules

| Level | Internal work | Customer-facing work |
|---|---|---|
| Guided | Asks | Asks |
| Ask first | Runs | Asks |
| Autopilot | Runs | Runs within limits, weekly report |

- Autopilot unlocks after 20 approvals in a row with no edits, per department. An edit or decline resets the count. The owner still switches it on.
- **Always asks, at every level by default:** spending over the cap, signing or filing legal documents, moving money, deleting data.
- Two failed actions in a row, or a complaint, drops the department back to Ask first.
- Every business has a Pause all agents button.
- Learning means approvals, edits and reasons are saved to that business's memory and given to agents before the next task.

The rules are enforced by the engine's tool gate, not by instructions to the model. An agent that ignores its prompt still cannot send.

## 6. Goals and tracking

**North star:** customer-facing actions completed per week that needed no edit.

| KPI | Today | v1 target | Source | Checked |
|---|---|---|---|---|
| Website to approved team | not possible | under 15 minutes | setup events | per setup |
| Real businesses running | 0 | 3 | companies | weekly |
| Approved without edits | no data | 70% | approvals | weekly |
| Departments on autopilot | 0 | 1 | autopilot levels | weekly |
| Actions that skipped a required approval | no data | 0 | activity log | daily |
| AI spend per business | no data | under its cap | cost events | daily |
| Outside customers | 0 | 1 after v1 | owner | monthly |

Targets are proposals. Tracking lives in the app: Home shows daily numbers and the CFO agent writes the weekly summary. KPI types: time saved first, revenue once a customer pays.

**Profit and loss owner:** the product owner holds both the credit and the cost.

## 7. Features in order

| Feature | NPAO | Phase |
|---|---|---|
| Engine and one Hermes agent finish a real task | Necessity | D2 |
| Company template with six departments | Necessity | D2 |
| Add a business, five steps | Necessity | D2 |
| Six simple screens | Necessity | D2 |
| Tool gate starter rules | Necessity | D2 |
| Autopilot levels | Anxiety (highest risk) | D2 |
| Leaders propose hires | Priority | D2 |
| Public website | Priority | D3 |
| Billing, outside sign-ups, template marketplace | Opportunity | After v1 |

## 8. Users

v1 has one user, the owner, who does not code. Outside customers come later and need stronger separation first (see risks).

## 9. Tech stack

| Part | Choice |
|---|---|
| App screens | React and Vite in `ui/`, on Vercel |
| Engine | Paperclip server, Node 24, on an always-on host with a disk |
| Agents | Hermes Agent through the existing `hermes_gateway` adapter |
| Data | A new Supabase project, Postgres only |
| Sign-in | The engine's built-in sign-in, sign-ups closed |
| Website reading | Firecrawl, with plain fetch as the fallback |

**Keys needed, stored only in host settings:** Supabase database URL, model provider key, Hermes API key, engine auth secret, secrets encryption key, Firecrawl key. Never in the repo, which is public.

**Supabase setting that matters:** turn off its public Data API for this project. The engine reaches Postgres directly, and its tables were not designed for browser access.

## 10. Deployment

1. Engine and Hermes on the server, connected to Supabase, on its own subdomain.
2. Screens on a Vercel preview, pointed at the engine.
3. Owner tests with one real business.
4. 6thagent.com moves to the new project, with owner approval.

**Rollback:** point the domain back to the previous Vercel project, redeploy the last engine image, restore the Supabase backup if data changed. **Access:** owner only.

## 11. Testing

| Test | Passes when |
|---|---|
| Unit and type checks | Changed packages are green |
| Business separation | Business A's agent cannot read business B's data or memory |
| Approval gate | An agent told to send without approval is blocked and logged |
| Full journey | Website to approved team to one approved real output |
| Budget | Work stops at the cap |
| Restart | Server restarts mid-task and the work recovers |
| Phone | All six screens work at 380px wide |

## 12. Risks

| Risk | Response |
|---|---|
| Hermes can run terminal commands | Isolated container, no owner credentials inside, minimum toolset |
| Websites can contain text that tries to steer agents | Treat pages as information only; reading a site grants no permissions |
| Runaway AI cost | Low starting cap, leaders-only schedules, hard stop |
| Fork drifts from Paperclip | Add new files where possible; keep edits to shared files small |
| Live updates fail through Vercel | Test early; connect the browser straight to the engine subdomain if needed |
| Outside customers share a server | No outside users until each has a separate Hermes container and a security review |

## 13. Out of scope for v1

Payments, public sign-up, mobile apps, agents signing contracts or moving money, and combining the older repos.

## 14. Documents, people, next step

A one-page owner guide and a server runbook are written during D3. Owner, manager and approver: the product owner. Builder: Claude Code.

**First necessity:** prove one Hermes agent can finish one task in the engine. Nothing else matters until that works.
