"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  resumePosting,
  saveAiProvider,
  saveRedditCredentials,
  saveThrottles,
  setAutopilot,
  setDryRun,
} from "@/actions/settings";
import type { AiProviderType, ThrottleSettings } from "@/lib/settings";

function SecretPlaceholder({ saved }: { saved: boolean }) {
  return saved ? (
    <span className="text-xs text-emerald-500">saved — leave blank to keep</span>
  ) : (
    <span className="text-xs text-amber-500">not set</span>
  );
}

export function RedditCredentialsForm({
  initial,
}: {
  initial: { clientId: string; username: string; hasSecret: boolean; hasPassword: boolean };
}) {
  const [pending, startTransition] = useTransition();
  const [testing, setTesting] = useState(false);

  async function test() {
    setTesting(true);
    try {
      const res = await fetch("/api/settings/test-reddit", { method: "POST" });
      const json = await res.json();
      if (json.ok) {
        toast.success(
          `Connected as u/${json.username} (${json.linkKarma + json.commentKarma} karma)`,
        );
      } else {
        toast.error(json.error);
      }
    } finally {
      setTesting(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Reddit account</CardTitle>
        <CardDescription>
          Create a <strong>script</strong> app at reddit.com/prefs/apps and paste its credentials.
          Posting happens from this account. Note: accounts with 2FA enabled cannot use this auth
          flow — disable 2FA on the posting account, or append <code>:OTP</code> to the password
          each time it rotates.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-4 sm:grid-cols-2"
          action={(fd: FormData) =>
            startTransition(async () => {
              await saveRedditCredentials({
                clientId: String(fd.get("clientId") ?? ""),
                clientSecret: String(fd.get("clientSecret") ?? ""),
                username: String(fd.get("username") ?? ""),
                password: String(fd.get("password") ?? ""),
              });
              toast.success("Reddit credentials saved");
            })
          }
        >
          <div className="space-y-2">
            <Label htmlFor="clientId">Client ID</Label>
            <Input id="clientId" name="clientId" defaultValue={initial.clientId} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="clientSecret" className="flex items-center justify-between">
              Client secret <SecretPlaceholder saved={initial.hasSecret} />
            </Label>
            <Input id="clientSecret" name="clientSecret" type="password" autoComplete="off" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="username">Reddit username</Label>
            <Input id="username" name="username" defaultValue={initial.username} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="password" className="flex items-center justify-between">
              Password <SecretPlaceholder saved={initial.hasPassword} />
            </Label>
            <Input id="password" name="password" type="password" autoComplete="off" />
          </div>
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
            <Button type="button" variant="outline" onClick={test} disabled={testing}>
              {testing ? "Testing…" : "Test connection"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

const PROVIDER_HINTS: Record<AiProviderType, { modelPlaceholder: string; note: string }> = {
  openai: { modelPlaceholder: "gpt-5-mini", note: "Cheap models work well for classification." },
  anthropic: { modelPlaceholder: "claude-haiku-4-5-20251001", note: "Haiku is fast and cheap." },
  google: { modelPlaceholder: "gemini-2.5-flash", note: "Flash models keep costs low." },
  custom: {
    modelPlaceholder: "llama-3.3-70b",
    note: "Any OpenAI-compatible endpoint: OpenRouter, Groq, Ollama, vLLM…",
  },
};

export function AiProviderForm({
  initial,
}: {
  initial: { type: AiProviderType; model: string; baseUrl: string; hasApiKey: boolean };
}) {
  const [type, setType] = useState<AiProviderType>(initial.type);
  const [pending, startTransition] = useTransition();
  const [testing, setTesting] = useState(false);

  async function test() {
    setTesting(true);
    try {
      const res = await fetch("/api/settings/test-ai", { method: "POST" });
      const json = await res.json();
      if (json.ok) toast.success(`${json.modelId} responded: "${json.sample}"`);
      else toast.error(json.error);
    } finally {
      setTesting(false);
    }
  }

  const hint = PROVIDER_HINTS[type];

  return (
    <Card>
      <CardHeader>
        <CardTitle>AI provider</CardTitle>
        <CardDescription>
          One model powers keyword generation, relevance classification, rule summaries and reply
          drafting. Bring your own API key. {hint.note}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-4 sm:grid-cols-2"
          action={(fd: FormData) =>
            startTransition(async () => {
              await saveAiProvider({
                type,
                model: String(fd.get("model") ?? ""),
                apiKey: String(fd.get("apiKey") ?? ""),
                baseUrl: type === "custom" ? String(fd.get("baseUrl") ?? "") : undefined,
              });
              toast.success("AI provider saved");
            })
          }
        >
          <div className="space-y-2">
            <Label>Provider</Label>
            <Select value={type} onValueChange={(v) => setType(v as AiProviderType)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="openai">OpenAI</SelectItem>
                <SelectItem value="anthropic">Anthropic</SelectItem>
                <SelectItem value="google">Google (Gemini)</SelectItem>
                <SelectItem value="custom">Custom (OpenAI-compatible)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="model">Model</Label>
            <Input
              id="model"
              name="model"
              defaultValue={initial.model}
              placeholder={hint.modelPlaceholder}
              required
            />
          </div>
          {type === "custom" && (
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="baseUrl">Base URL</Label>
              <Input
                id="baseUrl"
                name="baseUrl"
                defaultValue={initial.baseUrl}
                placeholder="https://openrouter.ai/api/v1"
                required
              />
            </div>
          )}
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="apiKey" className="flex items-center justify-between">
              API key <SecretPlaceholder saved={initial.hasApiKey} />
            </Label>
            <Input id="apiKey" name="apiKey" type="password" autoComplete="off" />
          </div>
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
            <Button type="button" variant="outline" onClick={test} disabled={testing}>
              {testing ? "Testing…" : "Test connection"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export function ThrottlesForm({ initial }: { initial: ThrottleSettings }) {
  const [pending, startTransition] = useTransition();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Posting throttles</CardTitle>
        <CardDescription>
          Conservative limits keep the account healthy. Reddit communities notice — and punish —
          accounts that post promotional content too often.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-4 sm:grid-cols-2"
          action={(fd: FormData) =>
            startTransition(async () => {
              await saveThrottles({
                maxPostsPerDay: Number(fd.get("maxPostsPerDay")),
                perSubredditCooldownHours: Number(fd.get("perSubredditCooldownHours")),
                minMinutesBetweenPosts: Number(fd.get("minMinutesBetweenPosts")),
                jitterMinutes: Number(fd.get("jitterMinutes")),
              });
              toast.success("Throttles saved");
            })
          }
        >
          <div className="space-y-2">
            <Label htmlFor="maxPostsPerDay">Max posts per day</Label>
            <Input
              id="maxPostsPerDay"
              name="maxPostsPerDay"
              type="number"
              min={1}
              max={50}
              defaultValue={initial.maxPostsPerDay}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="perSubredditCooldownHours">Per-subreddit cooldown (hours)</Label>
            <Input
              id="perSubredditCooldownHours"
              name="perSubredditCooldownHours"
              type="number"
              min={0}
              defaultValue={initial.perSubredditCooldownHours}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="minMinutesBetweenPosts">Min minutes between posts</Label>
            <Input
              id="minMinutesBetweenPosts"
              name="minMinutesBetweenPosts"
              type="number"
              min={1}
              defaultValue={initial.minMinutesBetweenPosts}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="jitterMinutes">Random jitter (minutes)</Label>
            <Input
              id="jitterMinutes"
              name="jitterMinutes"
              type="number"
              min={0}
              defaultValue={initial.jitterMinutes}
            />
          </div>
          <div className="sm:col-span-2">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export function ModeForm({
  autopilotEnabled,
  dryRunEnabled,
  dryRunForcedByEnv,
  postingPaused,
  pauseReason,
}: {
  autopilotEnabled: boolean;
  dryRunEnabled: boolean;
  dryRunForcedByEnv: boolean;
  postingPaused: boolean;
  pauseReason?: string;
}) {
  const [pending, startTransition] = useTransition();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Posting mode</CardTitle>
        <CardDescription>
          Approval mode holds every draft in the queue for your review. Autopilot posts the best
          drafts automatically, still bounded by the throttles above.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {postingPaused && (
          <Alert variant="destructive">
            <AlertTitle>Posting is paused</AlertTitle>
            <AlertDescription className="flex items-center gap-3">
              <span>{pauseReason ?? "Reddit authentication failed. Check your credentials."}</span>
              <Button
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    await resumePosting();
                    toast.success("Posting resumed");
                  })
                }
              >
                Resume
              </Button>
            </AlertDescription>
          </Alert>
        )}
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium">Autopilot</p>
            <p className="text-xs text-muted-foreground">
              Fully autonomous: discover → classify → draft → post without intervention.
            </p>
          </div>
          <Switch
            defaultChecked={autopilotEnabled}
            disabled={pending}
            onCheckedChange={(v) =>
              startTransition(async () => {
                await setAutopilot(v);
                toast.success(v ? "Autopilot enabled" : "Autopilot disabled");
              })
            }
          />
        </div>
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium">Dry run</p>
            <p className="text-xs text-muted-foreground">
              {dryRunForcedByEnv
                ? "Forced on by the DRY_RUN env var — nothing will be posted to Reddit."
                : "Run the whole pipeline but never actually post to Reddit."}
            </p>
          </div>
          <Switch
            defaultChecked={dryRunEnabled}
            disabled={pending || dryRunForcedByEnv}
            onCheckedChange={(v) =>
              startTransition(async () => {
                await setDryRun(v);
                toast.success(v ? "Dry run enabled" : "Dry run disabled — posts will be real");
              })
            }
          />
        </div>
      </CardContent>
    </Card>
  );
}
