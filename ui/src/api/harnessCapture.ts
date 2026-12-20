import type {
  HarnessCaptureConversationView,
  HarnessCaptureDashboard,
  HarnessCaptureSyncResult,
  HarnessMasterChatScope,
  HarnessCaptureMessage,
} from "@paperclipai/shared";
import { api } from "./client";

export interface HarnessConversationDetail extends HarnessCaptureConversationView {
  messages: HarnessCaptureMessage[];
}

export interface HarnessThread {
  id: string;
  title: string;
  runtime: string;
  scopeJson: HarnessMasterChatScope;
  updatedAt: string;
}

export interface HarnessThreadDetail extends HarnessThread {
  messages: Array<{ id: string; role: string; content: string; runtime: string | null; createdAt: string }>;
}

function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value != null && value !== "") search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

export const harnessCaptureApi = {
  dashboard: (companyId: string) => api.get<HarnessCaptureDashboard>(`/companies/${companyId}/harness-capture`),
  conversations: (companyId: string, params: { q?: string; harness?: string; categoryId?: string; from?: string; to?: string; limit?: number }) =>
    api.get<HarnessCaptureConversationView[]>(`/companies/${companyId}/harness-capture/conversations${query(params)}`),
  conversation: (companyId: string, conversationId: string) =>
    api.get<HarnessConversationDetail>(`/companies/${companyId}/harness-capture/conversations/${conversationId}`),
  setCategory: (companyId: string, conversationId: string, categoryId: string) =>
    api.patch<HarnessCaptureConversationView>(`/companies/${companyId}/harness-capture/conversations/${conversationId}`, { categoryId }),
  importExport: (companyId: string, filename: string, content: string) =>
    api.post<{ imported: number; updated: number; parsed: number }>(`/companies/${companyId}/harness-capture/imports`, { filename, content }),
  sync: (companyId: string) =>
    api.post<HarnessCaptureSyncResult>(`/companies/${companyId}/harness-capture/sync`, {}),
  recategorize: (companyId: string, force = false) =>
    api.post<{ updated: number }>(`/companies/${companyId}/harness-capture/recategorize`, { force }),
  createCategory: (companyId: string, name: string) =>
    api.post<{ id: string; slug: string; name: string }>(`/companies/${companyId}/harness-capture/categories`, { name }),
  threads: (companyId: string) => api.get<HarnessThread[]>(`/companies/${companyId}/harness-capture/threads`),
  createThread: (companyId: string, scope?: HarnessMasterChatScope) =>
    api.post<HarnessThread>(`/companies/${companyId}/harness-capture/threads`, { scope }),
  thread: (companyId: string, threadId: string) =>
    api.get<HarnessThreadDetail>(`/companies/${companyId}/harness-capture/threads/${threadId}`),
  ask: (companyId: string, threadId: string, content: string) =>
    api.post<{ runtime: string; message: { id: string; content: string; runtime: string | null }; error: string | null }>(
      `/companies/${companyId}/harness-capture/threads/${threadId}/messages`,
      { content },
    ),
};
