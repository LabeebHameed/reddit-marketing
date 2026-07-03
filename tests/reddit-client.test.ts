import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearTokenCache, getAccessToken } from "@/lib/reddit/auth";
import { RedditClient } from "@/lib/reddit/client";
import { parseApiErrors } from "@/lib/reddit/errors";
import type { RedditCredentials } from "@/lib/settings";

const creds: RedditCredentials = {
  clientId: "cid",
  clientSecret: "csecret",
  username: "testuser",
  password: "pw",
};

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  });
}

function tokenResponse(token = "tok1", expiresIn = 3600): Response {
  return jsonResponse({ access_token: token, expires_in: expiresIn });
}

beforeEach(() => clearTokenCache());

describe("auth", () => {
  it("fetches and caches tokens", async () => {
    const fetchMock = vi.fn().mockResolvedValue(tokenResponse());
    expect(await getAccessToken(creds, fetchMock as typeof fetch)).toBe("tok1");
    expect(await getAccessToken(creds, fetchMock as typeof fetch)).toBe("tok1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("access_token");
    expect(init.headers["User-Agent"]).toContain("testuser");
    expect(init.headers.Authorization).toMatch(/^Basic /);
  });

  it("refreshes expired tokens", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(tokenResponse("tok1", -10)) // already expired
      .mockResolvedValueOnce(tokenResponse("tok2"));
    await getAccessToken(creds, fetchMock as typeof fetch);
    expect(await getAccessToken(creds, fetchMock as typeof fetch)).toBe("tok2");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("surfaces the 2FA hint on invalid_grant", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ error: "invalid_grant" }));
    await expect(getAccessToken(creds, fetchMock as typeof fetch)).rejects.toThrow(/2FA/);
  });
});

describe("RedditClient", () => {
  it("performs authorized GETs and parses listings", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(
        jsonResponse({
          kind: "Listing",
          data: { after: null, before: null, children: [{ kind: "t3", data: { id: "abc" } }] },
        }),
      );
    const client = new RedditClient(creds, fetchMock as typeof fetch);
    const posts = await client.newPosts("test");
    expect(posts).toHaveLength(1);
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toContain("oauth.reddit.com/r/test/new");
    expect(url).toContain("raw_json=1");
    expect(init.headers.Authorization).toBe("Bearer tok1");
  });

  it("retries once with a fresh token on 401", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(tokenResponse("stale"))
      .mockResolvedValueOnce(new Response("", { status: 401 }))
      .mockResolvedValueOnce(tokenResponse("fresh"))
      .mockResolvedValueOnce(jsonResponse({ name: "testuser", link_karma: 1 }));
    const client = new RedditClient(creds, fetchMock as typeof fetch);
    const me = await client.me();
    expect(me.name).toBe("testuser");
    expect(fetchMock.mock.calls[3][1].headers.Authorization).toBe("Bearer fresh");
  });

  it("waits and retries on 429", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(new Response("", { status: 429, headers: { "retry-after": "0" } }))
      .mockResolvedValueOnce(jsonResponse({ name: "testuser", link_karma: 1 }));
    const client = new RedditClient(creds, fetchMock as typeof fetch);
    const me = await client.me();
    expect(me.name).toBe("testuser");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("never retries writes and surfaces RATELIMIT api errors", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(
        jsonResponse({
          json: {
            errors: [["RATELIMIT", "you are doing that too much. try again in 7 minutes.", "ratelimit"]],
          },
        }),
      );
    const client = new RedditClient(creds, fetchMock as typeof fetch);
    await expect(client.comment("t3_abc", "hi")).rejects.toMatchObject({
      code: "RATELIMIT",
      retryAfterMinutes: 7,
    });
  });

  it("parses submit responses", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(
        jsonResponse({
          json: { errors: [], data: { id: "xyz", name: "t3_xyz", url: "https://reddit.com/x" } },
        }),
      );
    const client = new RedditClient(creds, fetchMock as typeof fetch);
    const result = await client.submit("test", "title", "body");
    expect(result.name).toBe("t3_xyz");
  });
});

describe("parseApiErrors", () => {
  it("maps THREAD_LOCKED", () => {
    expect(parseApiErrors([["THREAD_LOCKED", "locked"]])?.code).toBe("THREAD_LOCKED");
  });
  it("maps subreddit bans", () => {
    expect(parseApiErrors([["SUBREDDIT_NOTALLOWED", "banned"]])?.code).toBe("SUBREDDIT_BANNED");
  });
  it("maps deleted parents", () => {
    expect(parseApiErrors([["DELETED_LINK", "gone"]])?.code).toBe("DELETED_PARENT");
  });
  it("returns null when no errors", () => {
    expect(parseApiErrors([])).toBeNull();
  });
  it("maps unknown codes with raw payload", () => {
    const err = parseApiErrors([["SOMETHING_NEW", "detail"]]);
    expect(err?.code).toBe("UNKNOWN");
  });
});
