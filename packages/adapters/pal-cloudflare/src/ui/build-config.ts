import { buildAdapterEnvConfig, type CreateConfigValues } from "@paperclipai/adapter-utils";

export function buildPalCloudflareConfig(values: CreateConfigValues): Record<string, unknown> {
  const config: Record<string, unknown> = { ...(values.adapterSchemaValues ?? {}) };
  if (values.promptTemplate) config.promptTemplate = values.promptTemplate;
  const env = buildAdapterEnvConfig(values.envBindings, values.envVars);
  if (Object.keys(env).length > 0) config.env = env;
  return config;
}
