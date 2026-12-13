import { db } from "../db";

/** Fixed-window counter in Postgres, so it holds across serverless instances. */
export async function allow(key: string, limit: number, windowSeconds: number): Promise<boolean> {
  const r = await (await db()).query(
    `insert into rate_limits (key, window_start, count)
     values ($1, to_timestamp(floor(extract(epoch from now()) / $2) * $2), 1)
     on conflict (key, window_start) do update set count = rate_limits.count + 1
     returning count`,
    [key, windowSeconds],
  );
  return r.rows[0].count <= limit;
}
