import { Pool, type PoolClient } from "pg";
import { SCHEMA } from "./schema";

export type Db = Pick<PoolClient, "query">;

const globalForPool = globalThis as unknown as { __ptPool?: Pool; __ptSchema?: Promise<void> };

function pool(): Pool {
  if (!globalForPool.__ptPool) {
    const url = process.env.DATABASE_URL ?? "postgres://localhost:5432/paidthread";
    const local = /localhost|127\.0\.0\.1/.test(url);
    globalForPool.__ptPool = new Pool({
      connectionString: url,
      ssl: local ? undefined : true,
      max: local ? 10 : 3,
      idleTimeoutMillis: 10_000,
    });
  }
  return globalForPool.__ptPool;
}

async function ensureSchema(): Promise<void> {
  globalForPool.__ptSchema ??= (async () => {
    const client = await pool().connect();
    try {
      // The lock ends with the transaction. A session lock can outlive us behind a pooler (Neon runs the
      // unlock on another connection), and then every new instance waits for it forever.
      await client.query("begin");
      await client.query("select pg_advisory_xact_lock(727275)");
      await client.query(SCHEMA);
      await client.query("commit");
    } catch (err) {
      await client.query("rollback").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  })().catch((err) => {
    globalForPool.__ptSchema = undefined;
    throw err;
  });
  return globalForPool.__ptSchema;
}

export async function db(): Promise<Pool> {
  await ensureSchema();
  return pool();
}

export async function tx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await (await db()).connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function closeDb(): Promise<void> {
  await globalForPool.__ptPool?.end();
  globalForPool.__ptPool = undefined;
  globalForPool.__ptSchema = undefined;
}
