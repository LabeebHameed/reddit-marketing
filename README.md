# Reddit Autopilot

A self-hosted Reddit marketing tool. Describe the product you're building and it:

1. **Discovers** subreddits and live threads where people are asking for exactly that kind of solution (continuous monitoring, every 10 minutes).
2. **Drafts** helpful, rule-compliant replies with AI — each subreddit's rules are fetched and summarized, and drafts obey that community's self-promotion policy.
3. **Posts** from *your* Reddit account (bring your own script-app credentials), either after your approval or fully autonomously in autopilot mode — always bounded by hard safety throttles.
4. **Tracks** everything it posted (score, replies, mod removals) and auto-replies when someone asks you a follow-up question.

Bring your own AI key: OpenAI, Anthropic, Google Gemini, or any OpenAI-compatible endpoint (OpenRouter, Groq, Ollama, vLLM…). One configured model powers everything, and AI is used frugally — a free keyword prefilter kills ~95% of fetched posts before any tokens are spent.

## Quick start (docker)

```bash
cp .env.example .env
# set APP_ENCRYPTION_KEY: openssl rand -hex 32
docker compose up --build
```

Open http://localhost:3000. Postgres, migrations, the web app, and the background worker all come up together.

## Quick start (local dev)

```bash
npm install
cp .env.example .env                  # set DATABASE_URL + APP_ENCRYPTION_KEY
npm run db:migrate                    # apply schema
npm run dev                           # web app on :3000
npm run worker                        # background worker (separate terminal — REQUIRED)
```

The worker does all discovery, drafting, posting, and tracking. If the dashboard shows "Worker is not running", nothing happens.

## Setup

1. **Reddit credentials** (Settings → Reddit account). Create a **script** app at [reddit.com/prefs/apps](https://www.reddit.com/prefs/apps), then paste the client ID, client secret, your username and password.
   ⚠️ Accounts with **2FA enabled cannot use this auth flow** — disable 2FA on the posting account, or append `:OTP` to the password each time. Use "Test connection" to verify.
2. **AI provider** (Settings → AI provider). Pick a provider, paste your API key, choose a cheap fast model (classification runs in batches; you don't need a frontier model). For custom endpoints set the base URL, e.g. `https://openrouter.ai/api/v1`.
3. **Add a product** (Products → Add product). Describe what it does in plain language — this drives everything. Keyword generation and subreddit discovery start automatically.
4. Watch **Opportunities** fill up, click **Draft reply** on good ones, then approve from the **Queue**.

## Modes

| Mode | Behavior |
|---|---|
| **Dry run** (default ON) | Full pipeline runs, but nothing is ever written to Reddit. Approvals produce `dry run` rows on the Posted page so you can audit exactly what *would* have been said. Turn off in Settings once drafts look right. |
| **Approval queue** (default) | Every draft waits for your edit/approve/reject. |
| **Autopilot** | The worker drafts the best classified opportunities and posts the single best draft every sweep — but only to subreddits whose rules were successfully summarized (unknown-rules subs always require manual approval), and always within the throttles. Enable globally in Settings *and* per product. |

## Safety throttles (Settings → Posting throttles)

- Max posts per day (default **5**)
- Minimum gap between posts (default **45 min** + random per-item jitter up to 30 min)
- Per-subreddit cooldown (default **48 h**)
- Never replies twice to the same thread (enforced by a DB unique constraint)
- Never replies to your own posts
- Subreddits that remove our comments **2× in 30 days are backed off for 30 days** automatically; bans are detected and the sub is blacklisted
- Reddit auth failure pauses ALL posting until you fix credentials

## How the AI funnel stays cheap

```
/new polling + Reddit search        (free)
  → keyword prefilter, negatives    (free, kills ~90–98%)
    → AI classification             (batched 10 posts/call, cheap model)
      → AI drafting                 (only for winners you/autopilot pick)
```

AI is called exactly four ways: keyword generation (once per product), subreddit ranking + rule summarization (once per sub, cached 30 days), batched classification, and drafting/follow-up decisions. Every call's token usage is logged to the audit log.

## Architecture

- **Next.js 16** (App Router) — UI + server actions
- **Postgres + Drizzle** — all state, including the job queue
- **pg-boss** — cron scheduling, retries, singleton jobs (no Redis needed)
- **Vercel AI SDK** — provider-agnostic structured generation (`generateObject`)
- Worker process (`npm run worker`) registers the jobs: generate-keywords, discover-subreddits, fetch-sub-rules, poll-new-posts (10 min), search-reddit (hourly), classify-opportunities (5 min), draft-content, post-content, track-engagement (15 min), decide-followups, autopilot-sweep (5 min)
- Secrets (Reddit password/secret, AI keys) are AES-256-GCM encrypted at rest with `APP_ENCRYPTION_KEY`

## Testing

```bash
npm test          # unit tests: crypto, throttles, prefilter, guardrails,
                  # reddit client (mocked fetch), follow-up heuristics
```

Manual smoke test without touching real subreddits:

1. Keep `DRY_RUN=true`, run app + worker.
2. `npx tsx scripts/dev-seed-dryrun.ts` seeds a fake queued opportunity.
3. Within seconds it appears on **Posted** as a dry-run row and the audit log shows `post.dry_run`.

For a real end-to-end test, post to [r/test](https://reddit.com/r/test) (it exists for this), then delete from the Posted page.

## Env vars

| Var | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string |
| `APP_ENCRYPTION_KEY` | 64-char hex (32 bytes) for secret encryption — `openssl rand -hex 32` |
| `DRY_RUN` | `true` forces dry run regardless of the UI toggle |
| `PORT` | web app port (default 3000) |

## Notes & limits

- Reddit's free API tier is 100 authenticated requests/min per account — the client reads rate-limit headers and waits when needed. Default cadences use a small fraction of this.
- Be a good citizen: the defaults are deliberately conservative because communities (and admins) punish spammy accounts. Helpful-first replies with disclosure are the whole strategy.
- The password grant is the simplest auth for script apps but the most fragile (2FA, policy changes). Auth lives in one file (`src/lib/reddit/auth.ts`) so migrating to the code-grant flow later is contained.
