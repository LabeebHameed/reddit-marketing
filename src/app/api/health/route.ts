import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { getSetting } from "@/lib/settings";

export async function GET() {
  try {
    await db.execute(sql`select 1`);
    const heartbeat = await getSetting("worker_heartbeat");
    const workerAgeMs = heartbeat ? Date.now() - new Date(heartbeat.at).getTime() : null;
    return NextResponse.json({
      ok: true,
      db: true,
      workerAlive: workerAgeMs !== null && workerAgeMs < 180_000,
      workerLastBeat: heartbeat?.at ?? null,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "unknown" },
      { status: 500 },
    );
  }
}
