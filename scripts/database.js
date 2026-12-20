import { defaults as rosterDefaults } from "../src/roster.js";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export function openStore(file) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const sql = new DatabaseSync(file);
  sql.exec(`PRAGMA busy_timeout=3000;
 CREATE TABLE IF NOT EXISTS customers(depot INTEGER,site TEXT,payload TEXT, PRIMARY KEY(depot,site));
 CREATE TABLE IF NOT EXISTS days(day TEXT PRIMARY KEY, revision INTEGER NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)), updated TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY, payload TEXT NOT NULL);
 CREATE VIEW IF NOT EXISTS freight AS SELECT day, json_extract(o.value,'$.id') connote, json_extract(o.value,'$.kind') task, json_extract(o.value,'$.sub') suburb, json_extract(o.value,'$.kg') kg, json_extract(o.value,'$.plt') pallet_spaces FROM days, json_each(payload,'$.orders') o;
 CREATE VIEW IF NOT EXISTS runs AS SELECT day, json_extract(r.value,'$.id') run_id, json_extract(r.value,'$.v') vehicle, json_extract(r.value,'$.start') start_minutes, json_extract(r.value,'$.publishedAt') published_at FROM days, json_each(payload,'$.runs') r;`);
  // Keep legacy secondary records untouched. Only ISO day keys belong to the main depot.
  sql.exec(`CREATE TABLE IF NOT EXISTS onboarding(id INTEGER PRIMARY KEY, complete INTEGER NOT NULL);
    INSERT OR IGNORE INTO onboarding SELECT 1, EXISTS(
      SELECT 1 FROM runs WHERE day GLOB '????-??-??' AND published_at IS NOT NULL
    ) WHERE NOT EXISTS (SELECT 1 FROM onboarding WHERE id=1)`);
  function prefix(id) {
    if (id !== 1) throw Error("Invalid depot");
    return "";
  }
  const read = (day, id = 1) => {
    const key = prefix(id) + day;
    const row = sql.prepare("SELECT revision,payload FROM days WHERE day=?").get(key);
    const settings = sql.prepare("SELECT payload FROM settings WHERE id=?").get(id);
    const profiles = sql
      .prepare("select payload from customers where depot=?")
      .all(id)
      .map((r) => JSON.parse(r.payload));
    const result = {
      revision: row?.revision ?? 0,
      data: row
        ? JSON.parse(row.payload)
        : {
            ...JSON.parse(settings?.payload ?? '{"vehicles":[]}'),
            orders: [],
            runs: [],
            off: [],
            serial: 0,
            next: 1,
          },
      dates: sql
        .prepare("SELECT substr(day,-10) day FROM days WHERE day GLOB ? ORDER BY day DESC")
        .all(prefix(id) + "????-??-??")
        .map((r) => r.day),
      setupComplete: !!sql.prepare("SELECT complete FROM onboarding WHERE id=1").get().complete,
    };
    if (profiles.length) result.data.customers = profiles;
    return result;
  };
  sql.exec(
    "CREATE TABLE IF NOT EXISTS delivery_proofs(day text,connote text,evidence text NOT NULL,PRIMARY KEY(day,connote))",
  );
  function proof(day, id) {
    const row = sql
      .prepare("select evidence from delivery_proofs where day=? and connote=?")
      .get(day, id);
    return row ? JSON.parse(row.evidence) : null;
  }
  function save(day, revision, data, id = 1, evidence = null) {
    const key = prefix(id) + day;
    if (
      !data ||
      !["vehicles", "orders", "runs", "off"].every((k) => Array.isArray(data[k])) ||
      !Number.isSafeInteger(data.next) ||
      !Number.isSafeInteger(data.serial)
    )
      throw Error("Invalid day");
    const ids = new Set(data.vehicles.map((v) => v.id)),
      orders = new Set(data.orders.map((o) => o.id)),
      assigned = data.runs.flatMap((r) => r.ids);
    if (
      ids.size !== data.vehicles.length ||
      orders.size !== data.orders.length ||
      !data.runs.every((r) => ids.has(r.v)) ||
      new Set(assigned).size !== assigned.length ||
      assigned.some((id) => !orders.has(id))
    )
      throw Error("Invalid assignments");
    sql.exec("BEGIN IMMEDIATE");
    try {
      const old = sql.prepare("SELECT revision,payload FROM days WHERE day=?").get(key);
      if ((old?.revision ?? 0) !== revision) {
        sql.exec("ROLLBACK");
        return null;
      }
      sql
        .prepare("INSERT OR REPLACE INTO days(day,revision,payload) VALUES(?,?,?)")
        .run(key, revision + 1, JSON.stringify(data));
      const upsert = sql.prepare(
        "INSERT INTO customers VALUES(?,?,?) ON CONFLICT(depot,site) DO UPDATE SET payload=excluded.payload WHERE json_extract(excluded.payload,'$.updated')>=json_extract(customers.payload,'$.updated')",
      );
      for (const c of data.customers || []) upsert.run(id, c.key, JSON.stringify(c));
      const config = (data) => JSON.stringify(rosterDefaults(data));
      const defaults = sql.prepare("SELECT payload FROM settings WHERE id=?").get(id);
      if (
        !defaults ||
        (old && config(JSON.parse(old.payload)) !== config(data)) ||
        (!old && config(JSON.parse(defaults.payload)) !== config(data))
      ) {
        sql.prepare("INSERT OR REPLACE INTO settings VALUES(?,?)").run(id, config(data));
      }
      if (data.runs.some((r) => r.pub)) sql.exec("UPDATE onboarding SET complete=1 WHERE id=1");
      if (evidence)
        sql
          .prepare("insert into delivery_proofs values(?,?,?)")
          .run(day, evidence.id, JSON.stringify(evidence));
      sql.exec("COMMIT");
      return revision + 1;
    } catch (e) {
      sql.exec("ROLLBACK");
      throw e;
    }
  }
  return { read, save, proof, close: () => sql.close() };
}
