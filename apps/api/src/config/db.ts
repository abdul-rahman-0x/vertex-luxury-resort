import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../db/schema";
import { env } from "./env";

export const pool = new Pool({
    connectionString: env.DATABASE_URL,
    max: 20,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
});

pool.on("error", (err) => {
    console.error("[postgres] Unexpected pool error:", err.message);
});

export const db = drizzle(pool, { schema });

export async function closeDb(): Promise<void> {
    await pool.end();
}
