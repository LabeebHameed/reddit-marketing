import {
  DEFAULT_THROTTLES,
  getSetting,
  getThrottles,
} from "@/lib/settings";
import {
  AiProviderForm,
  ModeForm,
  RedditCredentialsForm,
  ThrottlesForm,
} from "@/components/settings-forms";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const [reddit, ai, throttles, autopilot, dryRun, paused] = await Promise.all([
    getSetting("reddit_credentials"),
    getSetting("ai_provider"),
    getThrottles(),
    getSetting("autopilot"),
    getSetting("dry_run"),
    getSetting("posting_paused"),
  ]);

  return (
    <div className="max-w-3xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Credentials are encrypted at rest. Secret fields show as saved when configured — leave
          them blank to keep the stored value.
        </p>
      </div>

      <RedditCredentialsForm
        initial={{
          clientId: reddit?.clientId ?? "",
          username: reddit?.username ?? "",
          hasSecret: Boolean(reddit?.clientSecret),
          hasPassword: Boolean(reddit?.password),
        }}
      />

      <AiProviderForm
        initial={{
          type: ai?.type ?? "openai",
          model: ai?.model ?? "",
          baseUrl: ai?.baseUrl ?? "",
          hasApiKey: Boolean(ai?.apiKey),
        }}
      />

      <ThrottlesForm initial={throttles ?? DEFAULT_THROTTLES} />

      <ModeForm
        autopilotEnabled={autopilot?.enabled ?? false}
        dryRunEnabled={dryRun?.enabled ?? true}
        dryRunForcedByEnv={process.env.DRY_RUN === "true"}
        postingPaused={paused?.paused ?? false}
        pauseReason={paused?.reason}
      />
    </div>
  );
}
