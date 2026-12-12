import type { AdapterSessionCodec } from "@paperclipai/adapter-utils";

export const sessionCodec: AdapterSessionCodec = {
  deserialize(raw) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
    const r = raw as Record<string, unknown>;
    if (typeof r.workspaceId !== "string") return null;
    return { workspaceId: r.workspaceId, manifestHash: typeof r.manifestHash === "string" ? r.manifestHash : null, skillsHash: typeof r.skillsHash === "string" ? r.skillsHash : null, lastRunId: typeof r.lastRunId === "string" ? r.lastRunId : null };
  },
  serialize(params) {
    if (!params || typeof params.workspaceId !== "string") return null;
    return { workspaceId: params.workspaceId, manifestHash: params.manifestHash ?? null, skillsHash: params.skillsHash ?? null, lastRunId: params.lastRunId ?? null };
  },
  getDisplayId(params) {
    return params && typeof params.workspaceId === "string" ? params.workspaceId : null;
  },
};
