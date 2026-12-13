import { z } from "zod";

const iso = z.string().refine((value) => !Number.isNaN(Date.parse(value)), "Invalid date");

export const harnessCaptureMessageSchema = z.object({
  role: z.enum(["user", "assistant", "system", "tool"]),
  content: z.string().max(12_000),
  createdAt: iso.nullable().optional(),
});

export const normalizedHarnessConversationSchema = z.object({
  externalId: z.string().min(1).max(500),
  harness: z.string().min(1).max(120),
  title: z.string().min(1).max(500),
  model: z.string().max(200).nullable().optional(),
  startedAt: iso.nullable().optional(),
  activityAt: iso.nullable().optional(),
  inputTokens: z.number().int().nonnegative().optional().default(0),
  outputTokens: z.number().int().nonnegative().optional().default(0),
  costCents: z.number().int().nonnegative().optional().default(0),
  costEstimated: z.boolean().optional().default(false),
  messages: z.array(harnessCaptureMessageSchema).max(400).optional().default([]),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export const harnessCaptureIngestSchema = z.object({
  conversations: z.array(normalizedHarnessConversationSchema).min(1).max(200),
});

export const harnessCaptureImportSchema = z.object({
  filename: z.string().min(1).max(300),
  content: z.string().min(1).max(1_500_000),
});

export const harnessCaptureSyncSchema = z.object({
  sources: z.array(z.enum(["local", "provider", "rostr", "composio"])).max(4).optional(),
});

export const harnessCaptureRecategorizeSchema = z.object({
  conversationIds: z.array(z.string().uuid()).max(500).optional(),
  force: z.boolean().optional(),
});

export const harnessCaptureCategoryCreateSchema = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(400).optional(),
});

export const harnessCaptureCategoryPatchSchema = z.object({
  categoryId: z.string().uuid().optional(),
  categorySlug: z.string().min(1).max(80).optional(),
}).refine((value) => Boolean(value.categoryId || value.categorySlug), { message: "categoryId or categorySlug is required" });

export const harnessCaptureThreadCreateSchema = z.object({
  title: z.string().max(200).optional(),
  scope: z.object({
    categoryIds: z.array(z.string().uuid()).max(50).optional(),
    harnesses: z.array(z.string().min(1).max(120)).max(50).optional(),
    conversationIds: z.array(z.string().uuid()).max(50).optional(),
  }).optional(),
});

export const harnessCaptureThreadMessageSchema = z.object({
  content: z.string().min(1).max(8000),
});

export type HarnessCaptureIngest = z.infer<typeof harnessCaptureIngestSchema>;
export type HarnessCaptureImport = z.infer<typeof harnessCaptureImportSchema>;
export type HarnessCaptureSync = z.infer<typeof harnessCaptureSyncSchema>;
export type HarnessCaptureRecategorize = z.infer<typeof harnessCaptureRecategorizeSchema>;
export type HarnessCaptureCategoryCreate = z.infer<typeof harnessCaptureCategoryCreateSchema>;
export type HarnessCaptureCategoryPatch = z.infer<typeof harnessCaptureCategoryPatchSchema>;
export type HarnessCaptureThreadCreate = z.infer<typeof harnessCaptureThreadCreateSchema>;
export type HarnessCaptureThreadMessage = z.infer<typeof harnessCaptureThreadMessageSchema>;
