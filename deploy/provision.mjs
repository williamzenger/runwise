// One-time bootstrap from a trusted operator workstation. Never include in the container.
import { connect } from "../apps/api/connection.ts";
import { hosting } from "../apps/api/hosting.ts";
import { z } from "zod";
import { randomBytes } from "node:crypto";
import { writeFileSync, mkdirSync } from "node:fs";
import assert from "node:assert/strict";

const org = z.uuid().parse(process.env.IMPORT_ORG_ID);
const owner = z.uuid().parse(process.env.IMPORT_OWNER_ID);
const origin = process.env.PILOT_ORIGIN;
const login = "runwise_pilot";
const url = new URL(process.env.DATABASE_URL);
const project = new URL(process.env.SUPABASE_URL).hostname.split(".")[0];
assert.equal(url.username, "postgres." + project);
assert.equal(url.hostname, "aws-1-ap-southeast-2.pooler.supabase.com");
const password = randomBytes(36).toString("hex");
const db = connect(url.href);
url.username = login + "." + project;
url.password = password;
const config = {
  APP_ORIGIN: origin,
  RUNWISE_PILOT_ORG: org,
  SUPABASE_URL: process.env.SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY: z
    .string()
    .regex(/^sb_publishable_[\w-]+$/)
    .parse(process.env.SUPABASE_PUBLISHABLE_KEY),
  DATABASE_URL: url.href,
};
hosting(
  { ...config, RUNWISE_MODE: "supabase", RUNWISE_DEPLOYMENT: "pilot", RUNWISE_GEO_DIR: "/geo" },
  false,
);
mkdirSync(".local", { recursive: true, mode: 0o700 });
try {
  await db.transaction(async (q) => {
    assert.equal(
      (
        await q("select 1 from runwise.memberships where org=$1 and user_id=$2 and role='owner'", [
          org,
          owner,
        ])
      ).rows.length,
      1,
    );
    assert.equal((await q("select 1 from pg_roles where rolname=$1", [login])).rows.length, 0);
    await q(
      "create role runwise_pilot login noinherit nosuperuser nocreatedb nocreaterole nobypassrls connection limit 10",
    );
    await q("select set_config('runwise.bootstrap_password',$1,true)", [password]);
    await q(
      "do $$ begin execute format('alter role runwise_pilot password %L',current_setting('runwise.bootstrap_password')); end $$",
    );
    await q("grant runwise_api to runwise_pilot");
    await q("grant usage on schema runwise to runwise_pilot");
    await q("grant select,insert,update(role),delete on runwise.memberships to runwise_pilot");
    await q("grant select,update(complete) on runwise.organisations to runwise_pilot");
    await q(
      `create policy pilot_directory_scope on runwise.memberships for select to runwise_pilot using (org='${org}'::uuid)`,
    );
    await q(
      `create policy pilot_manage_scope on runwise.memberships for all to runwise_pilot using (org='${org}'::uuid and role<>'owner') with check (org='${org}'::uuid and role<>'owner')`,
    );
    await q(
      `create policy pilot_lock_company on runwise.organisations for update to runwise_pilot using (id='${org}'::uuid) with check(false)`,
    );
    await q(
      `create policy pilot_company_scope on runwise.organisations for select to runwise_pilot using (id='${org}'::uuid)`,
    );
    await q(
      "create view runwise.pilot_directory with (security_barrier=true) as select id,email,email_confirmed_at,deleted_at from auth.users where email_confirmed_at is not null and deleted_at is null",
    );
    await q("revoke all on runwise.pilot_directory from public,anon,authenticated");
    await q("grant select on runwise.pilot_directory to runwise_pilot");
    writeFileSync(
      ".local/pilot.env",
      Object.entries(config)
        .map(([k, v]) => k + "=" + v + "\n")
        .join(""),
      { flag: "wx", mode: 0o600 },
    );
  });
  console.log("Pilot login provisioned");
} catch (e) {
  console.error("Provisioning stopped", e.code, e.routine);
  process.exitCode = 1;
} finally {
  await db.close();
}
