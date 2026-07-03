CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event" text NOT NULL,
	"entity_type" text,
	"entity_id" text,
	"detail" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"opportunity_id" uuid,
	"incoming_reply_id" uuid,
	"content" text NOT NULL,
	"content_edited" text,
	"confidence" real,
	"should_skip" boolean DEFAULT false NOT NULL,
	"skip_reason" text,
	"disclosure_included" boolean DEFAULT false NOT NULL,
	"includes_link" boolean DEFAULT false NOT NULL,
	"model_used" text,
	"prompt_tokens" integer,
	"completion_tokens" integer,
	"version" integer DEFAULT 1 NOT NULL,
	"approved_at" timestamp with time zone,
	"approved_by_autopilot" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "drafts_opportunity_id_unique" UNIQUE("opportunity_id")
);
--> statement-breakpoint
CREATE TABLE "incoming_replies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"posted_content_id" uuid NOT NULL,
	"reddit_fullname" text NOT NULL,
	"author" text NOT NULL,
	"body" text NOT NULL,
	"reddit_created_at" timestamp with time zone NOT NULL,
	"needs_followup" boolean,
	"followup_reason" text,
	"followup_posted_id" uuid,
	"status" text DEFAULT 'new' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "incoming_replies_reddit_fullname_unique" UNIQUE("reddit_fullname")
);
--> statement-breakpoint
CREATE TABLE "keywords" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"phrase" text NOT NULL,
	"kind" text NOT NULL,
	"weight" real DEFAULT 1 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"source" text DEFAULT 'ai' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "opportunities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"subreddit_id" uuid NOT NULL,
	"reddit_fullname" text NOT NULL,
	"kind" text DEFAULT 'post' NOT NULL,
	"permalink" text NOT NULL,
	"title" text NOT NULL,
	"body" text,
	"author" text NOT NULL,
	"reddit_created_at" timestamp with time zone NOT NULL,
	"matched_keywords" text[] DEFAULT '{}' NOT NULL,
	"prefilter_score" real DEFAULT 0 NOT NULL,
	"relevance_score" real,
	"relevance_reason" text,
	"status" text DEFAULT 'discovered' NOT NULL,
	"skip_reason" text,
	"discovered_via" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "post_errors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"posted_content_id" uuid,
	"opportunity_id" uuid,
	"subreddit_id" uuid,
	"error_code" text NOT NULL,
	"raw_response" jsonb,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "posted_content" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"opportunity_id" uuid,
	"parent_posted_id" uuid,
	"draft_id" uuid,
	"product_id" uuid NOT NULL,
	"subreddit_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"reddit_fullname" text NOT NULL,
	"reddit_parent_fullname" text NOT NULL,
	"permalink" text,
	"content" text NOT NULL,
	"posted_at" timestamp with time zone NOT NULL,
	"score" integer DEFAULT 1 NOT NULL,
	"reply_count" integer DEFAULT 0 NOT NULL,
	"is_removed" boolean DEFAULT false NOT NULL,
	"removal_detected_at" timestamp with time zone,
	"is_deleted_by_us" boolean DEFAULT false NOT NULL,
	"last_tracked_at" timestamp with time zone,
	"tracking_tier" smallint DEFAULT 0 NOT NULL,
	"is_dry_run" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "posted_content_reddit_fullname_unique" UNIQUE("reddit_fullname")
);
--> statement-breakpoint
CREATE TABLE "product_subreddits" (
	"product_id" uuid NOT NULL,
	"subreddit_id" uuid NOT NULL,
	"relevance_score" real,
	"is_monitored" boolean DEFAULT true NOT NULL,
	"source" text DEFAULT 'ai_discovery' NOT NULL,
	"mod_removed_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_subreddits_product_id_subreddit_id_pk" PRIMARY KEY("product_id","subreddit_id")
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"url" text,
	"target_audience" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"autopilot_enabled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"is_encrypted" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subreddits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"title" text,
	"subscribers" integer,
	"active_users" integer,
	"is_nsfw" boolean DEFAULT false NOT NULL,
	"rules_json" jsonb,
	"rules_fetched_at" timestamp with time zone,
	"rule_summary" jsonb,
	"rule_summary_model" text,
	"status" text DEFAULT 'active' NOT NULL,
	"backed_off_until" timestamp with time zone,
	"removal_count" integer DEFAULT 0 NOT NULL,
	"last_polled_at" timestamp with time zone,
	"last_seen_fullname" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subreddits_name_unique" UNIQUE("name")
);
--> statement-breakpoint
ALTER TABLE "drafts" ADD CONSTRAINT "drafts_opportunity_id_opportunities_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "public"."opportunities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incoming_replies" ADD CONSTRAINT "incoming_replies_posted_content_id_posted_content_id_fk" FOREIGN KEY ("posted_content_id") REFERENCES "public"."posted_content"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "keywords" ADD CONSTRAINT "keywords_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_subreddit_id_subreddits_id_fk" FOREIGN KEY ("subreddit_id") REFERENCES "public"."subreddits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "posted_content" ADD CONSTRAINT "posted_content_opportunity_id_opportunities_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "public"."opportunities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "posted_content" ADD CONSTRAINT "posted_content_draft_id_drafts_id_fk" FOREIGN KEY ("draft_id") REFERENCES "public"."drafts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "posted_content" ADD CONSTRAINT "posted_content_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "posted_content" ADD CONSTRAINT "posted_content_subreddit_id_subreddits_id_fk" FOREIGN KEY ("subreddit_id") REFERENCES "public"."subreddits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_subreddits" ADD CONSTRAINT "product_subreddits_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_subreddits" ADD CONSTRAINT "product_subreddits_subreddit_id_subreddits_id_fk" FOREIGN KEY ("subreddit_id") REFERENCES "public"."subreddits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_log_created_idx" ON "audit_log" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "audit_log_event_idx" ON "audit_log" USING btree ("event");--> statement-breakpoint
CREATE UNIQUE INDEX "keywords_product_phrase_kind_uq" ON "keywords" USING btree ("product_id","phrase","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "opportunities_product_fullname_uq" ON "opportunities" USING btree ("product_id","reddit_fullname");--> statement-breakpoint
CREATE INDEX "opportunities_status_idx" ON "opportunities" USING btree ("status");--> statement-breakpoint
CREATE INDEX "opportunities_product_status_idx" ON "opportunities" USING btree ("product_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "posted_parent_fullname_uq" ON "posted_content" USING btree ("reddit_parent_fullname");--> statement-breakpoint
CREATE INDEX "posted_tracking_idx" ON "posted_content" USING btree ("tracking_tier","last_tracked_at");