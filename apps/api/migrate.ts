import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { ok } from "node:assert";
import { isDeepStrictEqual } from "node:util";
import { Day } from "../../packages/validation/day.ts";
import { read, save, scoped, type Query } from "./postgres.ts";
import { connect } from "./connection.ts";
import { z } from "zod";
const apply = process.argv.includes("--apply");
const who = {
  org: apply ? z.uuid().parse(process.env.IMPORT_ORG_ID) : crypto.randomUUID(),
  user: apply ? z.uuid().parse(process.env.IMPORT_OWNER_ID) : crypto.randomUUID(),
};
const source = new DatabaseSync(process.env.RUNWISE_DB || ".local/dispatch.sqlite", {
  readOnly: true,
});
source.exec("begin");
const rows = source
  .prepare("select day,revision,payload from days where day glob '????-??-??' order by day")
  .all();
const defaults = source.prepare("select payload from settings where id=1").get();
const done = source.prepare("select complete from onboarding where id=1").get();
const profiles = source
  .prepare("select payload from customers where depot=1 order by site")
  .all()
  .map((x) => JSON.parse(String(x.payload)));
const proofs = source
  .prepare("select 1 from sqlite_master where type='table' and name='delivery_proofs'")
  .get()
  ? source.prepare("select * from delivery_proofs").all()
  : [];
source.close();
async function migrate(q: Query) {
  if (apply)
    ok(
      (
        await q("select 1 from runwise.memberships where org=$1 and user_id=$2 and role='owner'", [
          who.org,
          who.user,
        ])
      ).rows.length,
      "Owner mismatch",
    );
  await scoped(q, who, true, async () => {
    await q("select id from runwise.organisations where id=$1 for update", [who.org]);
    for (const t of ["days", "customers", "depots", "audit_logs", "delivery_proofs"])
      ok(
        !(await q("select 1 from runwise." + t + " where org=$1 limit 1", [who.org])).rows.length,
        "Import requires an empty organisation",
      );
    for (const row of rows) {
      const data = JSON.parse(String(row.payload));
      Day.parse(data);
      await save(q, who, String(row.day), 0, { ...data, customers: [] }, Number(row.revision));
    }
    for (const p of proofs) {
      const result = await q(
        "insert into runwise.delivery_proofs values($1,$2,$3,$4) returning evidence",
        [who.org, p.day, p.connote, p.evidence],
      );
      ok(
        isDeepStrictEqual(result.rows[0].evidence, JSON.parse(String(p.evidence))),
        "Proof mismatch",
      );
    }
    if (defaults)
      await q(
        "insert into runwise.depots values($1,$2) on conflict(org) do update set config=excluded.config",
        [who.org, defaults.payload],
      );
    for (const c of profiles)
      await q("insert into runwise.customers values($1,$2,$3)", [who.org, c.key, c]);
    if (done?.complete)
      await q("update runwise.organisations set complete=true where id=$1", [who.org]);
    for (const row of rows) {
      const expected = JSON.parse(String(row.payload));
      expected.drivers ??= [];
      expected.trailers ??= [];
      if (profiles.length) expected.customers = profiles;
      else delete expected.customers;
      const actual = await read(q, who.org, String(row.day));
      // SQLite and hosted PostgreSQL can collate site keys differently.
      // Compare profiles by key. Preserve all operational sequence ordering.
      if (profiles.length) {
        const bySite = (a: { key: string }, b: { key: string }) =>
          a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
        expected.customers = [...profiles].sort(bySite);
        actual.data.customers?.sort(bySite);
      }
      ok(isDeepStrictEqual(actual.data, expected), "Migration mismatch for " + row.day);
      ok(actual.revision === Number(row.revision), "Revision mismatch for " + row.day);
    }
  });
}
if (apply) {
  const db = connect(process.env.DATABASE_URL || "");
  try {
    await db.transaction(migrate);
  } finally {
    await db.close();
  }
} else {
  const db = new PGlite();
  await db.exec(readFileSync("supabase/migrations/202612180001_dispatch.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/20261219000100_pilot_proofs.sql", "utf8"));
  await db.query("insert into runwise.organisations values($1,'Test')", [who.org]);
  await db.query("insert into runwise.memberships values($1,$2,'owner')", [who.org, who.user]);
  try {
    await db.transaction((tx) => migrate((sql, args) => tx.query(sql, args)));
  } finally {
    await db.close();
  }
}
console.log(
  apply ? "Imported" : "Verified in memory",
  rows.length,
  "planning days,",
  profiles.length,
  "customer sites",
);
