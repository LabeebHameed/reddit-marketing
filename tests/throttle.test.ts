import { describe, expect, it } from "vitest";
import { canPostNow, jitterMinutesFor, type ThrottleState } from "@/lib/posting/throttle";
import type { ThrottleSettings } from "@/lib/settings";

const settings: ThrottleSettings = {
  maxPostsPerDay: 5,
  perSubredditCooldownHours: 48,
  minMinutesBetweenPosts: 45,
  jitterMinutes: 0, // deterministic unless a test opts in
};

const now = new Date("2026-07-03T12:00:00Z");
const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);

const openState: ThrottleState = {
  postsInLast24h: 0,
  lastPostAt: null,
  lastPostInSubAt: null,
  subStatus: "active",
  alreadyRepliedToThread: false,
  isOwnThread: false,
};

describe("canPostNow", () => {
  it("allows when nothing blocks", () => {
    expect(canPostNow(openState, settings, now, "k")).toEqual({ allowed: true });
  });

  it("blocks own threads permanently (no retryAt)", () => {
    const d = canPostNow({ ...openState, isOwnThread: true }, settings, now, "k");
    expect(d.allowed).toBe(false);
    if (!d.allowed) expect(d.retryAt).toBeUndefined();
  });

  it("blocks double replies permanently", () => {
    const d = canPostNow({ ...openState, alreadyRepliedToThread: true }, settings, now, "k");
    expect(d.allowed).toBe(false);
    if (!d.allowed) expect(d.reason).toMatch(/already replied/);
  });

  it("blocks non-active subreddits", () => {
    for (const subStatus of ["backed_off", "banned", "blocked"] as const) {
      const d = canPostNow({ ...openState, subStatus }, settings, now, "k");
      expect(d.allowed).toBe(false);
    }
  });

  it("enforces the daily cap with an hourly retry", () => {
    const d = canPostNow({ ...openState, postsInLast24h: 5 }, settings, now, "k");
    expect(d.allowed).toBe(false);
    if (!d.allowed) {
      expect(d.reason).toMatch(/daily cap/);
      expect(d.retryAt).toEqual(new Date(now.getTime() + 3600_000));
    }
  });

  it("enforces the minimum gap and computes retryAt exactly", () => {
    const d = canPostNow({ ...openState, lastPostAt: minutesAgo(30) }, settings, now, "k");
    expect(d.allowed).toBe(false);
    if (!d.allowed) {
      // last post 30m ago + 45m gap → allowed again in 15m
      expect(d.retryAt).toEqual(new Date(now.getTime() + 15 * 60_000));
    }
  });

  it("allows once the gap has passed", () => {
    expect(canPostNow({ ...openState, lastPostAt: minutesAgo(46) }, settings, now, "k").allowed).toBe(true);
  });

  it("adds deterministic jitter to the gap", () => {
    const jittery = { ...settings, jitterMinutes: 30 };
    const jitter = jitterMinutesFor("stable-key", 30);
    const state = { ...openState, lastPostAt: minutesAgo(45 + jitter - 1) };
    const d = canPostNow(state, jittery, now, "stable-key");
    expect(d.allowed).toBe(false);
    const stateAfter = { ...openState, lastPostAt: minutesAgo(45 + jitter + 1) };
    expect(canPostNow(stateAfter, jittery, now, "stable-key").allowed).toBe(true);
  });

  it("enforces per-subreddit cooldown", () => {
    const d = canPostNow(
      { ...openState, lastPostInSubAt: new Date(now.getTime() - 24 * 3600_000) },
      settings,
      now,
      "k",
    );
    expect(d.allowed).toBe(false);
    if (!d.allowed) {
      expect(d.reason).toMatch(/cooldown/);
      expect(d.retryAt).toEqual(new Date(now.getTime() + 24 * 3600_000));
    }
  });

  it("skips sub cooldown when set to 0", () => {
    const d = canPostNow(
      { ...openState, lastPostInSubAt: minutesAgo(1) },
      { ...settings, perSubredditCooldownHours: 0, minMinutesBetweenPosts: 1 },
      now,
      "k",
    );
    expect(d.allowed).toBe(true);
  });
});

describe("jitterMinutesFor", () => {
  it("is deterministic for the same key", () => {
    expect(jitterMinutesFor("abc", 30)).toBe(jitterMinutesFor("abc", 30));
  });
  it("stays within [0, max]", () => {
    for (const key of ["a", "b", "c", "lots-of-keys", "xyz123"]) {
      const j = jitterMinutesFor(key, 30);
      expect(j).toBeGreaterThanOrEqual(0);
      expect(j).toBeLessThanOrEqual(30);
    }
  });
  it("returns 0 when max is 0", () => {
    expect(jitterMinutesFor("anything", 0)).toBe(0);
  });
});
