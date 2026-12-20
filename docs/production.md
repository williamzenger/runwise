# Production operations

## Publish from GitHub

1. Review the feature PR and merge after the Runwise checks pass. Keep database changes separate. This process preserves the existing database, proofs, environment and geographic indexes. It backs up the application and image only.
2. On Actions choose Deploy Production, Run workflow, branch main. Leave VERIFY selected for the first rehearsal. It runs CI, checks the SSH and GitHub OIDC identities, validates the uploaded package and Compose configuration, then checks the current public site with a browser. It does not replace the app.
3. Outside dispatch peaks, run again with DEPLOY. Allow for a brief interruption when the single container restarts. Do not cancel the job during cutover. Only current main is accepted at upload. A successful deployment creates a GitHub prerelease with the package version, workflow run, attempt and commit prefix. If recording alone fails, inspect /healthz before retrying just the failed job.
4. Confirm the release ID at /healthz. Check dispatcher login, Freight, Dispatch and a driver account on mobile using approved test records. Anonymous smoke tests do not sign in.
5. Monitor Production Health in Actions. Scheduled every three hours, it tests the public service, readiness and invitation setting. Configure GitHub Actions failure notifications in your account. The schedule is best effort. For incident triage inspect docker compose -f deploy/compose.yaml logs --since 30m portal from ~/runwise/app. Look for http_error and readiness_failed. Do not post raw logs or environment files.

## Recovery

A build failure leaves the old service running. Startup, geographic or public probe failures after switching trigger server-side restoration. A failed GitHub browser smoke test requests restoration over SSH. Runner cancellation, loss of SSH or host failure can require manual recovery. A persistent external database fault can also prevent readiness after restoration.

Use an operator SSH session on the server for manual recovery. Check the active version, available space and previous directory first. Do not run concurrently with a publication.

```sh
cd ~/runwise
cat app/.release
df -h .
ls -d previous-*
flock -n private/release.lock python3 -c 'import sys; sys.path.insert(0,"ops/deploy"); import release as r; r.restore(r.ROOT,(r.ROOT/"app/.release").read_text().strip())'
```

Recheck the public site. The initial Phase 7 build has no .release file. Retain the latest verified rollback pair. Review older previous-* and failed-* directories and before-* image tags for removal after acceptance. Deployment refuses to proceed with less than 3 GiB free.

## Trust boundaries

The production environment is restricted to main. Only RUNWISE_KNOWN_HOSTS and RUNWISE_SSH_KEY are supplied to the publishing step. The server uses a restricted SSH authorized_keys entry with a forced command running Python 3 in isolated mode. It checks a signed GitHub Actions token bound to the command, repository ID, workflow, environment, main ref, run and commit prefix. Operator changes to ~/runwise/ops require a separate reviewed installation. Keep deploy/release.py, deploy/compose.yaml, deploy/health.mjs, deploy/Dockerfile, .dockerignore and .npmrc in sync there. Check these against the reviewed revision before first use. Python needs PyJWT with cryptography and access to GitHub OIDC signing keys. Rotate by adding a new restricted key, updating the environment secret, rehearsing, then revoking the old entry.

Local npm run dev and npm start use SQLite by default. For separate hosted development use the dedicated project settings in supabase.md. The production fingerprint guard covers portal startup only. Administrative migration tools still use explicitly provided credentials. Never run imports against a live workspace. Production schema migrations require independent backups, a compatibility check against both application versions and a tested recovery procedure.
