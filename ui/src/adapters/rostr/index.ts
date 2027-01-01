import type { UIAdapterModule } from "../types";
import { parseHttpStdoutLine } from "../http/parse-stdout";
import { RostrConfigFields } from "./config-fields";

export const rostrUIAdapter: UIAdapterModule = {
  type: "rostr",
  label: "Rostr",
  parseStdoutLine: parseHttpStdoutLine,
  ConfigFields: RostrConfigFields,
  buildAdapterConfig: (v) => (v.url ? { url: v.url } : {}),
};
