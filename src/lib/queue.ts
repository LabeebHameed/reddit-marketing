import { PgBoss, type SendOptions } from "pg-boss";
import type { QueueName } from "@/worker/jobs/types";

declare global {
  // eslint-disable-next-line no-var
  var __pgBossApp: PgBoss | undefined;
  // eslint-disable-next-line no-var
  var __pgBossQueues: Set<string> | undefined;
}

/** Send-only pg-boss instance for the Next.js process (the worker has its own). */
async function getBoss(): Promise<PgBoss> {
  if (global.__pgBossApp) return global.__pgBossApp;
  const boss = new PgBoss({ connectionString: process.env.DATABASE_URL });
  boss.on("error", (err) => console.error("[pg-boss:app]", err));
  await boss.start();
  global.__pgBossApp = boss;
  return boss;
}

/** Enqueue a job, creating the queue if the worker hasn't registered it yet. */
export async function enqueue(
  queue: QueueName,
  data: object,
  options?: SendOptions,
): Promise<string | null> {
  const boss = await getBoss();
  const created = (global.__pgBossQueues ??= new Set());
  if (!created.has(queue)) {
    await boss.createQueue(queue, { retryLimit: 3, retryDelay: 30, retryBackoff: true });
    created.add(queue);
  }
  return boss.send(queue, data, options ?? {});
}
