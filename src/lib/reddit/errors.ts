export type RedditErrorCode =
  | "RATELIMIT"
  | "THREAD_LOCKED"
  | "SUBREDDIT_BANNED"
  | "DELETED_PARENT"
  | "AUTH_FAILED"
  | "HTTP_5XX"
  | "UNKNOWN";

export class RedditApiError extends Error {
  code: RedditErrorCode;
  /** minutes to wait, when Reddit tells us (RATELIMIT) */
  retryAfterMinutes?: number;
  status?: number;
  raw?: unknown;

  constructor(
    code: RedditErrorCode,
    message: string,
    opts: { retryAfterMinutes?: number; status?: number; raw?: unknown } = {},
  ) {
    super(message);
    this.name = "RedditApiError";
    this.code = code;
    this.retryAfterMinutes = opts.retryAfterMinutes;
    this.status = opts.status;
    this.raw = opts.raw;
  }
}

/** Maps the error arrays of /api/comment & /api/submit responses to a typed error. */
export function parseApiErrors(errors: string[][]): RedditApiError | null {
  if (!errors || errors.length === 0) return null;
  const [code, detail] = errors[0];
  switch (code) {
    case "RATELIMIT": {
      // detail like "you are doing that too much. try again in 7 minutes."
      const m = /(\d+)\s*(minute|second)/i.exec(detail ?? "");
      let minutes = 5;
      if (m) minutes = m[2].toLowerCase().startsWith("second") ? 1 : parseInt(m[1], 10);
      return new RedditApiError("RATELIMIT", detail ?? code, { retryAfterMinutes: minutes });
    }
    case "THREAD_LOCKED":
      return new RedditApiError("THREAD_LOCKED", detail ?? code);
    case "SUBREDDIT_NOTALLOWED":
    case "SUBREDDIT_NOEXIST":
    case "USER_BLOCKED":
      return new RedditApiError("SUBREDDIT_BANNED", `${code}: ${detail ?? ""}`);
    case "DELETED_LINK":
    case "DELETED_COMMENT":
    case "PARENT_DELETED":
      return new RedditApiError("DELETED_PARENT", `${code}: ${detail ?? ""}`);
    default:
      return new RedditApiError("UNKNOWN", `${code}: ${detail ?? ""}`, { raw: errors });
  }
}

export function errorFromStatus(status: number, body?: unknown): RedditApiError {
  if (status === 401) {
    return new RedditApiError("AUTH_FAILED", "Reddit authentication failed (401)", {
      status,
      raw: body,
    });
  }
  if (status === 403) {
    return new RedditApiError(
      "SUBREDDIT_BANNED",
      "Forbidden (403) — likely banned or restricted from this subreddit",
      { status, raw: body },
    );
  }
  if (status >= 500) {
    return new RedditApiError("HTTP_5XX", `Reddit server error (${status})`, {
      status,
      raw: body,
    });
  }
  return new RedditApiError("UNKNOWN", `Unexpected HTTP ${status}`, { status, raw: body });
}
