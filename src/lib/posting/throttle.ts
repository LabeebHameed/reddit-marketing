import type { ThrottleSettings } from "@/lib/settings";

export type SubredditStatus = "active" | "backed_off" | "banned" | "blocked";

export type ThrottleState = {
  /** posts made in the trailing 24h window */
  postsInLast24h: number;
  /** most recent post anywhere */
  lastPostAt: Date | null;
  /** most recent post in the target subreddit */
  lastPostInSubAt: Date | null;
  subStatus: SubredditStatus;
  /** have we already replied anywhere in this thread */
  alreadyRepliedToThread: boolean;
  /** is the thread authored by our own account */
  isOwnThread: boolean;
};

export type ThrottleDecision =
  | { allowed: true }
  | { allowed: false; reason: string; retryAt?: Date };

/**
 * Deterministic jitter in [0, jitterMinutes], derived from a stable key so the
 * same queued item always gets the same jitter (testable, survives restarts).
 */
export function jitterMinutesFor(key: string, maxJitterMinutes: number): number {
  if (maxJitterMinutes <= 0) return 0;
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % (maxJitterMinutes + 1);
}

/**
 * Pure throttle decision — the safety core of the posting engine.
 * Checks run cheapest-first; the first failure wins.
 */
export function canPostNow(
  state: ThrottleState,
  settings: ThrottleSettings,
  now: Date,
  jitterKey: string,
): ThrottleDecision {
  if (state.isOwnThread) {
    return { allowed: false, reason: "thread was authored by our own account" };
  }
  if (state.alreadyRepliedToThread) {
    return { allowed: false, reason: "already replied to this thread" };
  }
  if (state.subStatus !== "active") {
    return { allowed: false, reason: `subreddit is ${state.subStatus}` };
  }

  if (state.postsInLast24h >= settings.maxPostsPerDay) {
    // Try again in an hour; the 24h window slides.
    return {
      allowed: false,
      reason: `daily cap reached (${state.postsInLast24h}/${settings.maxPostsPerDay})`,
      retryAt: new Date(now.getTime() + 3600_000),
    };
  }

  if (state.lastPostAt) {
    const gapMinutes =
      settings.minMinutesBetweenPosts + jitterMinutesFor(jitterKey, settings.jitterMinutes);
    const nextAllowed = new Date(state.lastPostAt.getTime() + gapMinutes * 60_000);
    if (now < nextAllowed) {
      return {
        allowed: false,
        reason: `minimum gap between posts (${gapMinutes}m incl. jitter)`,
        retryAt: nextAllowed,
      };
    }
  }

  if (state.lastPostInSubAt && settings.perSubredditCooldownHours > 0) {
    const nextAllowed = new Date(
      state.lastPostInSubAt.getTime() + settings.perSubredditCooldownHours * 3600_000,
    );
    if (now < nextAllowed) {
      return {
        allowed: false,
        reason: `subreddit cooldown (${settings.perSubredditCooldownHours}h)`,
        retryAt: nextAllowed,
      };
    }
  }

  return { allowed: true };
}
