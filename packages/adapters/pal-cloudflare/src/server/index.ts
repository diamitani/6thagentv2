import type { AdapterConfigSchema, ServerAdapterModule } from "@paperclipai/adapter-utils";
import { agentConfigurationDoc, models, type } from "../index.js";
import { execute } from "./execute.js";
import { testEnvironment } from "./test.js";
import { sessionCodec } from "./session.js";
import { listPalCloudflareSkills, syncPalCloudflareSkills, collectPalSkills, isPalDeliverableSkill } from "./skills.js";

export { execute, testEnvironment, sessionCodec };
export { listPalCloudflareSkills, syncPalCloudflareSkills, collectPalSkills, isPalDeliverableSkill };
export { readPalManifest, syncPalManifest } from "./client.js";

export function getConfigSchema(): AdapterConfigSchema {
  return {
    fields: [
      { key: "agentUrl", label: "PAL runtime URL", type: "text", required: true, hint: "Cloudflare Worker URL from infra/pal-backend (terraform output agent_url)." },
      { key: "workspaceId", label: "Workspace id", type: "text", hint: "Durable Object / Supabase org id. Defaults to this company's id." },
      { key: "palManifestPath", label: "PAL manifest path", type: "text", hint: "Optional create-agent output dir; instructions and skills sync to the runtime when they change." },
      { key: "timeoutSec", label: "Timeout (seconds)", type: "number", default: 300 },
    ],
  };
}

/** External-adapter entry point (plugin loader convention). */
export function createServerAdapter(): ServerAdapterModule {
  return {
    type,
    execute,
    testEnvironment,
    sessionCodec,
    models,
    agentConfigurationDoc,
    supportsLocalAgentJwt: false,
    listSkills: listPalCloudflareSkills,
    syncSkills: syncPalCloudflareSkills,
    getConfigSchema,
  } as ServerAdapterModule;
}
