import { z } from "zod";
import type { Query } from "./postgres.ts";

export const Organisation = z
  .object({
    name: z
      .string()
      .trim()
      .min(2)
      .max(100)
      .regex(/^[^<>\p{Cc}]+$/u),
  })
  .strict();

// Caller supplies only a verified Supabase user, never an ID from the request body.
export async function createWorkspace(q: Query, user: string, input: unknown) {
  const { name } = Organisation.parse(input);
  await q("select pg_advisory_xact_lock(hashtext($1))", [user]);
  const memberships = await q("select 1 from runwise.memberships where user_id=$1 limit 1", [user]);
  if (memberships.rows.length) throw Object.assign(Error("Already a member"), { statusCode: 409 });
  const org = crypto.randomUUID();
  await q("insert into runwise.organisations(id,name) values ($1,$2)", [org, name]);
  await q("insert into runwise.memberships(org,user_id,role) values ($1,$2,'owner')", [org, user]);
  return { org, name, role: "owner" };
}
