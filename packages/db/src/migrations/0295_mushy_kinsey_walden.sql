CREATE TABLE "harness_capture_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "harness_capture_conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"source_id" uuid,
	"external_id" text NOT NULL,
	"harness" text NOT NULL,
	"title" text NOT NULL,
	"model" text,
	"started_at" timestamp with time zone,
	"activity_at" timestamp with time zone DEFAULT now() NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cost_cents" integer DEFAULT 0 NOT NULL,
	"cost_estimated" boolean DEFAULT false NOT NULL,
	"category_id" uuid,
	"category_confidence" integer DEFAULT 0 NOT NULL,
	"category_reason" text,
	"category_source" text DEFAULT 'heuristic' NOT NULL,
	"category_override" boolean DEFAULT false NOT NULL,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"search_text" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "harness_capture_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"role" text NOT NULL,
	"content" text NOT NULL,
	"ordinal" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "harness_capture_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"external_key" text NOT NULL,
	"adapter_type" text,
	"provider" text,
	"label" text NOT NULL,
	"status" text DEFAULT 'idle' NOT NULL,
	"last_synced_at" timestamp with time zone,
	"last_error" text,
	"config_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "harness_capture_thread_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"thread_id" uuid NOT NULL,
	"role" text NOT NULL,
	"content" text NOT NULL,
	"runtime" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "harness_capture_threads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"title" text NOT NULL,
	"scope_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"runtime" text DEFAULT 'local' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "harness_capture_usage_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"harness" text NOT NULL,
	"provider" text NOT NULL,
	"label" text NOT NULL,
	"remaining" integer,
	"limit_value" integer,
	"used" integer,
	"unit" text,
	"remaining_percent" integer,
	"resets_at" timestamp with time zone,
	"cost_cents" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'ok' NOT NULL,
	"source" text NOT NULL,
	"detail" text,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "harness_capture_categories" ADD CONSTRAINT "harness_capture_categories_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_capture_conversations" ADD CONSTRAINT "harness_capture_conversations_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_capture_conversations" ADD CONSTRAINT "harness_capture_conversations_source_id_harness_capture_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."harness_capture_sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_capture_conversations" ADD CONSTRAINT "harness_capture_conversations_category_id_harness_capture_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."harness_capture_categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_capture_messages" ADD CONSTRAINT "harness_capture_messages_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_capture_messages" ADD CONSTRAINT "harness_capture_messages_conversation_id_harness_capture_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."harness_capture_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_capture_sources" ADD CONSTRAINT "harness_capture_sources_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_capture_thread_messages" ADD CONSTRAINT "harness_capture_thread_messages_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_capture_thread_messages" ADD CONSTRAINT "harness_capture_thread_messages_thread_id_harness_capture_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."harness_capture_threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_capture_threads" ADD CONSTRAINT "harness_capture_threads_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "harness_capture_usage_snapshots" ADD CONSTRAINT "harness_capture_usage_snapshots_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "harness_capture_categories_company_slug_uq" ON "harness_capture_categories" USING btree ("company_id","slug");--> statement-breakpoint
CREATE UNIQUE INDEX "harness_capture_conversations_company_external_uq" ON "harness_capture_conversations" USING btree ("company_id","harness","external_id");--> statement-breakpoint
CREATE INDEX "harness_capture_conversations_company_activity_idx" ON "harness_capture_conversations" USING btree ("company_id","activity_at");--> statement-breakpoint
CREATE INDEX "harness_capture_conversations_company_category_idx" ON "harness_capture_conversations" USING btree ("company_id","category_id");--> statement-breakpoint
CREATE INDEX "harness_capture_messages_conversation_ordinal_idx" ON "harness_capture_messages" USING btree ("conversation_id","ordinal");--> statement-breakpoint
CREATE UNIQUE INDEX "harness_capture_sources_company_key_uq" ON "harness_capture_sources" USING btree ("company_id","external_key");--> statement-breakpoint
CREATE INDEX "harness_capture_sources_company_status_idx" ON "harness_capture_sources" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "harness_capture_thread_messages_thread_created_idx" ON "harness_capture_thread_messages" USING btree ("thread_id","created_at");--> statement-breakpoint
CREATE INDEX "harness_capture_threads_company_updated_idx" ON "harness_capture_threads" USING btree ("company_id","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "harness_capture_usage_company_slot_uq" ON "harness_capture_usage_snapshots" USING btree ("company_id","harness","provider","label");