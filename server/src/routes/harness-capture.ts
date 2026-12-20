import { Router } from "express";
import type { Db } from "@paperclipai/db";
import {
  harnessCaptureCategoryCreateSchema,
  harnessCaptureCategoryPatchSchema,
  harnessCaptureImportSchema,
  harnessCaptureIngestSchema,
  harnessCaptureRecategorizeSchema,
  harnessCaptureSyncSchema,
  harnessCaptureThreadCreateSchema,
  harnessCaptureThreadMessageSchema,
  type NormalizedHarnessConversation,
} from "@paperclipai/shared";
import { validate } from "../middleware/validate.js";
import { logActivity } from "../services/activity-log.js";
import { harnessCaptureService } from "../services/harness-capture.js";
import { badRequest } from "../errors.js";
import { assertCompanyAccess, getActorInfo } from "./authz.js";

function dateParam(value: unknown, name: string): Date | undefined {
  if (typeof value !== "string" || value === "") return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw badRequest(`invalid '${name}' date`);
  return date;
}

function limitParam(value: unknown): number {
  if (value == null || value === "") return 50;
  const limit = Number.parseInt(String(value), 10);
  if (!Number.isFinite(limit) || limit <= 0 || limit > 200) throw badRequest("invalid 'limit' value");
  return limit;
}

export function harnessCaptureRoutes(db: Db): Router {
  const router = Router();
  const capture = harnessCaptureService(db);

  router.get("/companies/:companyId/harness-capture", async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    res.json(await capture.dashboard(companyId));
  });

  router.get("/companies/:companyId/harness-capture/conversations", async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    res.json(await capture.listConversations(companyId, {
      q: typeof req.query.q === "string" ? req.query.q : undefined,
      harness: typeof req.query.harness === "string" ? req.query.harness : undefined,
      categoryId: typeof req.query.categoryId === "string" ? req.query.categoryId : undefined,
      from: dateParam(req.query.from, "from"),
      to: dateParam(req.query.to, "to"),
      limit: limitParam(req.query.limit),
    }));
  });

  router.get("/companies/:companyId/harness-capture/conversations/:conversationId", async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    res.json(await capture.getConversation(companyId, req.params.conversationId as string));
  });

  router.patch("/companies/:companyId/harness-capture/conversations/:conversationId", validate(harnessCaptureCategoryPatchSchema), async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    const conversation = await capture.setCategory(companyId, req.params.conversationId as string, req.body);
    const actor = getActorInfo(req);
    await logActivity(db, {
      companyId,
      actorType: actor.actorType,
      actorId: actor.actorId,
      agentId: actor.agentId,
      action: "harness_capture.categorized",
      entityType: "harness_capture_conversation",
      entityId: conversation.id,
      details: { categoryId: conversation.categoryId, source: "manual" },
    });
    res.json(conversation);
  });

  router.post("/companies/:companyId/harness-capture/imports", validate(harnessCaptureImportSchema), async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    const result = await capture.importExport(companyId, req.body.filename, req.body.content);
    const actor = getActorInfo(req);
    await logActivity(db, {
      companyId,
      actorType: actor.actorType,
      actorId: actor.actorId,
      agentId: actor.agentId,
      action: "harness_capture.imported",
      entityType: "harness_capture",
      entityId: companyId,
      details: { filename: req.body.filename, parsed: result.parsed },
    });
    res.status(201).json(result);
  });

  router.post("/companies/:companyId/harness-capture/ingest", validate(harnessCaptureIngestSchema), async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    const conversations: NormalizedHarnessConversation[] = req.body.conversations.map((item: {
      externalId: string;
      harness: string;
      title: string;
      model?: string | null;
      startedAt?: string | null;
      activityAt?: string | null;
      inputTokens: number;
      outputTokens: number;
      costCents: number;
      costEstimated: boolean;
      messages: Array<{ role: "user" | "assistant" | "system" | "tool"; content: string; createdAt?: string | null }>;
      metadata?: Record<string, unknown>;
    }) => ({
      externalId: item.externalId,
      harness: item.harness,
      title: item.title,
      model: item.model ?? null,
      startedAt: item.startedAt ?? null,
      activityAt: item.activityAt ?? null,
      inputTokens: item.inputTokens,
      outputTokens: item.outputTokens,
      costCents: item.costCents,
      costEstimated: item.costEstimated,
      messages: item.messages.map((message) => ({ role: message.role, content: message.content, createdAt: message.createdAt ?? null })),
      metadata: item.metadata ?? {},
    }));
    const result = await capture.ingest(companyId, conversations, "api-ingest", "API ingest");
    res.status(201).json(result);
  });

  router.post("/companies/:companyId/harness-capture/sync", validate(harnessCaptureSyncSchema), async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    const actor = getActorInfo(req);
    const result = await capture.sync(companyId, actor.actorType === "user" ? actor.actorId : null, req.body.sources);
    await logActivity(db, {
      companyId,
      actorType: actor.actorType,
      actorId: actor.actorId,
      agentId: actor.agentId,
      action: "harness_capture.synced",
      entityType: "harness_capture",
      entityId: companyId,
      details: { imported: result.imported, updated: result.updated, errors: result.errors.length },
    });
    res.json(result);
  });

  router.post("/companies/:companyId/harness-capture/recategorize", validate(harnessCaptureRecategorizeSchema), async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    const result = await capture.recategorize(companyId, req.body);
    const actor = getActorInfo(req);
    await logActivity(db, {
      companyId,
      actorType: actor.actorType,
      actorId: actor.actorId,
      agentId: actor.agentId,
      action: "harness_capture.recategorized",
      entityType: "harness_capture",
      entityId: companyId,
      details: result,
    });
    res.json(result);
  });

  router.post("/companies/:companyId/harness-capture/categories", validate(harnessCaptureCategoryCreateSchema), async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    const category = await capture.createCategory(companyId, req.body);
    res.status(201).json(category);
  });

  router.get("/companies/:companyId/harness-capture/threads", async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    res.json(await capture.listThreads(companyId));
  });

  router.post("/companies/:companyId/harness-capture/threads", validate(harnessCaptureThreadCreateSchema), async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    res.status(201).json(await capture.createThread(companyId, req.body));
  });

  router.get("/companies/:companyId/harness-capture/threads/:threadId", async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    res.json(await capture.getThread(companyId, req.params.threadId as string));
  });

  router.post("/companies/:companyId/harness-capture/threads/:threadId/messages", validate(harnessCaptureThreadMessageSchema), async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    res.json(await capture.postThreadMessage(companyId, req.params.threadId as string, req.body.content));
  });

  return router;
}
