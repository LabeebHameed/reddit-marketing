import "dotenv/config";
import { PgBoss, type Job } from "pg-boss";
import { setSetting } from "@/lib/settings";
import { jobs } from "./jobs";

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required");

  const boss = new PgBoss({ connectionString });
  boss.on("error", (err) => console.error("[pg-boss]", err));
  await boss.start();

  // Create every known queue up-front so cross-job sends never hit a missing queue.
  // createQueue is ON CONFLICT DO NOTHING, so follow with updateQueue to apply
  // per-job options to queues that already exist from a previous boot.
  const { QUEUES } = await import("./jobs/types");
  const optionsByQueue = new Map(jobs.filter((j) => j.queueOptions).map((j) => [j.name, j.queueOptions!]));
  for (const queueName of Object.values(QUEUES)) {
    const opts = {
      retryLimit: optionsByQueue.get(queueName)?.retryLimit ?? 3,
      retryDelay: optionsByQueue.get(queueName)?.retryDelay ?? 30,
      retryBackoff: optionsByQueue.get(queueName)?.retryBackoff ?? true,
    };
    await boss.createQueue(queueName, opts);
    await boss.updateQueue(queueName, opts);
  }

  for (const job of jobs) {
    if (job.cron) {
      await boss.schedule(job.name, job.cron);
    }
    await boss.work(
      job.name,
      { batchSize: job.batchSize ?? 1 },
      async (batch: Job<object>[]) => {
        try {
          await job.handler(batch, boss);
        } catch (err) {
          console.error(`[job:${job.name}]`, err);
          throw err;
        }
      },
    );
    console.log(`[worker] registered ${job.name}${job.cron ? ` (cron: ${job.cron})` : ""}`);
  }

  // Heartbeat so the app can show worker health.
  const beat = async () => {
    try {
      await setSetting("worker_heartbeat", { at: new Date().toISOString() });
    } catch (err) {
      console.error("[worker] heartbeat failed", err);
    }
  };
  await beat();
  setInterval(beat, 60_000);

  console.log(`[worker] started with ${jobs.length} job(s)`);

  const shutdown = async () => {
    console.log("[worker] shutting down");
    await boss.stop({ graceful: true, timeout: 10_000 });
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[worker] fatal", err);
  process.exit(1);
});
