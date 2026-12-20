#!/usr/bin/env bash
# Turns on updates from the web app, for the current user: bash install-updater.sh
# To turn them off again, run "crontab -e" and delete the update.sh line.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"

# The app runs as user 1000 inside the container and has to write into updates/.
[ "$(id -u)" = 1000 ] || { echo "Run this as the user with ID 1000 (you are $(id -u))." >&2; exit 1; }
docker info > /dev/null 2>&1 || { echo "This user can't run Docker. Add it to the docker group first." >&2; exit 1; }
mkdir -p updates
[ -w updates ] || { echo "updates/ belongs to someone else. Remove it and run this again." >&2; exit 1; }

job="* * * * * bash '$PWD/update.sh' >> '$PWD/updates/cron.log' 2>&1"
{ crontab -l 2> /dev/null | grep -vF "$PWD/update.sh" || true; echo "$job"; } | crontab -
bash update.sh
echo "Updates from the web app are on."
