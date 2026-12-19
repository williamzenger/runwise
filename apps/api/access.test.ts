import { it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { team } from "./team.ts";
import { visibleDay, restorePrivateFields } from "./access.ts";
import type { Plan } from "../../packages/validation/day.ts";
import type { Query } from "./postgres.ts";
it("limits member changes to the requesting organisation and protects owner and manager roles", async () => {
  const db = new PGlite();
  try {
    await db.exec(readFileSync("supabase/migrations/202612180001_dispatch.sql", "utf8"));
    await db.exec(
      "create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamp,deleted_at timestamp)",
    );
    const org = crypto.randomUUID(),
      other = crypto.randomUUID(),
      user = crypto.randomUUID(),
      id = crypto.randomUUID(),
      staff = crypto.randomUUID();
    const owner = { org, user },
      manager = { org, user: id };
    for (const o of [org, other])
      await db.query("insert into runwise.organisations(id,name) values($1,'Company')", [o]);
    for (const [key, email] of [
      [user, "owner"],
      [id, "manager"],
      [staff, "staff"],
    ])
      await db.query("insert into auth.users values($1,$2,now(),null)", [
        key,
        email + "@example.com",
      ]);
    await db.query("insert into runwise.memberships values($1,$2,'owner'),($3,$4,'owner')", [
      org,
      user,
      other,
      id,
    ]);
    const q: Query = (s, v) => db.query(s, v);
    await expect(team(q, { org: other, user })).rejects.toThrow();
    expect(
      await team(q, owner, { action: "add", email: "manager@example.com", role: "manager" }),
    ).toHaveLength(2);
    await expect(team(q, manager, { action: "remove", id: user })).rejects.toThrow();
    await expect(team(q, owner, { action: "remove", id: user })).rejects.toThrow();
    await team(q, manager, { action: "add", email: "staff@example.com", role: "dispatcher" });
    await expect(team(q, { org, user: staff })).rejects.toThrow();
    await expect(
      team(q, manager, { action: "update", role: "manager", id: staff }),
    ).rejects.toThrow();
    await team(q, manager, { action: "update", role: "viewer", id: staff });
    expect(await team(q, manager, { action: "remove", id: staff })).toHaveLength(2);
  } finally {
    await db.close();
  }
}, 30000);
it("redacts driver profiles and prevents a dispatcher from replacing them", () => {
  const plan = {
    orders: [{ id: "A", phone: "secret", addr: "private" }],
    runs: [],
    staff: [{ name: "private" }],
    shifts: [],
  } as unknown as Plan;
  const visible = visibleDay(plan, "dispatcher") as Plan;
  expect(visible.staff).toBeUndefined();
  expect(JSON.stringify(visibleDay(plan, "viewer"))).not.toMatch(/secret|private/);
  expect(() => restorePrivateFields(plan, plan, "dispatcher")).toThrow();
  restorePrivateFields(visible, plan, "dispatcher");
  expect(visible.staff).toEqual(plan.staff);
});
