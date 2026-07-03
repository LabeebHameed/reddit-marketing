import { eq } from "drizzle-orm";
import { db, tables } from "@/db";
import { decrypt, encrypt } from "./crypto";

export type RedditCredentials = {
  clientId: string;
  clientSecret: string;
  username: string;
  password: string;
};

export type AiProviderType = "openai" | "anthropic" | "google" | "custom";

export type AiProviderConfig = {
  type: AiProviderType;
  model: string;
  apiKey: string;
  /** required when type === "custom" (OpenAI-compatible endpoint) */
  baseUrl?: string;
};

export type ThrottleSettings = {
  maxPostsPerDay: number;
  perSubredditCooldownHours: number;
  minMinutesBetweenPosts: number;
  jitterMinutes: number;
};

export type AutopilotSettings = {
  enabled: boolean;
};

export const DEFAULT_THROTTLES: ThrottleSettings = {
  maxPostsPerDay: 5,
  perSubredditCooldownHours: 48,
  minMinutesBetweenPosts: 45,
  jitterMinutes: 30,
};

/** Fields inside each settings value that must be encrypted at rest. */
const ENCRYPTED_FIELDS: Record<string, string[]> = {
  reddit_credentials: ["clientSecret", "password"],
  ai_provider: ["apiKey"],
};

type SettingsShape = {
  reddit_credentials: RedditCredentials;
  ai_provider: AiProviderConfig;
  throttles: ThrottleSettings;
  autopilot: AutopilotSettings;
  dry_run: { enabled: boolean };
  posting_paused: { paused: boolean; reason?: string };
  worker_heartbeat: { at: string };
};

export async function getSetting<K extends keyof SettingsShape>(
  key: K,
): Promise<SettingsShape[K] | null> {
  const row = await db.query.settings.findFirst({ where: eq(tables.settings.key, key) });
  if (!row) return null;
  const value = { ...(row.value as Record<string, unknown>) };
  if (row.isEncrypted) {
    for (const field of ENCRYPTED_FIELDS[key] ?? []) {
      if (typeof value[field] === "string" && value[field]) {
        value[field] = decrypt(value[field] as string);
      }
    }
  }
  return value as SettingsShape[K];
}

export async function setSetting<K extends keyof SettingsShape>(
  key: K,
  value: SettingsShape[K],
): Promise<void> {
  const encryptedFields = ENCRYPTED_FIELDS[key] ?? [];
  const stored = { ...(value as Record<string, unknown>) };
  for (const field of encryptedFields) {
    if (typeof stored[field] === "string" && stored[field]) {
      stored[field] = encrypt(stored[field] as string);
    }
  }
  await db
    .insert(tables.settings)
    .values({ key, value: stored, isEncrypted: encryptedFields.length > 0 })
    .onConflictDoUpdate({
      target: tables.settings.key,
      set: { value: stored, isEncrypted: encryptedFields.length > 0, updatedAt: new Date() },
    });
}

export async function getThrottles(): Promise<ThrottleSettings> {
  return (await getSetting("throttles")) ?? DEFAULT_THROTTLES;
}

export async function isDryRun(): Promise<boolean> {
  if (process.env.DRY_RUN === "true") return true;
  const s = await getSetting("dry_run");
  return s?.enabled ?? true; // default safe
}

export async function isPostingPaused(): Promise<{ paused: boolean; reason?: string }> {
  return (await getSetting("posting_paused")) ?? { paused: false };
}
