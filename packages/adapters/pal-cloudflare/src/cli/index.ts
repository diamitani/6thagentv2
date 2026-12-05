import pc from "picocolors";
import { parsePalStdoutLine } from "../ui/parse-stdout.js";

export function printPalCloudflareEvent(raw: string, _debug: boolean): void {
  for (const entry of parsePalStdoutLine(raw, new Date().toISOString())) {
    if (entry.kind === "assistant") console.log(pc.green(`assistant: ${entry.text}`));
    else if (entry.kind === "tool_call") console.log(pc.yellow(`tool_call: ${entry.name}`));
    else if (entry.kind === "tool_result") console.log(pc.gray(`tool_result: ${entry.toolName ?? ""}`));
    else if (entry.kind === "stderr") console.log(pc.red(entry.text));
    else if ("text" in entry) console.log(pc.gray(entry.text));
  }
}
