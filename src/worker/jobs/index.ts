import type { JobDefinition } from "./types";
import { autopilotSweepJob } from "./autopilot-sweep";
import { classifyOpportunitiesJob } from "./classify-opportunities";
import { decideFollowupsJob } from "./decide-followups";
import { draftContentJob } from "./draft-content";
import { discoverSubredditsJob } from "./discover-subreddits";
import { fetchSubRulesJob } from "./fetch-sub-rules";
import { generateKeywordsJob } from "./generate-keywords";
import { pollNewPostsJob } from "./poll-new-posts";
import { postContentJob } from "./post-content";
import { trackEngagementJob } from "./track-engagement";
import { searchRedditJob } from "./search-reddit";

/**
 * Job registry. Each phase adds its job modules here.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const jobs: JobDefinition<any>[] = [
  generateKeywordsJob,
  discoverSubredditsJob,
  fetchSubRulesJob,
  pollNewPostsJob,
  searchRedditJob,
  classifyOpportunitiesJob,
  draftContentJob,
  postContentJob,
  trackEngagementJob,
  decideFollowupsJob,
  autopilotSweepJob,
];
