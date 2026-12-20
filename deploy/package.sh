#!/usr/bin/env bash
# Create an allowlisted runtime archive. Run after npm run build.
set -euo pipefail
cd "$(dirname "$0")/.."
test -f dist/index.html
mkdir -p .local
export COPYFILE_DISABLE=1
tar -czf .local/portal.tar.gz .dockerignore package.json package-lock.json .npmrc \
  deploy/{Caddyfile.pilot,compose.yaml,Dockerfile,health.mjs} \
  apps/api/{connection,server,postgres,hosting,access,graphs,onboarding,pilot,start,team}.ts \
  scripts/{addresses.js,network.js,network-worker.mjs,database.js,check-geo.mjs} \
  packages/validation/*.ts src/*.js supabase/prod-ca-2021.crt dist
echo "Created .local/portal.tar.gz"
