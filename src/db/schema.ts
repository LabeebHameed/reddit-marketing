import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

/** Single-row-per-key settings store. Secret values are AES-256-GCM encrypted. */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  isEncrypted: boolean("is_encrypted").notNull().default(false),
  ...timestamps,
});

export const products = pgTable("products", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  url: text("url"),
  targetAudience: text("target_audience"),
  isActive: boolean("is_active").notNull().default(true),
  autopilotEnabled: boolean("autopilot_enabled").notNull().default(false),
  ...timestamps,
});

export const keywords = pgTable(
  "keywords",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    phrase: text("phrase").notNull(),
    /** match_phrase: local matching against post text; search_query: sent to Reddit search; negative: disqualifier */
    kind: text("kind", { enum: ["match_phrase", "search_query", "negative"] }).notNull(),
    weight: real("weight").notNull().default(1),
    isActive: boolean("is_active").notNull().default(true),
    source: text("source", { enum: ["ai", "manual"] }).notNull().default("ai"),
    ...timestamps,
  },
  (t) => [uniqueIndex("keywords_product_phrase_kind_uq").on(t.productId, t.phrase, t.kind)],
);

/** Global subreddit cache; linked to products via productSubreddits. */
export const subreddits = pgTable("subreddits", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** lowercase, no r/ prefix */
  name: text("name").notNull().unique(),
  title: text("title"),
  subscribers: integer("subscribers"),
  activeUsers: integer("active_users"),
  isNsfw: boolean("is_nsfw").notNull().default(false),
  /** raw response of /r/{sub}/about/rules.json */
  rulesJson: jsonb("rules_json"),
  rulesFetchedAt: timestamp("rules_fetched_at", { withTimezone: true }),
  /** AI summary: { selfPromoPolicy, disclosureRequired, linkPolicy, toneNotes, redFlags } */
  ruleSummary: jsonb("rule_summary"),
  ruleSummaryModel: text("rule_summary_model"),
  status: text("status", { enum: ["active", "backed_off", "banned", "blocked"] })
    .notNull()
    .default("active"),
  backedOffUntil: timestamp("backed_off_until", { withTimezone: true }),
  removalCount: integer("removal_count").notNull().default(0),
  lastPolledAt: timestamp("last_polled_at", { withTimezone: true }),
  /** cursor for /new polling */
  lastSeenFullname: text("last_seen_fullname"),
  ...timestamps,
});

export const productSubreddits = pgTable(
  "product_subreddits",
  {
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    subredditId: uuid("subreddit_id")
      .notNull()
      .references(() => subreddits.id, { onDelete: "cascade" }),
    relevanceScore: real("relevance_score"),
    isMonitored: boolean("is_monitored").notNull().default(true),
    source: text("source", { enum: ["ai_discovery", "manual"] }).notNull().default("ai_discovery"),
    modRemovedCount: integer("mod_removed_count").notNull().default(0),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.productId, t.subredditId] })],
);

export const opportunityStatuses = [
  "discovered",
  "classified",
  "drafted",
  "queued",
  "posted",
  "skipped",
  "failed",
  "expired",
] as const;
export type OpportunityStatus = (typeof opportunityStatuses)[number];

export const opportunities = pgTable(
  "opportunities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    subredditId: uuid("subreddit_id")
      .notNull()
      .references(() => subreddits.id, { onDelete: "cascade" }),
    /** t3_xxx (post) or t1_xxx (comment) */
    redditFullname: text("reddit_fullname").notNull(),
    kind: text("kind", { enum: ["post", "comment"] }).notNull().default("post"),
    permalink: text("permalink").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    author: text("author").notNull(),
    redditCreatedAt: timestamp("reddit_created_at", { withTimezone: true }).notNull(),
    matchedKeywords: text("matched_keywords").array().notNull().default([]),
    prefilterScore: real("prefilter_score").notNull().default(0),
    relevanceScore: real("relevance_score"),
    relevanceReason: text("relevance_reason"),
    status: text("status", { enum: opportunityStatuses }).notNull().default("discovered"),
    skipReason: text("skip_reason"),
    discoveredVia: text("discovered_via", { enum: ["poll_new", "search"] }).notNull(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("opportunities_product_fullname_uq").on(t.productId, t.redditFullname),
    index("opportunities_status_idx").on(t.status),
    index("opportunities_product_status_idx").on(t.productId, t.status),
  ],
);

export const drafts = pgTable("drafts", {
  id: uuid("id").primaryKey().defaultRandom(),
  opportunityId: uuid("opportunity_id")
    .unique()
    .references(() => opportunities.id, { onDelete: "cascade" }),
  /** for follow-up drafts: the incoming reply that prompted this draft */
  incomingReplyId: uuid("incoming_reply_id"),
  content: text("content").notNull(),
  contentEdited: text("content_edited"),
  confidence: real("confidence"),
  shouldSkip: boolean("should_skip").notNull().default(false),
  skipReason: text("skip_reason"),
  disclosureIncluded: boolean("disclosure_included").notNull().default(false),
  includesLink: boolean("includes_link").notNull().default(false),
  modelUsed: text("model_used"),
  promptTokens: integer("prompt_tokens"),
  completionTokens: integer("completion_tokens"),
  version: integer("version").notNull().default(1),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  approvedByAutopilot: boolean("approved_by_autopilot").notNull().default(false),
  ...timestamps,
});

export const postedContent = pgTable(
  "posted_content",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    opportunityId: uuid("opportunity_id").references(() => opportunities.id, {
      onDelete: "set null",
    }),
    /** follow-up chain: the posted_content this is a follow-up to */
    parentPostedId: uuid("parent_posted_id"),
    draftId: uuid("draft_id").references(() => drafts.id, { onDelete: "set null" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    subredditId: uuid("subreddit_id")
      .notNull()
      .references(() => subreddits.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["comment", "submission", "followup"] }).notNull(),
    /** our own t1_/t3_ fullname (or dryrun_<uuid> in dry-run mode) */
    redditFullname: text("reddit_fullname").notNull().unique(),
    /** the thing we replied to — unique index enforces never-reply-twice at DB level */
    redditParentFullname: text("reddit_parent_fullname").notNull(),
    permalink: text("permalink"),
    content: text("content").notNull(),
    postedAt: timestamp("posted_at", { withTimezone: true }).notNull(),
    score: integer("score").notNull().default(1),
    replyCount: integer("reply_count").notNull().default(0),
    isRemoved: boolean("is_removed").notNull().default(false),
    removalDetectedAt: timestamp("removal_detected_at", { withTimezone: true }),
    isDeletedByUs: boolean("is_deleted_by_us").notNull().default(false),
    lastTrackedAt: timestamp("last_tracked_at", { withTimezone: true }),
    /** 0 = fresh (<24h, poll often), 1 = 1-7d (poll daily-ish), 2 = done */
    trackingTier: smallint("tracking_tier").notNull().default(0),
    isDryRun: boolean("is_dry_run").notNull().default(false),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("posted_parent_fullname_uq").on(t.redditParentFullname),
    index("posted_tracking_idx").on(t.trackingTier, t.lastTrackedAt),
  ],
);

export const incomingReplies = pgTable("incoming_replies", {
  id: uuid("id").primaryKey().defaultRandom(),
  postedContentId: uuid("posted_content_id")
    .notNull()
    .references(() => postedContent.id, { onDelete: "cascade" }),
  redditFullname: text("reddit_fullname").notNull().unique(),
  author: text("author").notNull(),
  body: text("body").notNull(),
  redditCreatedAt: timestamp("reddit_created_at", { withTimezone: true }).notNull(),
  needsFollowup: boolean("needs_followup"),
  followupReason: text("followup_reason"),
  followupPostedId: uuid("followup_posted_id"),
  status: text("status", {
    enum: ["new", "evaluated", "followup_drafted", "followup_posted", "ignored"],
  })
    .notNull()
    .default("new"),
  ...timestamps,
});

export const postErrors = pgTable("post_errors", {
  id: uuid("id").primaryKey().defaultRandom(),
  postedContentId: uuid("posted_content_id"),
  opportunityId: uuid("opportunity_id"),
  subredditId: uuid("subreddit_id"),
  errorCode: text("error_code", {
    enum: [
      "RATELIMIT",
      "THREAD_LOCKED",
      "SUBREDDIT_BANNED",
      "DELETED_PARENT",
      "AUTH_FAILED",
      "HTTP_5XX",
      "UNKNOWN",
    ],
  }).notNull(),
  rawResponse: jsonb("raw_response"),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
});

export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** e.g. opportunity.classified, post.published, sub.backed_off, ai.call */
    event: text("event").notNull(),
    entityType: text("entity_type"),
    entityId: text("entity_id"),
    detail: jsonb("detail"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_log_created_idx").on(t.createdAt), index("audit_log_event_idx").on(t.event)],
);
