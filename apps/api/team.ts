import { z } from "zod";
import { denied, type Identity, type Query } from "./postgres.ts";
const role = z.enum(["manager", "dispatcher", "viewer"]);
const change = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), email: z.email().max(254), role }).strict(),
  z.object({ action: z.literal("update"), id: z.uuid(), role }).strict(),
  z.object({ action: z.literal("remove"), id: z.uuid() }).strict(),
]);
export async function team(q: Query, who: Identity, input?: unknown) {
  const { org, user } = who;
  if (input !== undefined)
    await q("select id from runwise.organisations where id=$1 for update", [org]);
  const actor = (
    await q("select role from runwise.memberships where org=$1 and user_id=$2 for share", [
      org,
      user,
    ])
  ).rows[0]?.role;
  if (actor !== "owner" && actor !== "manager") throw denied();
  if (input !== undefined) {
    const op = change.parse(input);
    const id =
      op.action === "add"
        ? (
            await q(
              "select id from auth.users where lower(email)=lower($1) and email_confirmed_at is not null and deleted_at is null",
              [op.email],
            )
          ).rows[0]?.id
        : op.id;
    if (!id) throw Object.assign(Error("Verified account required"), { statusCode: 404 });
    const current = (
      await q("select role from runwise.memberships where org=$1 and user_id=$2 for update", [
        org,
        id,
      ])
    ).rows[0]?.role;
    if (
      id === user ||
      current === "owner" ||
      current === "driver" ||
      (actor === "manager" && (current === "manager" || ("role" in op && op.role === "manager")))
    )
      throw denied();
    if (op.action === "add") {
      if (current) throw Object.assign(Error("Existing membership"), { statusCode: 409 });
      await q("insert into runwise.memberships(org,user_id,role) values($1,$2,$3)", [
        org,
        id,
        op.role,
      ]);
    } else {
      if (!current) throw denied();
      if (op.action === "remove")
        await q("delete from runwise.memberships where org=$1 and user_id=$2", [org, id]);
      else
        await q("update runwise.memberships set role=$3 where org=$1 and user_id=$2", [
          org,
          id,
          op.role,
        ]);
    }
  }
  return (
    await q(
      "select m.user_id as id,u.email,m.role,m.user_id=$2 as self from runwise.memberships m join auth.users u on u.id=m.user_id where m.org=$1 and m.role <> 'driver' order by u.email",
      [org, user],
    )
  ).rows;
}
