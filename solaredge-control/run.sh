#!/usr/bin/with-contenv sh
# Read add-on options from /data/options.json (populated by the HA Supervisor
# from the values the user enters in the add-on config UI) and hand them to
# the Node server as environment variables.

set -eu

OPTIONS=/data/options.json

SOLAREDGE_USERNAME=$(jq -r '.solaredge_username' "$OPTIONS")
SOLAREDGE_PASSWORD=$(jq -r '.solaredge_password' "$OPTIONS")
SOLAREDGE_SITE_ID=$(jq -r '.solaredge_site_id' "$OPTIONS")
SOLAREDGE_DEVICE_ID=$(jq -r '.solaredge_device_id' "$OPTIONS")
API_TOKEN=$(jq -r '.api_token' "$OPTIONS")
PORT=$(jq -r '.port' "$OPTIONS")

export SOLAREDGE_USERNAME SOLAREDGE_PASSWORD SOLAREDGE_SITE_ID SOLAREDGE_DEVICE_ID API_TOKEN PORT
export HOST=0.0.0.0

echo "[run] starting solaredge-control on :$PORT (site=$SOLAREDGE_SITE_ID, device=$SOLAREDGE_DEVICE_ID)"

cd /app
exec node src/server.js
