import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { env } from "@/server/env";
import * as schema from "@/server/db/schema";

const client = postgres(env.DATABASE_URL, {
  max: 1,
  prepare: true,
});

export const db = drizzle(client, { schema });

export async function closeDatabase(): Promise<void> {
  await client.end();
}
