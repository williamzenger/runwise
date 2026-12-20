import { guardEvents } from "./pilot.ts";
import { restorePrivateFields } from "./access.ts";
import { validatePublication } from "../../packages/validation/publish.ts";
import { defaults as rosterDefaults } from "../../src/roster.js";
import { requireContacts, type Plan } from "../../packages/validation/day.ts";
import { isDeepStrictEqual } from "node:util";
export type Query = (sql: string, values?: unknown[]) => Promise<{ rows: Record<string, any>[] }>;
export interface Db {
  transaction<T>(fn: (q: Query) => Promise<T>): Promise<T>;
}
export type Identity = { org: string; user: string };
export const denied = () => Object.assign(new Error("Access denied"), { statusCode: 403 });
// Pilot RLS permits reading but never updating the owner. PostgreSQL applies
// UPDATE policies to FOR SHARE too. Only mutable memberships need a row lock.
export async function memberRole(q: Query, who: Identity) {
  return (
    await q(
      `select coalesce(
  (select role from runwise.memberships where org=$1 and user_id=$2 for share),
  (select role from runwise.memberships where org=$1 and user_id=$2 and role='owner')
 ) as role`,
      [who.org, who.user],
    )
  ).rows[0]?.role;
}
export async function scoped<T>(
  q: Query,
  who: Identity,
  write: boolean,
  fn: (role: string) => Promise<T>,
  driverEndpoint = false,
) {
  const role = await memberRole(q, who);
  if (
    !["owner", "manager", "dispatcher"].includes(role) &&
    !(driverEndpoint && role === "driver") &&
    !(role === "viewer" && !write)
  )
    throw denied();
  await q("set local role runwise_api");
  await q("select set_config('runwise.org',$1,true)", [who.org]);
  return fn(role);
}
export async function read(q: Query, org: string, day: string) {
  const args = [org, day];
  const list = async (sql: string, params: unknown[] = args) => (await q(sql, params)).rows;
  const dates = (
    await list("select day from runwise.days where org=$1 order by day desc", [org])
  ).map((x) => x.day);
  const [saved] = await list("select revision,metadata from runwise.days where org=$1 and day=$2");
  const setupComplete = (
    await list("select complete from runwise.organisations where id=$1", [org])
  )[0].complete;
  const data = saved?.metadata ?? {
    vehicles: [],
    ...(await list("select config from runwise.depots where org=$1", [org]))[0]?.config,
    orders: [],
    runs: [],
    off: [],
    serial: 0,
    next: 1,
  };
  if (saved) {
    for (const t of ["vehicles", "drivers", "trailers"])
      data[t] = (
        await list(
          "select details from runwise." + t + " where org=$1 and day=$2 order by position",
        )
      ).map((x) => x.details);
    data.orders = (
      await list(
        "select c.details,(select jsonb_agg(i.details order by position) from runwise.freight_items i where (i.org,i.day,i.connote)=(c.org,c.day,c.id)) items from runwise.consignments c where org=$1 and day=$2 order by position",
      )
    ).map((x) => ({ ...x.details, items: x.items }));
    data.runs = (
      await list(
        "select r.details,(select jsonb_agg(s.connote order by position) from runwise.run_stops s where (s.org,s.day,s.run_id)=(r.org,r.day,r.id)) ids from runwise.runs r where org=$1 and day=$2 order by position",
      )
    ).map((x) => ({ ...x.details, ids: x.ids ?? [] }));
  }
  const customers = (
    await list("select details from runwise.customers where org=$1 order by site", [org])
  ).map((x) => x.details);
  if (customers.length) data.customers = customers;
  return { revision: saved?.revision ?? 0, data: data as Plan, dates, setupComplete };
}
export async function save(
  q: Query,
  who: Identity,
  day: string,
  rev: number,
  data: Plan,
  importRevision?: number,
  role?: string,
) {
  const { org, user } = who;
  await q("select id from runwise.organisations where id=$1 for update", [org]);
  const old = await read(q, org, day);
  if (old.revision !== rev) return null;
  if (role) {
    guardEvents(old.data, data, true);
    restorePrivateFields(data, old.data, role);
  }
  if (!importRevision) {
    requireContacts(data, old.data);
    validatePublication(data, old.data);
  }
  const revision = importRevision ?? rev + 1;
  const { orders, runs, vehicles, drivers = [], trailers = [], customers = [], ...metadata } = data;
  const args = [org, day];
  // Each batch is parameterised and bounded below the PostgreSQL bind limit.
  async function insert(table: string, rows: unknown[][], suffix = "") {
    for (let start = 0; start < rows.length; start += 500) {
      const params: unknown[] = [];
      const values = rows
        .slice(start, start + 500)
        .map((row) => "(" + row.map((value) => "$" + params.push(value)).join(",") + ")");
      await q("insert into runwise." + table + " values " + values.join(",") + suffix, params);
    }
  }
  await q("delete from runwise.days where org=$1 and day=$2", args);
  await insert("days", [[...args, revision, metadata]]);
  await q("insert into runwise.audit_logs(org,day,revision,actor) values($1,$2,$3,$4)", [
    ...args,
    revision,
    user,
  ]);
  await insert(
    "vehicles",
    vehicles.map((v, i) => [...args, v.id, i, v]),
  );
  await insert(
    "drivers",
    drivers.map((d, i) => [...args, d, i, JSON.stringify(d)]),
  );
  await insert(
    "trailers",
    trailers.map((t, i) => [...args, t.id, i, t]),
  );
  await insert(
    "consignments",
    orders.map(({ items, ...o }, i) => [...args, o.id, i, o]),
  );
  await insert(
    "freight_items",
    orders.flatMap((o) => o.items.map((item, i) => [...args, o.id, i, item])),
  );
  await insert(
    "runs",
    runs.map(({ ids, ...r }, i) => [...args, r.id, i, r.v, r]),
  );
  await insert(
    "run_stops",
    runs.flatMap((r) => r.ids.map((id, i) => [...args, r.id, i, id])),
  );
  await insert(
    "run_revisions",
    runs.filter((r) => r.pub).map((r) => [...args, r.id, revision, r]),
  );
  await insert(
    "customers as existing",
    customers.map((c) => [org, c.key, c]),
    " on conflict(org,site) do update set details=excluded.details where excluded.details->>'updated' >= existing.details->>'updated'",
  );
  if (!isDeepStrictEqual(defaults(old.data), defaults(data)) || !old.dates.length)
    await q(
      "insert into runwise.depots values($1,$2) on conflict(org) do update set config=excluded.config",
      [org, defaults(data)],
    );
  if (runs.some((r) => r.pub))
    await q("update runwise.organisations set complete=true where id=$1", [org]);
  return revision;
}
function defaults(p: Plan) {
  return rosterDefaults({
    vehicles: p.vehicles,
    depot: p.depot,
    company: p.company,
    dispatcher: p.dispatcher,
    staff: p.staff,
    drivers: p.drivers,
    trailers: p.trailers,
  });
}
