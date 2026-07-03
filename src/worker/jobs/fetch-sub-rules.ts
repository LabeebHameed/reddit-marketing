import { eq } from "drizzle-orm";
import { db, tables } from "@/db";
import { summarizeSubredditRules } from "@/lib/ai/rules-summary";
import { audit } from "@/lib/audit";
import { redditClientFromSettings } from "@/lib/reddit/client";
import { RedditApiError } from "@/lib/reddit/errors";
import { getSetting } from "@/lib/settings";
import { QUEUES, type JobDefinition } from "./types";

export type FetchSubRulesPayload = { subredditId: string };

export const fetchSubRulesJob: JobDefinition<FetchSubRulesPayload> = {
  name: QUEUES.fetchSubRules,
  handler: async (jobs) => {
    for (const job of jobs) {
      const { subredditId } = job.data;
      const sub = await db.query.subreddits.findFirst({
        where: eq(tables.subreddits.id, subredditId),
      });
      if (!sub) continue;

      const client = await redditClientFromSettings();

      let about, rules;
      try {
        [about, rules] = await Promise.all([
          client.subredditAbout(sub.name),
          client.subredditRules(sub.name),
        ]);
      } catch (err) {
        if (err instanceof RedditApiError && err.code === "SUBREDDIT_BANNED") {
          // Private/banned/quarantined — never post here.
          await db
            .update(tables.subreddits)
            .set({ status: "blocked", updatedAt: new Date() })
            .where(eq(tables.subreddits.id, subredditId));
          continue;
        }
        throw err;
      }

      const aiConfig = await getSetting("ai_provider");
      let ruleSummary = null;
      if (aiConfig?.model) {
        ruleSummary = await summarizeSubredditRules(about, rules.rules ?? []);
      }

      await db
        .update(tables.subreddits)
        .set({
          title: about.title,
          subscribers: about.subscribers,
          activeUsers: about.active_user_count,
          isNsfw: about.over18,
          rulesJson: rules,
          rulesFetchedAt: new Date(),
          ...(ruleSummary
            ? { ruleSummary, ruleSummaryModel: aiConfig?.model ?? null }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(tables.subreddits.id, subredditId));

      await audit("subreddit.rules_fetched", {
        entityType: "subreddit",
        entityId: subredditId,
        detail: {
          name: sub.name,
          ruleCount: rules.rules?.length ?? 0,
          selfPromoPolicy: ruleSummary?.selfPromoPolicy,
        },
      });
    }
  },
};
