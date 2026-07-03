import type { RedditCredentials } from "@/lib/settings";
import { clearTokenCache, getAccessToken, userAgentFor } from "./auth";
import { errorFromStatus, parseApiErrors, RedditApiError } from "./errors";
import type {
  Listing,
  MeResponse,
  RedditComment,
  RedditPost,
  SubmitApiResponse,
  SubredditAbout,
  SubredditRulesResponse,
} from "./types";

const API_BASE = "https://oauth.reddit.com";

type RateState = { remaining: number; resetAt: number };

export class RedditClient {
  private creds: RedditCredentials;
  private fetchImpl: typeof fetch;
  private rate: RateState = { remaining: 100, resetAt: 0 };

  constructor(creds: RedditCredentials, fetchImpl: typeof fetch = fetch) {
    this.creds = creds;
    this.fetchImpl = fetchImpl;
  }

  get username(): string {
    return this.creds.username;
  }

  /** Waits if the rate-limit window is exhausted. */
  private async respectRateLimit(): Promise<void> {
    if (this.rate.remaining <= 1 && this.rate.resetAt > Date.now()) {
      const waitMs = Math.min(this.rate.resetAt - Date.now() + 500, 120_000);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }

  private updateRateState(res: Response): void {
    const remaining = parseFloat(res.headers.get("x-ratelimit-remaining") ?? "");
    const reset = parseFloat(res.headers.get("x-ratelimit-reset") ?? "");
    if (!Number.isNaN(remaining)) this.rate.remaining = remaining;
    if (!Number.isNaN(reset)) this.rate.resetAt = Date.now() + reset * 1000;
  }

  private async request<T>(
    method: "GET" | "POST",
    path: string,
    opts: { query?: Record<string, string>; form?: Record<string, string>; retries?: number } = {},
  ): Promise<T> {
    const retries = opts.retries ?? 2;
    await this.respectRateLimit();

    const token = await getAccessToken(this.creds, this.fetchImpl);
    const url = new URL(API_BASE + path);
    url.searchParams.set("raw_json", "1");
    for (const [k, v] of Object.entries(opts.query ?? {})) url.searchParams.set(k, v);

    const res = await this.fetchImpl(url.toString(), {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        "User-Agent": userAgentFor(this.creds.username),
        ...(opts.form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      },
      body: opts.form ? new URLSearchParams(opts.form) : undefined,
    });

    this.updateRateState(res);

    if (res.status === 401) {
      // Token may have been revoked mid-lifetime; retry once with a fresh one.
      clearTokenCache(this.creds.username);
      if (retries > 0) return this.request(method, path, { ...opts, retries: retries - 1 });
      throw errorFromStatus(401);
    }

    if (res.status === 429) {
      if (retries > 0) {
        const wait = parseFloat(res.headers.get("retry-after") ?? "5") * 1000;
        await new Promise((r) => setTimeout(r, Math.min(wait, 60_000)));
        return this.request(method, path, { ...opts, retries: retries - 1 });
      }
      throw new RedditApiError("RATELIMIT", "HTTP 429 after retries", { retryAfterMinutes: 2 });
    }

    if (res.status >= 500 && retries > 0) {
      await new Promise((r) => setTimeout(r, 2000));
      return this.request(method, path, { ...opts, retries: retries - 1 });
    }

    if (!res.ok) {
      let body: unknown;
      try {
        body = await res.json();
      } catch {
        body = await res.text().catch(() => undefined);
      }
      throw errorFromStatus(res.status, body);
    }

    return (await res.json()) as T;
  }

  // ---- identity ----

  async me(): Promise<MeResponse> {
    return this.request<MeResponse>("GET", "/api/v1/me");
  }

  // ---- discovery reads ----

  async searchSubreddits(query: string, limit = 25): Promise<SubredditAbout[]> {
    const listing = await this.request<Listing<SubredditAbout>>("GET", "/subreddits/search", {
      query: { q: query, limit: String(limit) },
    });
    return listing.data.children.map((c) => c.data);
  }

  async subredditAbout(name: string): Promise<SubredditAbout> {
    const res = await this.request<{ kind: string; data: SubredditAbout }>(
      "GET",
      `/r/${name}/about`,
    );
    return res.data;
  }

  async subredditRules(name: string): Promise<SubredditRulesResponse> {
    return this.request<SubredditRulesResponse>("GET", `/r/${name}/about/rules`);
  }

  async newPosts(
    subreddit: string,
    opts: { limit?: number; before?: string } = {},
  ): Promise<RedditPost[]> {
    const query: Record<string, string> = { limit: String(opts.limit ?? 50) };
    if (opts.before) query.before = opts.before;
    const listing = await this.request<Listing<RedditPost>>("GET", `/r/${subreddit}/new`, {
      query,
    });
    return listing.data.children.map((c) => c.data);
  }

  async searchPosts(
    query: string,
    opts: { subreddit?: string; sort?: string; time?: string; limit?: number } = {},
  ): Promise<RedditPost[]> {
    const path = opts.subreddit ? `/r/${opts.subreddit}/search` : "/search";
    const listing = await this.request<Listing<RedditPost>>("GET", path, {
      query: {
        q: query,
        sort: opts.sort ?? "new",
        t: opts.time ?? "day",
        limit: String(opts.limit ?? 50),
        ...(opts.subreddit ? { restrict_sr: "true" } : {}),
        type: "link",
      },
    });
    return listing.data.children.map((c) => c.data);
  }

  /** Batch hydrate up to 100 things by fullname. */
  async info(fullnames: string[]): Promise<(RedditPost | RedditComment)[]> {
    if (fullnames.length === 0) return [];
    const listing = await this.request<Listing<RedditPost | RedditComment>>("GET", "/api/info", {
      query: { id: fullnames.slice(0, 100).join(",") },
    });
    return listing.data.children.map((c) => c.data);
  }

  /**
   * Fetches a comment thread rooted at a specific comment.
   * Returns [postListing, commentListing]; the first comment child is the root.
   */
  async commentThread(
    articleId36: string,
    commentId36: string,
    limit = 30,
  ): Promise<RedditComment[]> {
    const res = await this.request<[Listing<RedditPost>, Listing<RedditComment>]>(
      "GET",
      `/comments/${articleId36}`,
      { query: { comment: commentId36, limit: String(limit), depth: "2" } },
    );
    return res[1].data.children.filter((c) => c.kind === "t1").map((c) => c.data);
  }

  // ---- writes ----

  /** Reply to a post (t3_) or comment (t1_). Returns the created comment. */
  async comment(parentFullname: string, text: string): Promise<RedditComment> {
    const res = await this.request<SubmitApiResponse>("POST", "/api/comment", {
      form: { api_type: "json", thing_id: parentFullname, text },
      retries: 0, // never blind-retry writes
    });
    const err = parseApiErrors(res.json.errors);
    if (err) throw err;
    const thing = res.json.data?.things?.[0]?.data as RedditComment | undefined;
    if (!thing) throw new RedditApiError("UNKNOWN", "No comment returned from /api/comment");
    return thing;
  }

  /** Submit a text post. Returns { name, url }. */
  async submit(
    subreddit: string,
    title: string,
    text: string,
  ): Promise<{ name: string; url: string }> {
    const res = await this.request<SubmitApiResponse>("POST", "/api/submit", {
      form: { api_type: "json", sr: subreddit, kind: "self", title, text },
      retries: 0,
    });
    const err = parseApiErrors(res.json.errors);
    if (err) throw err;
    const data = res.json.data;
    if (!data?.name) throw new RedditApiError("UNKNOWN", "No submission returned from /api/submit");
    return { name: data.name, url: data.url ?? "" };
  }

  /** Delete one of our own things. */
  async delete(fullname: string): Promise<void> {
    await this.request<unknown>("POST", "/api/del", {
      form: { id: fullname },
      retries: 0,
    });
  }
}

/** Builds a client from stored settings; throws when credentials are missing. */
export async function redditClientFromSettings(): Promise<RedditClient> {
  const { getSetting } = await import("@/lib/settings");
  const creds = await getSetting("reddit_credentials");
  if (!creds?.clientId || !creds?.username) {
    throw new RedditApiError("AUTH_FAILED", "Reddit credentials are not configured");
  }
  return new RedditClient(creds);
}
