import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { companies } from "./companies.js";

export const harnessCaptureCategories = pgTable(
  "harness_capture_categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    companySlugUq: uniqueIndex("harness_capture_categories_company_slug_uq").on(
      table.companyId,
      table.slug,
    ),
  }),
);

export const harnessCaptureSources = pgTable(
  "harness_capture_sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    externalKey: text("external_key").notNull(),
    adapterType: text("adapter_type"),
    provider: text("provider"),
    label: text("label").notNull(),
    status: text("status").notNull().default("idle"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    lastError: text("last_error"),
    configJson: jsonb("config_json").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    companyKeyUq: uniqueIndex("harness_capture_sources_company_key_uq").on(
      table.companyId,
      table.externalKey,
    ),
    companyStatusIdx: index("harness_capture_sources_company_status_idx").on(
      table.companyId,
      table.status,
    ),
  }),
);

export const harnessCaptureConversations = pgTable(
  "harness_capture_conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    sourceId: uuid("source_id").references(() => harnessCaptureSources.id, { onDelete: "set null" }),
    externalId: text("external_id").notNull(),
    harness: text("harness").notNull(),
    title: text("title").notNull(),
    model: text("model"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    activityAt: timestamp("activity_at", { withTimezone: true }).notNull().defaultNow(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    costCents: integer("cost_cents").notNull().default(0),
    costEstimated: boolean("cost_estimated").notNull().default(false),
    categoryId: uuid("category_id").references(() => harnessCaptureCategories.id, { onDelete: "set null" }),
    categoryConfidence: integer("category_confidence").notNull().default(0),
    categoryReason: text("category_reason"),
    categorySource: text("category_source").notNull().default("heuristic"),
    categoryOverride: boolean("category_override").notNull().default(false),
    tags: jsonb("tags").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    searchText: text("search_text").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    companyExternalUq: uniqueIndex("harness_capture_conversations_company_external_uq").on(
      table.companyId,
      table.harness,
      table.externalId,
    ),
    companyActivityIdx: index("harness_capture_conversations_company_activity_idx").on(
      table.companyId,
      table.activityAt,
    ),
    companyCategoryIdx: index("harness_capture_conversations_company_category_idx").on(
      table.companyId,
      table.categoryId,
    ),
  }),
);

export const harnessCaptureMessages = pgTable(
  "harness_capture_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => harnessCaptureConversations.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    content: text("content").notNull(),
    ordinal: integer("ordinal").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    conversationOrdinalIdx: index("harness_capture_messages_conversation_ordinal_idx").on(
      table.conversationId,
      table.ordinal,
    ),
  }),
);

export const harnessCaptureUsageSnapshots = pgTable(
  "harness_capture_usage_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    harness: text("harness").notNull(),
    provider: text("provider").notNull(),
    label: text("label").notNull(),
    remaining: integer("remaining"),
    limitValue: integer("limit_value"),
    used: integer("used"),
    unit: text("unit"),
    remainingPercent: integer("remaining_percent"),
    resetsAt: timestamp("resets_at", { withTimezone: true }),
    costCents: integer("cost_cents").notNull().default(0),
    status: text("status").notNull().default("ok"),
    source: text("source").notNull(),
    detail: text("detail"),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    companySlotUq: uniqueIndex("harness_capture_usage_company_slot_uq").on(
      table.companyId,
      table.harness,
      table.provider,
      table.label,
    ),
  }),
);

export const harnessCaptureThreads = pgTable(
  "harness_capture_threads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    scopeJson: jsonb("scope_json").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    runtime: text("runtime").notNull().default("local"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    companyUpdatedIdx: index("harness_capture_threads_company_updated_idx").on(
      table.companyId,
      table.updatedAt,
    ),
  }),
);

export const harnessCaptureThreadMessages = pgTable(
  "harness_capture_thread_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => harnessCaptureThreads.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    content: text("content").notNull(),
    runtime: text("runtime"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    threadCreatedIdx: index("harness_capture_thread_messages_thread_created_idx").on(
      table.threadId,
      table.createdAt,
    ),
  }),
);
