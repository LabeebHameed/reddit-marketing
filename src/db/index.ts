import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

declare global {
  // eslint-disable-next-line no-var
  var __dbPool: Pool | undefined;
}

// Reuse the pool across Next.js hot reloads / route invocations.
const pool =
  global.__dbPool ??
  new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 10,
  });
global.__dbPool = pool;

export const db = drizzle(pool, { schema });
export { pool };
export * as tables from "./schema";
