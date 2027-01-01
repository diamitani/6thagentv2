#!/usr/bin/env node
// Create the businesses and their four-level org on a running server. Safe to re-run.
//   PAPERCLIP_API_URL=http://127.0.0.1:3100 node scripts/hq-setup.mjs
// Set PAPERCLIP_API_TOKEN when the server requires sign-in.
const base = (process.env.PAPERCLIP_API_URL ?? "http://127.0.0.1:3100").replace(/\/+$/, "");
const token = process.env.PAPERCLIP_API_TOKEN;

const businesses = ["Artispreneur", "SalesGency", "LetsVibeAI"];
const departments = [
  ["Product", "pm", ["Deployment", "Hosting", "Database", "Agents", "MCP", "Frontend", "Testing"]],
  ["Marketing", "cmo", ["Social", "Branding", "Content", "Ads", "Newsletter", "Podcast", "Resources"]],
  ["Sales", "general", ["Prospecting", "Assets", "Research", "Outreach", "Agents", "Workflows", "Skills"]],
  ["Ops", "general", ["Agents"]],
  ["Finance", "cfo", ["Money clock", "Revenue", "Invoices and collections", "Spend and subscriptions", "Bills and obligations", "Runway and records"]],
];

async function api(path, body) {
  const res = await fetch(`${base}/api${path}`, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${path} ${res.status} ${await res.text()}`);
  return res.json();
}

for (const business of businesses) {
  const company = (await api("/companies")).find((c) => c.name === business) ?? (await api("/companies", { name: business }));
  const existing = await api(`/companies/${company.id}/agents`);
  async function employee(name, role, title, reportsTo, capabilities) {
    const found = existing.find((a) => a.name === name && (a.reportsTo ?? null) === reportsTo);
    if (found) return found;
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const result = await api(`/companies/${company.id}/agent-hires`, {
      name,
      role,
      title,
      reportsTo,
      capabilities,
      adapterType: "rostr",
      adapterConfig: { project: `hq-${business.toLowerCase()}`, rostrAgent: slug },
      runtimeConfig: { heartbeat: { enabled: false } },
    });
    const agent = result.agent ?? result;
    existing.push(agent);
    return agent;
  }
  const chief = await employee("Chief of Staff", "ceo", "Chief of Staff", null, "Takes your goals, splits them across directors and reports back.");
  for (const [department, role, managers] of departments) {
    const director = await employee(`${department} Director`, role, "Director", chief.id, `Runs ${department} and reviews its managers' drafts.`);
    for (const manager of managers) {
      // Names are unique per business, so repeated functions carry their department.
      const name = manager === "Agents" ? `${department} Agents` : manager;
      await employee(name, "general", `${name} Manager`, director.id, `Handles ${manager.toLowerCase()} for ${department}.`);
    }
  }
  console.log(`${business}: ${existing.length} employees`);
}
