import type { RedditCredentials } from "@/lib/settings";
import { RedditApiError } from "./errors";

const TOKEN_URL = "https://www.reddit.com/api/v1/access_token";

export type Token = { accessToken: string; expiresAt: number };

// Token cache keyed by username so credential changes invalidate naturally.
const tokenCache = new Map<string, Token>();

export function userAgentFor(username: string): string {
  return `web:reddit-marketing-autopilot:v1.0 (by /u/${username})`;
}

/**
 * OAuth2 password grant for script apps.
 * NOTE: fails with invalid_grant when the account has 2FA enabled
 * (unless the password is "password:OTP").
 */
export async function getAccessToken(
  creds: RedditCredentials,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const cached = tokenCache.get(creds.username);
  if (cached && cached.expiresAt > Date.now() + 60_000) {
    return cached.accessToken;
  }

  const body = new URLSearchParams({
    grant_type: "password",
    username: creds.username,
    password: creds.password,
  });

  const res = await fetchImpl(TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization:
        "Basic " + Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString("base64"),
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": userAgentFor(creds.username),
    },
    body,
  });

  if (!res.ok) {
    throw new RedditApiError("AUTH_FAILED", `Token request failed (HTTP ${res.status})`, {
      status: res.status,
    });
  }

  const json = (await res.json()) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
  };

  if (!json.access_token) {
    throw new RedditApiError(
      "AUTH_FAILED",
      json.error === "invalid_grant"
        ? "invalid_grant — wrong username/password, or the account has 2FA enabled (disable 2FA or append :OTP to the password)"
        : `Token response error: ${json.error ?? "no access_token"}`,
      { raw: json },
    );
  }

  const token: Token = {
    accessToken: json.access_token,
    expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000,
  };
  tokenCache.set(creds.username, token);
  return token.accessToken;
}

export function clearTokenCache(username?: string) {
  if (username) tokenCache.delete(username);
  else tokenCache.clear();
}
