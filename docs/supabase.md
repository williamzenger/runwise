# Development database handover

Local mode uses no Supabase credentials. The repository contains no secrets. Use a separate empty development project for integration. No business data is uploaded by npm run dev or npm run db:verify in SQLite mode.

## Offline rehearsal

Run `npm run db:verify` from the project root. It reads the primary depot in .local/dispatch.sqlite using a read-only connection and creates the schema in ephemeral PostgreSQL via PGlite. It compares the reassembled data and revision of every saved day. The script retains legacy missing contact details without inventing values. New bookings require both contacts. Secondary depot archives stay in SQLite.

Use `node scripts/backup.mjs` to create a verified snapshot. Supply the resulting file path to `node scripts/backup.mjs PATH` to restore to a fresh timestamped file. Set RUNWISE_DB to that absolute path in .env and restart to open it. Do not commit SQLite databases, .env or exported reports. Protect backup files separately.

## Read-only checks

Run `npm run db:check` to test Auth and PostgreSQL while keeping RUNWISE_MODE=sqlite. Use a percent-encoded password in DATABASE_URL. If direct IPv6 connections fail, select Session pooler on port 5432 in the project dashboard. Keep the username exactly as shown, including its project suffix. The secret key and JWKS URL are unused.

## Hosted integration

1. Keep RUNWISE_MODE=sqlite until ready. Create .env from .env.example without replacing an existing file. The default port is 8766. Keep DATABASE_URL on the server. Only the Supabase URL and a publishable key beginning with sb_publishable_ reach the client.
2. For a fresh project, review the migration files and run `supabase db push --dry-run`, then `supabase db push` against the intended linked project. This records the applied versions. Do not also paste the baseline into the SQL editor. It creates a private schema and a NOLOGIN role. The backend database account must be able to look up membership and SET LOCAL ROLE runwise_api. Keep the schema outside the Data API exposed schemas. A direct or session-mode database connection with a verified TLS certificate is required. Use NODE_EXTRA_CA_CERTS if the issuer requires its own CA.
3. First-time users can select **Create an account** in Supabase mode, confirm their email, sign in and choose **Create workspace**. This creates an organisation and owner membership in one transaction for the verified user. Existing members cannot self-provision another workspace. For a data import leave the workspace empty until the import completes. Import IDs are only needed by the migration tool.

   For manual provisioning instead, create an email/password development user in Supabase Auth. In the SQL editor create a test organisation and bind the user's UUID. Replace both example UUIDs. Use a different empty organisation for a later import.

```sql
begin;
insert into runwise.organisations(id,name)
values ('10000000-0000-4000-8000-000000000001','Development');
insert into runwise.memberships(org,user_id,role)
values ('10000000-0000-4000-8000-000000000001',
        '20000000-0000-4000-8000-000000000002','owner');
commit;
```

4. For local Supabase mode set RUNWISE_DEV_PROJECT to the 20-character reference of a separate development project. Use a matching database URL without query parameters. Local startup rejects the Sydney pilot. Configure SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, DATABASE_URL and RUNWISE_MODE=supabase. Restart the API. Sign in and verify company selection, save and reload with synthetic records. Test a second organisation. Driver accounts cannot access the dispatcher portal. Viewer writes are rejected by the server. For this alpha owner, manager and dispatcher can operate on the same planning data. Additional membership provisioning is administrative. The client has no invitation or billing flow.
5. The API verifies the token using Supabase Auth. It checks membership before setting the tenant context for the restricted role inside a transaction. This design requires trusted server credentials. Never give end users direct database access. If a company change is needed, sign out and back in.
6. Only after separate approval for data transfer, set IMPORT_ORG_ID and IMPORT_OWNER_ID for an empty company and run `npm run db:import`. The command writes data to the configured PostgreSQL server. It rejects nonempty targets and checks the imported snapshots before commit. A failure rolls back the transaction. Keep diagnostics private. The importer leaves the original SQLite file in place.
7. To return to local mode, set RUNWISE_MODE=sqlite and restart. Changes made in the cloud do not sync back. Preserve cloud data separately before switching. Hosted web deployment and cloud restore still require separate verification.

### Portal access and recovery

For the local cloud-backed server, allow `http://127.0.0.1:8767/Runwise.html?reset=1` in Supabase Authentication → URL Configuration → Redirect URLs. Use the corresponding trusted HTTPS origin for a hosted portal. The recovery email must use the Supabase confirmation URL. Test delivery using a dedicated test account.

A verified user with one portal membership opens it directly. Multiple memberships prompt for a selection unless this tab remembers one. Users with no memberships can ask their administrator to add their verified email and refresh the page.

**Users & permissions** appears for owners and operations managers. Owners manage non-owner portal accounts. Managers can manage dispatcher, driver and supervisor access. Removing membership leaves the user's Supabase account and other companies intact. The dispatcher role edits operations without private driver profiles. The supervisor role uses the existing viewer role and receives a limited read-only day summary. Link verified Driver accounts to driver records in Drivers → Profile. Follow the [pilot guide](pilot.md). SQLite remains a single-user tool.

## Existing database with no migration history

If the baseline was installed manually, compare `supabase migration list` with the target database and verify the actual schema, constraints, grants and policies against a fresh install. Only when the entire baseline is present and the remote version is absent, use `supabase migration repair 202612180001 --status applied --linked`. Verify with `supabase migration list` and `supabase db push --dry-run`. Never reset a populated project to fix a history mismatch. Add later changes in new timestamped migrations.
