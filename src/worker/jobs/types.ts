import type { Job, PgBoss } from "pg-boss";

export type JobDefinition<T extends object = object> = {
  /** queue name */
  name: string;
  /** optional cron schedule (pg-boss cron syntax, minute granularity) */
  cron?: string;
  /** options applied when scheduling / creating the queue */
  queueOptions?: { retryLimit?: number; retryDelay?: number; retryBackoff?: boolean };
  /** batch size for work(); defaults to 1 */
  batchSize?: number;
  handler: (jobs: Job<T>[], boss: PgBoss) => Promise<void>;
};

export const QUEUES = {
  generateKeywords: "generate-keywords",
  discoverSubreddits: "discover-subreddits",
  fetchSubRules: "fetch-sub-rules",
  pollNewPosts: "poll-new-posts",
  searchReddit: "search-reddit",
  classifyOpportunities: "classify-opportunities",
  draftContent: "draft-content",
  postContent: "post-content",
  trackEngagement: "track-engagement",
  decideFollowups: "decide-followups",
  autopilotSweep: "autopilot-sweep",
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];
