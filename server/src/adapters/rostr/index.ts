import type { AdapterEnvironmentCheck } from "../types.js";
import type { ServerAdapterModule } from "../types.js";
import { asString, parseObject } from "../utils.js";
import { execute } from "./execute.js";

export const rostrAdapter: ServerAdapterModule = {
  type: "rostr",
  runtimeToolDelivery: "invocation_context",
  supportsLocalAgentJwt: true,
  execute,
  async testEnvironment(ctx) {
    const config = parseObject(ctx.config);
    const checks: AdapterEnvironmentCheck[] = [];
    if (!asString(config.url, process.env.ROSTR_API_URL ?? "")) {
      checks.push({ code: "rostr_url_missing", level: "error", message: "No Rostr URL configured." });
    }
    if (!asString(config.project, "") || !asString(config.rostrAgent, "")) {
      checks.push({ code: "rostr_agent_missing", level: "error", message: "Set project and rostrAgent." });
    }
    return {
      adapterType: ctx.adapterType,
      status: checks.length ? "fail" : "pass",
      checks,
      testedAt: new Date().toISOString(),
    };
  },
  models: [],
  agentConfigurationDoc: `# rostr agent configuration

Adapter: rostr (runs the agent on a ROSTR platform API, POST /api/v1/run)

- url (string): ROSTR base URL. Defaults to ROSTR_API_URL on the server.
- project (string, required): ROSTR project id (projects/<id>/project.json)
- rostrAgent (string, required): agent id inside that project
- timeoutSec (number): default 1800

Auth: ROSTR_API_KEY on the server, sent only to the ROSTR_API_URL host.
`,
};
