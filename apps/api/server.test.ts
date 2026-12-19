import { createWorkspace } from "./onboarding.ts";
import { it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { scoped, read, save, type Query } from "./postgres.ts";
import { server } from "./server.ts";
const day = "2026-12-18";
const empty = { vehicles: [], orders: [], runs: [], off: [], serial: 0, next: 1 };
it("relational roundtrip, row policies, cross-company denial, role checks and rollback", async () => {
  const db = new PGlite();
  try {
    await db.exec(readFileSync("supabase/migrations/202612180001_dispatch.sql", "utf8"));
    await db.exec(readFileSync("supabase/migrations/20261219000100_pilot_proofs.sql", "utf8"));
    const a = { org: crypto.randomUUID(), user: crypto.randomUUID() },
      b = { org: crypto.randomUUID(), user: crypto.randomUUID() };
    for (const who of [a, b]) {
      await db.query("insert into runwise.organisations values($1,'company')", [who.org]);
      await db.query("insert into runwise.memberships values($1,$2,'dispatcher')", [
        who.org,
        who.user,
      ]);
    }
    const tx = <T>(who: typeof a, fn: (q: Query) => Promise<T>, write = true) =>
      db.transaction((t) => {
        const q: Query = (s, v) => t.query(s, v);
        return scoped(q, who, write, () => fn(q));
      });
    const founder = crypto.randomUUID();
    const create = (input: unknown) =>
      db.transaction((t) => createWorkspace((s, v) => t.query(s, v), founder, input));
    await expect(create({ name: "Test", role: "owner" })).rejects.toThrow();
    const workspace = await create({ name: "  Example Freight  " });
    expect(workspace.name).toBe("Example Freight");
    expect(
      (
        await db.query("select role from runwise.memberships where org=$1 and user_id=$2", [
          workspace.org,
          founder,
        ])
      ).rows,
    ).toEqual([{ role: "owner" }]);
    await expect(create({ name: "Duplicate" })).rejects.toThrow("Already a member");
    const data = {
      ...empty,
      vehicles: [{ id: "HR1", driver: "A", cap: 14 }],
      drivers: ["A"],
      trailers: [],
      orders: [
        {
          id: "CN1",
          name: "B",
          sub: "Wacol",
          addr: "Street",
          kind: "Delivery" as const,
          phone: "1",
          person: "A",
          items: [{ type: "PLT", q: 1, l: 1, w: 1, h: 1, kg: 1 }],
        },
      ],
      runs: [{ id: 1, v: "HR1", start: 480, pub: true, ids: ["CN1"] }],
    };
    expect(await tx(a, (q) => save(q, a, day, 0, data))).toBe(1);
    expect(await tx(a, (q) => save(q, a, day, 0, data))).toBeNull();
    expect((await tx(a, (q) => read(q, a.org, day))).data).toEqual(data);
    expect((await tx(b, (q) => q("select * from runwise.days"))).rows).toHaveLength(0);
    await expect(
      tx(b, (q) => q("insert into runwise.depots values($1,'{}')", [a.org])),
    ).rejects.toThrow();
    await expect(tx({ ...a, user: b.user }, (q) => read(q, a.org, day))).rejects.toThrow(
      "Access denied",
    );
    await expect(
      tx(a, (q) => save(q, a, day, 1, { ...data, orders: [{ ...data.orders[0], pj: true }] })),
    ).rejects.toThrow("Invalid publication");
    await expect(
      tx(a, async (q) => {
        await save(q, a, day, 1, data);
        throw Error("rollback");
      }),
    ).rejects.toThrow("rollback");
    await expect(
      tx(a, (q) => save(q, a, day, 1, { ...data, runs: [{ ...data.runs[0], ids: ["missing"] }] })),
    ).rejects.toThrow();
    expect((await tx(a, (q) => read(q, a.org, day))).revision).toBe(1);
    await tx(a, (q) =>
      q("insert into runwise.delivery_proofs values($1,$2,'CN1','{}')", [a.org, day]),
    );
    expect((await tx(b, (q) => q("select * from runwise.delivery_proofs"))).rows).toHaveLength(0);
    await expect(tx(a, (q) => q("delete from runwise.delivery_proofs"))).rejects.toThrow();
    await db.exec("update runwise.memberships set role='driver'");
    await expect(tx(a, (q) => read(q, a.org, day), false)).rejects.toThrow("Access denied");
    await db.exec("update runwise.memberships set role='viewer'");
    await expect(tx(a, (q) => save(q, a, day, 1, data))).rejects.toThrow("Access denied");
    expect((await tx(a, (q) => read(q, a.org, day), false)).data).toEqual(data);
  } finally {
    await db.close();
  }
}, 30000);
it("rejects invalid day, missing contacts, foreign origins and stale updates", async () => {
  const origin = "http://localhost",
    api = server(origin, ":memory:", "sqlite");
  const put = (data: unknown, from = origin) =>
    api.inject({
      url: "/api/days/" + day,
      method: "PUT",
      headers: { origin: from, host: "localhost" },
      payload: { revision: 0, data },
    });
  try {
    expect((await put(empty, "http://other")).statusCode).toBe(403);
    expect(
      (await put({ ...empty, runs: [{ id: 1, v: "Missing", start: 470, ids: [] }] })).statusCode,
    ).toBe(422);
    expect(
      (
        await put({
          ...empty,
          orders: [
            {
              id: "X",
              kind: "Pickup",
              name: "A",
              addr: "A",
              sub: "A",
              items: [{ type: "PLT", q: 1, kg: 1, w: 1, h: 1, l: 1 }],
            },
          ],
        })
      ).statusCode,
    ).toBe(422);
    expect((await put(empty)).statusCode).toBe(200);
    expect((await put(empty)).statusCode).toBe(409);
  } finally {
    await api.close();
  }
});
