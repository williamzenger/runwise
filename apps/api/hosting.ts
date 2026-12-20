import { createHash } from "node:crypto";
import { z } from "zod";
import { DatabaseSync } from "node:sqlite";
import { isAbsolute, join } from "node:path";
import type { Db } from "./postgres.ts";

export function hosting(env: NodeJS.ProcessEnv, dev: boolean) {
  const port = z.coerce
    .number()
    .int()
    .min(1)
    .max(65535)
    .parse(env.PORT ?? 8766);
  const host = "127.0.0.1";
  const local = "http://" + host + ":" + port;
  if (env.RUNWISE_DEPLOYMENT === "pilot") {
    if (dev || env.RUNWISE_MODE !== "supabase")
      throw Error("Pilot requires the built portal and Supabase");
    const origin = env.APP_ORIGIN || "";
    if (!/^https:\/\/[a-z\d.-]+$/.test(origin) || new URL(origin).origin !== origin)
      throw Error("Set APP_ORIGIN to the canonical HTTPS origin");
    if (!env.RUNWISE_GEO_DIR || !isAbsolute(env.RUNWISE_GEO_DIR))
      throw Error("Set an absolute RUNWISE_GEO_DIR");
    const project = env.SUPABASE_URL || "";
    if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(project))
      throw Error("Invalid Supabase project URL");
    const ref = new URL(project).hostname.split(".")[0];
    let db: URL;
    try {
      db = new URL(env.DATABASE_URL || "");
    } catch {
      throw Error("Invalid database configuration");
    }
    if (
      !["postgresql:", "postgres:"].includes(db.protocol) ||
      !db.password ||
      db.port !== "5432" ||
      !(
        db.hostname === "db." + ref + ".supabase.co" ||
        (/^aws-\d+-ap-southeast-2\.pooler\.supabase\.com$/.test(db.hostname) &&
          db.username.endsWith("." + ref))
      )
    )
      throw Error("Check Sydney database and Supabase project pairing");
    const pilotOrg = z.uuid().parse(env.RUNWISE_PILOT_ORG);
    return {
      origin,
      port,
      host: env.RUNWISE_CONTAINER === "1" ? "0.0.0.0" : host,
      pilotOrg,
    };
  }
  if (env.RUNWISE_DEPLOYMENT || (env.APP_ORIGIN && env.APP_ORIGIN !== local))
    throw Error("Use RUNWISE_DEPLOYMENT=pilot for HTTPS hosting");
  if (env.RUNWISE_MODE === "supabase") {
    const ref = env.RUNWISE_DEV_PROJECT || "";
    if (!/^[a-z0-9]{20}$/.test(ref) || env.SUPABASE_URL !== "https://" + ref + ".supabase.co")
      throw Error("Set RUNWISE_DEV_PROJECT to a separate development project");
    // Never connect the local portal to the Sydney pilot, even if .env was copied.
    if (
      createHash("sha256").update(env.SUPABASE_URL).digest("hex") ===
      "64489c3a5377f8c56e95da75e88d6bff83b2d4c0ba9e0ad0d84443784f1da561"
    )
      throw Error("Production project blocked in local mode");
    let db: URL;
    try {
      db = new URL(env.DATABASE_URL || "");
    } catch {
      throw Error("Invalid development database URL");
    }
    if (
      !["postgres:", "postgresql:"].includes(db.protocol) ||
      db.search ||
      db.hash ||
      !(
        db.hostname === "db." + ref + ".supabase.co" ||
        (db.hostname.endsWith(".pooler.supabase.com") && db.username.endsWith("." + ref))
      )
    )
      throw Error("Development database must match RUNWISE_DEV_PROJECT");
  }
  return { origin: local, port, host, pilotOrg: undefined };
}

export function verifyIndexes(dir: string) {
  for (const [file, tables] of Object.entries({
    addresses: ["streets"],
    business: ["business"],
    map: ["tiles"],
    roads: ["ways", "tiles", "signals", "turns", "places"],
  })) {
    const db = new DatabaseSync(join(dir, file + ".sqlite"), {
      readOnly: true,
    });
    try {
      for (const table of tables) {
        if (!db.prepare("SELECT 1 FROM " + table + " LIMIT 1").get())
          throw Error("Incomplete geographic index: " + file + "/" + table);
      }
    } finally {
      db.close();
    }
  }
}

export async function verifyPilot(db: Db, org: string) {
  await db.transaction(async (q) => {
    await q("set transaction read only");
    await q("set local statement_timeout='5s'");
    const result = await q(
      `select exists(select 1 from runwise.memberships where org=$1 and role='owner') as owner,
      (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
       where n.nspname='runwise' and c.relrowsecurity and c.relname in ('days','delivery_proofs','consignments','runs','customers')) as protected`,
      [org],
    );
    if (!result.rows[0]?.owner || Number(result.rows[0].protected) !== 5)
      throw Error("Pilot organisation or schema unavailable");
    await q("set local role runwise_api");
    await q("select set_config('runwise.org',$1,true)", [org]);
    await q("select evidence from runwise.delivery_proofs where org=$1 limit 0", [org]);
  });
}
