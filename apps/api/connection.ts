import { Pool } from "pg";
import type { Query } from "./postgres.ts";
export function connect(url: string) {
  if (!url) throw Error("Set DATABASE_URL");
  const parsed = new URL(url);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  for (const k of ["sslmode", "ssl", "sslkey", "sslcert", "sslrootcert"])
    parsed.searchParams.delete(k);
  const pool = new Pool({
    connectionString: parsed.toString(),
    ssl: local ? undefined : { rejectUnauthorized: true },
    max: 5,
    connectionTimeoutMillis: 8000,
  });
  return {
    close: () => pool.end(),
    async transaction<T>(fn: (q: Query) => Promise<T>) {
      const c = await pool.connect();
      try {
        await c.query("begin");
        const result = await fn((sql, args) => c.query(sql, args));
        await c.query("commit");
        return result;
      } catch (e) {
        await c.query("rollback");
        throw e;
      } finally {
        c.release();
      }
    },
  };
}
