import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { migrate } from "drizzle-orm/neon-http/migrator";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL required");

const sql = neon(connectionString);
const db = drizzle(sql);

await migrate(db, { migrationsFolder: "/home/user/reddit-marketing/drizzle" });
console.log("MIGRATION_OK");
