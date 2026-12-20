#!/usr/bin/env bash
set -euo pipefail
[[ "$GITHUB_REF" == refs/heads/main ]]
[[ "$(gh api "repos/$GITHUB_REPOSITORY/commits/main" --jq .sha)" == "$GITHUB_SHA" ]]
unset GH_TOKEN
version=$(node -p 'require("./package.json").version')
release="v$version-r$GITHUB_RUN_NUMBER.$GITHUB_RUN_ATTEMPT-${GITHUB_SHA:0:12}"
[[ "$release" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[a-z0-9.]+)?-r[0-9]+\.[0-9]+-[a-f0-9]{12}$ ]]
archive=.local/portal.tar.gz
digest=$(sha256sum "$archive" | cut -d ' ' -f1)
umask 077
keydir=$(mktemp -d)
trap 'rm -f "$keydir/key" "$keydir/hosts"; rmdir "$keydir"' EXIT
printf '%s\n' "${RUNWISE_SSH_KEY:?}" > "$keydir/key"
printf '%s\n' "${RUNWISE_KNOWN_HOSTS:?}" > "$keydir/hosts"
unset RUNWISE_SSH_KEY RUNWISE_KNOWN_HOSTS
remote() {
  ssh -F /dev/null -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes \
    -o UserKnownHostsFile="$keydir/hosts" -o ServerAliveInterval=15 -o ConnectTimeout=20 \
    -i "$keydir/key" ubuntu@159.13.49.230 "$@"
}
authorized() {
  local command="$1" audience
  audience=$(printf '%s' "$command" | sha256sum | cut -d ' ' -f1)
  {
    curl --fail --silent --show-error --max-time 20 \
      -H "Authorization: bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" \
      "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=runwise-$audience" | jq -er '.value'
    if [[ $# == 2 ]]; then cat "$2"; fi
  } | remote "$command"
}
remote check
if [[ "$REQUEST" == VERIFY ]]; then
  authorized "verify $release $digest" "$archive"
  node deploy/smoke.mjs https://runwise.wilzen.duckdns.org
  echo "Rehearsal passed. Production unchanged." >> "$GITHUB_STEP_SUMMARY"
  exit 0
fi
[[ "$REQUEST" == DEPLOY ]]
authorized "deploy $release $digest" "$archive"
if ! node deploy/smoke.mjs https://runwise.wilzen.duckdns.org; then
  echo "::error::Browser check failed. Restoring previous release."
  authorized "rollback $release"
  exit 1
fi
echo "release=$release" >> "$GITHUB_OUTPUT"
echo "Published $release ($digest)" >> "$GITHUB_STEP_SUMMARY"
