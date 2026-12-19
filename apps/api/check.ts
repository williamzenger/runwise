// No credentials, URLs, query results or exception messages in diagnostic output.
import { z } from "zod";
import { connect } from "./connection.ts";
const env = process.env;
const url = z.url().parse(env.SUPABASE_URL);
const host = new URL(url).hostname;
const key = env.SUPABASE_PUBLISHABLE_KEY;
if (!/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(url) || !key?.startsWith("sb_publishable_"))
  throw Error("Check SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY");
try {
  const response = await fetch(new URL("/auth/v1/settings", url), {
    headers: { apikey: key },
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  console.log("Auth settings HTTP", response.status);
  if (!response.ok) process.exitCode = 1;
} catch {
  console.error("Auth unavailable");
  process.exitCode = 1;
}
if (!z.uuid().safeParse(env.IMPORT_ORG_ID).success)
  console.log("IMPORT_ORG_ID missing or invalid (only needed for import)");
try {
  const raw = env.DATABASE_URL || "";
  const dburl = new URL(raw);
  const direct = dburl.hostname === "db." + host;
  const pool =
    dburl.hostname.endsWith(".pooler.supabase.com") &&
    dburl.username === "postgres." + host.split(".")[0];
  if (
    !["postgresql:", "postgres:"].includes(dburl.protocol) ||
    !dburl.password ||
    (!direct && !pool) ||
    dburl.port !== "5432"
  )
    throw Error();
  const db = connect(raw);
  try {
    await db.transaction(async (q) => {
      await q("set transaction read only");
      const r = await q("select to_regclass('runwise.memberships') is not null as ready");
      console.log("Database connected. Membership table present", r.rows[0].ready);
      if (z.uuid().safeParse(env.IMPORT_OWNER_ID).success) {
        const users = await q("select exists(select 1 from auth.users where id=$1) as found", [
          env.IMPORT_OWNER_ID,
        ]);
        console.log("Owner account present", users.rows[0].found);
        if (r.rows[0].ready && z.uuid().safeParse(env.IMPORT_ORG_ID).success) {
          const result = await q(
            "select exists(select 1 from runwise.memberships where org=$1 and user_id=$2 and role='owner') as linked",
            [env.IMPORT_ORG_ID, env.IMPORT_OWNER_ID],
          );
          console.log("Owner membership", result.rows[0].linked);
        }
      }
    });
  } finally {
    await db.close();
  }
} catch (e) {
  const code = (e as { code?: string }).code;
  console.error(
    "Database check failed",
    code && /^[A-Z0-9_]{3,50}$/.test(code) ? code : "Check DATABASE_URL",
  );
  if (["ENOTFOUND", "EHOSTUNREACH", "ENETUNREACH"].includes(code || ""))
    console.error("Check network access or use the project's Session pooler on port 5432.");
  process.exitCode = 1;
}
