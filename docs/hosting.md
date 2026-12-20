# Phase 7 · Hosted pilot

The dispatcher and driver use the same HTTPS origin. Caddy terminates TLS and forwards to the private Docker network. The Node 24 container serves the built React portal and Fastify API. Supabase Sydney holds identities, dispatch records and proofs. Geographic indexes are read-only files on Linux. Graph calculation runs in a worker with a bounded queue and two cached graphs. Browser code calculates the routes on the graph for the selected depot. Changing the host does not remove the local routing radius.

## Operating the pilot

- Sign in with an existing verified account belonging to the designated organisation. An authenticated user outside it sees a message with no workspace data. Public workspace creation and sign-up controls are disabled on the pilot server.
- Use **Users & permissions** to assign verified users. For a driver, also link the account in **Drivers → Profile** and publish a run on the selected planning date. A person who has no verified account must first be provisioned in Supabase Auth. No automatic invitations are sent by Runwise.
- The local SQLite installation is independent. Never assume edits made in SQLite appear on the hosted site. Supabase mode on the Mac and the hosted pilot share the selected cloud data.
- Verify the password recovery URL under Authentication → URL Configuration using the exact HTTPS origin followed by `/Runwise.html?reset=1`. Check the email link on a separate device before relying on password recovery. Project-wide Auth registration settings are separate from workspace membership.
- For a field check, disconnect the test phone from Wi-Fi, use a separate driver account, confirm a test pickup and verify that dispatch receives the signed proof and return event. Use synthetic contact details and a dedicated date. Do not enter credentials in chat.
- This is a single-host pilot. Internet, working DNS, Caddy, the VM, and Supabase must stay available. Plan separate database restore drills, alerts and an outage process before production. PODs are stored in the private PostgreSQL proof table. No GPS feed, offline driver queue, failover, automatic GitHub deploy or object storage migration is implied.

## Layout and first installation

On the host, keep a private `~/runwise` directory with `app`, `geo` and `private` children. Only `app` is the Docker build context. Mount `geo` read-only with traversable directory and readable index files for the non-root container. Keep the parent directory mode 700. Transfer only addresses.sqlite, business.sqlite, roads.sqlite and map.sqlite. Verify their SHA-256 digests after transfer. Never copy the local dispatch database, backups, project .env, or Supabase admin key.

After the baseline and proof migrations, run the one-time operator bootstrap on the trusted workstation with Node 24 and the designated project owner and organisation IDs in .env. Review deploy/provision.mjs before use. It provisions a restricted service login and membership policies. It refuses to overwrite an existing role or credential file. Skip this step for existing deployments. The login can assume the scoped API role. Treat it as a server secret.

```sh
PILOT_ORIGIN=https://your-pilot-host node --env-file=.env deploy/provision.mjs
```

Transfer .local/pilot.env over authenticated SSH to ~/runwise/private/pilot.env with permissions 600. Keep an encrypted recovery copy. Never publish Docker inspect output or the rendered Compose config. Use a verified SSH host key. Do not depend on the Mac for DNS updates.

Create the external network runwise_edge. Connect only the portal and Caddy. Add the site block in deploy/Caddyfile.pilot to the existing Caddy configuration after changing its hostname if needed. Validate and reload after backing up the current file. Preserve all other routes. If the Caddy container is recreated, reconnect it to runwise_edge before checking the site. The portal publishes no host ports.

## Release and recovery

Build on a trusted workstation, then transfer the allowlisted archive to a fresh release directory. Store old images and archives for rollback.

```sh
npm ci
npm run build
npm test
npm run test:e2e
bash deploy/package.sh
```

On the host, extract the release in ~/runwise/app with the same sibling directories as above. Before replacing a healthy service tag its current image with a unique rollback label. The following commands run from the app directory.

```sh
docker compose -f deploy/compose.yaml build
docker compose -f deploy/compose.yaml up -d --wait
docker compose -f deploy/compose.yaml ps
docker compose -f deploy/compose.yaml exec -T portal node scripts/check-geo.mjs
docker compose -f deploy/compose.yaml logs --tail 50 portal
```

The container checks /readyz with the canonical Host header. /healthz checks HTTP liveness. /readyz checks the owner, core RLS flags and proof table access, caching success for 15 seconds. Startup checks the four indexes. Docker restarts an exited container unless explicitly stopped. An unhealthy status alone does not restart it. Inspect failures before restarting. To roll back, restore the previous app archive and image tag, then run Compose with `up -d --no-build --force-recreate --wait`. Preserve the database and proofs.

From another machine with Chrome and dev dependencies, run `node deploy/smoke.mjs https://your-pilot-host`. This checks TLS, the sign-in page at two widths, the invite-only flag, readiness and unauthenticated denials. It never signs in or submits changes. A signed-in user test is still required.
