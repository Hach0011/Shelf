#!/usr/bin/env bash
# Installs a release from GitHub after you click Install in the web app. Cron runs this every minute (see
# install-updater.sh). It runs on the server itself, so the app never gets control of Docker. The app only
# names a release tag: the repository comes from GITHUB_REPO in .env here, never from the app.
# The new version is built first; if it then fails to start, the previous one is restored.
set -euo pipefail

status() { printf '%s: %s\n' "$(date '+%d %b %Y %H:%M %Z')" "$1" > updates/status.txt; }
fail() { status "Update failed: $1"; finished=1; exit 1; }
cleanup() {
  [ "$finished" = 1 ] || status "Update failed unexpectedly. See updates/build.log on the server."
  rm -rf "$stage" updates/working
  prune
}
# Every release builds about 1 GB of new layers, which fills a small disk. This removes images nothing is
# tagged with (the running and previous versions are tagged) and trims the build cache to 2 GB.
prune() {
  docker image prune -f > /dev/null 2>&1 || true
  # Docker before 28 doesn't know --reserved-space, so there the whole cache goes.
  docker builder prune -f --reserved-space 2GB > /dev/null 2>&1 || docker builder prune -f > /dev/null 2>&1 || true
}
healthy() {
  for _ in $(seq 30); do
    sleep 2
    docker compose exec -T readlater node -e \
      "fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" \
      < /dev/null > /dev/null 2>&1 && return 0
  done
  return 1
}

main() {
  cd "$(dirname "$(readlink -f "$0")")"
  mkdir -p updates
  touch updates/alive # the web app uses this to tell that updates are set up
  exec 9> updates/.lock
  flock -n 9 || exit 0 # an update is already running
  rm -f updates/working # left behind if the server restarted mid-update
  [ -f updates/install-request ] || exit 0

  finished=0
  stage=$(mktemp -d)
  trap cleanup EXIT
  mv updates/install-request updates/working
  local tag repo image
  tag=$(head -c 40 updates/working | tr -d '\r\n')
  [[ $tag =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "\"$tag\" is not a release tag."
  repo=Hach0011/Shelf
  if grep -q '^GITHUB_REPO=' .env 2> /dev/null; then
    repo=$(sed -n 's/^GITHUB_REPO=//p' .env | tr -d "\r\"' " | tail -n 1)
  fi
  [[ $repo =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || fail "GITHUB_REPO in .env on the server is not like owner/name."
  # The web app shows these steps as a progress bar, and build.log as it grows.
  status "Step 1 of 5: Downloading $tag from GitHub."

  { git init -q "$stage" \
      && git -C "$stage" fetch -q --depth 1 "https://github.com/$repo.git" "refs/tags/$tag" \
      && git -C "$stage" -c advice.detachedHead=false checkout -q FETCH_HEAD; } > updates/build.log 2>&1 \
    || fail "could not download $tag from github.com/$repo."
  rm -rf "$stage/.git"
  for file in server.js package.json Dockerfile compose.yaml update.sh; do
    [ -f "$stage/$file" ] || fail "$tag is not a Shelf release."
  done
  [ "$(python3 -I -c 'import json, sys; print(json.load(open(sys.argv[1]))["version"])' "$stage/package.json")" = "${tag#v}" ] \
    || fail "the version in $tag's package.json doesn't match its tag, so it was not installed."

  status "Step 2 of 5: Building $tag. This usually takes a few minutes, and Shelf keeps working meanwhile."
  image=$(docker compose config --images | head -n 1)
  docker build --progress=plain -t "$image:candidate" "$stage" >> updates/build.log 2>&1 \
    || fail "the new version did not build. The current one is still running."

  status "Step 3 of 5: Backing up the database."
  docker compose run --rm --no-deps -T readlater node -e "
    require('node:fs').rmSync('/data/before-update.db', { force: true });
    const { DatabaseSync } = require('node:sqlite');
    new DatabaseSync('/data/readlater.db').exec(\"VACUUM INTO '/data/before-update.db'\");
  " < /dev/null >> updates/build.log 2>&1 || fail "could not back up the database, so nothing was changed."

  status "Step 4 of 5: Switching to $tag. Shelf is unavailable for a moment."
  tar -cf updates/previous.tar --exclude=./updates --exclude=./.env .
  docker tag "$image" "$image:previous"
  cp -r "$stage/." .
  docker tag "$image:candidate" "$image:latest"

  if docker compose up -d --no-build >> updates/build.log 2>&1 \
    && status "Step 5 of 5: Checking that $tag started." && healthy; then
    status "Updated to version ${tag#v}."
  else
    status "Step 5 of 5: $tag did not start. Going back to the previous version."
    tar -xf updates/previous.tar
    docker tag "$image:previous" "$image:latest"
    if docker compose up -d --no-build >> updates/build.log 2>&1 && healthy; then
      status "Version ${tag#v} did not start, so the previous one was restored."
    else
      status "Version ${tag#v} did not start, and the previous one did not come back. See updates/build.log on the server."
    fi
  fi
  finished=1
}

# On one line so bash has read it all before an update replaces this file.
main "$@"; exit
