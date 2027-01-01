import { configFieldsForSection } from "../config-sections";
import type { AdapterConfigFieldsProps } from "../types";
import { Field, DraftInput } from "../../components/agent-config-primitives";

const inputClass =
  "w-full rounded-md border border-border px-2.5 py-1.5 bg-transparent outline-none text-sm font-mono placeholder:text-muted-foreground/40";

export function RostrConfigFields({ section, isCreate, values, set, config, eff, mark }: AdapterConfigFieldsProps) {
  const edit = (key: "project" | "rostrAgent", label: string) => (
    <Field label={label}>
      <DraftInput
        value={eff("adapterConfig", key, String(config[key] ?? ""))}
        onCommit={(v) => mark("adapterConfig", key, v || undefined)}
        immediate
        className={inputClass}
      />
    </Field>
  );
  return configFieldsForSection(section, (
    <>
      <Field label="Rostr URL">
        <DraftInput
          value={isCreate ? values!.url : eff("adapterConfig", "url", String(config.url ?? ""))}
          onCommit={(v) => (isCreate ? set!({ url: v }) : mark("adapterConfig", "url", v || undefined))}
          immediate
          className={inputClass}
          placeholder="https://..."
        />
      </Field>
      {isCreate ? null : edit("project", "Rostr project")}
      {isCreate ? null : edit("rostrAgent", "Rostr agent id")}
    </>
  ));
}
