"use server";

import { revalidatePath } from "next/cache";
import {
  getSetting,
  setSetting,
  type AiProviderConfig,
  type RedditCredentials,
  type ThrottleSettings,
} from "@/lib/settings";
import { clearTokenCache } from "@/lib/reddit/auth";
import { audit } from "@/lib/audit";

export async function saveRedditCredentials(creds: RedditCredentials) {
  const existing = await getSetting("reddit_credentials");
  // Empty secret fields mean "keep the stored value" so the form can mask them.
  const merged: RedditCredentials = {
    clientId: creds.clientId.trim(),
    clientSecret: creds.clientSecret.trim() || existing?.clientSecret || "",
    username: creds.username.trim().replace(/^u\//, ""),
    password: creds.password || existing?.password || "",
  };
  await setSetting("reddit_credentials", merged);
  clearTokenCache();
  // A credential change may fix a previous auth failure; unpause posting.
  await setSetting("posting_paused", { paused: false });
  await audit("settings.reddit_credentials_saved", { detail: { username: merged.username } });
  revalidatePath("/settings");
}

export async function saveAiProvider(config: AiProviderConfig) {
  const existing = await getSetting("ai_provider");
  const merged: AiProviderConfig = {
    type: config.type,
    model: config.model.trim(),
    apiKey: config.apiKey.trim() || existing?.apiKey || "",
    baseUrl: config.baseUrl?.trim() || undefined,
  };
  await setSetting("ai_provider", merged);
  await audit("settings.ai_provider_saved", {
    detail: { type: merged.type, model: merged.model, baseUrl: merged.baseUrl },
  });
  revalidatePath("/settings");
}

export async function saveThrottles(throttles: ThrottleSettings) {
  await setSetting("throttles", {
    maxPostsPerDay: Math.max(1, Math.min(50, Math.round(throttles.maxPostsPerDay))),
    perSubredditCooldownHours: Math.max(0, throttles.perSubredditCooldownHours),
    minMinutesBetweenPosts: Math.max(1, throttles.minMinutesBetweenPosts),
    jitterMinutes: Math.max(0, throttles.jitterMinutes),
  });
  await audit("settings.throttles_saved", { detail: { ...throttles } });
  revalidatePath("/settings");
}

export async function setAutopilot(enabled: boolean) {
  await setSetting("autopilot", { enabled });
  await audit(enabled ? "settings.autopilot_enabled" : "settings.autopilot_disabled");
  revalidatePath("/settings");
}

export async function setDryRun(enabled: boolean) {
  await setSetting("dry_run", { enabled });
  await audit(enabled ? "settings.dry_run_enabled" : "settings.dry_run_disabled");
  revalidatePath("/settings");
}

export async function resumePosting() {
  await setSetting("posting_paused", { paused: false });
  await audit("settings.posting_resumed");
  revalidatePath("/settings");
  revalidatePath("/");
}
