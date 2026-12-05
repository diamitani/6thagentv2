import type { UIAdapterModule } from "../types";
import { SchemaConfigFields } from "../schema-config-fields";
import { buildPalCloudflareConfig, parsePalStdoutLine } from "@paperclipai/adapter-pal-cloudflare/ui";

export const palCloudflareUIAdapter: UIAdapterModule = {
  type: "pal_cloudflare",
  label: "PAL Agent (Cloudflare)",
  parseStdoutLine: parsePalStdoutLine,
  ConfigFields: SchemaConfigFields,
  buildAdapterConfig: buildPalCloudflareConfig,
};
