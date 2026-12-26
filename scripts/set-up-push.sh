#!/usr/bin/env bash
# Lets calls and messages reach phones whose app is closed. Needs two files from your own Firebase project (free):
#   google-services.json   Project settings, General, Your apps, Android app with the package name app.elora.family
#   the private key        Project settings, Service accounts, Generate new private key
# Usage: scripts/set-up-push.sh google-services.json private-key.json root@server
# The first goes to this repository's secrets for the app, the second to the server's .env. Neither is printed or committed.
set -euo pipefail
app=${1:?google-services.json} key=${2:?private key file} host=${3:?root@server}
app=$(realpath "$app") key=$(realpath "$key"); cd "$(dirname "$0")/.."
APP=$app KEY=$key python3 - <<'P'
import json, os, sys
try: app, key = (json.load(open(os.environ[k])) for k in ("APP", "KEY"))
except ValueError: sys.exit("One of the files isn't the JSON file from Firebase.")
if key.get("type") != "service_account" or "private_key" not in key: sys.exit("The second file isn't a service account's private key.")
names = [c["client_info"]["android_client_info"]["package_name"] for c in app.get("client", [])]
if "app.elora.family" not in names: sys.exit(f"The Android app in Firebase must be called app.elora.family, not {names}.")
if app["project_info"]["project_id"] != key["project_id"]: sys.exit("The two files are from different Firebase projects.")
print("Both files belong to the project", key["project_id"])
P
gh secret set FIREBASE_APP_CONFIG < "$app"
base64 -w0 "$key" | ssh "$host" 'set -e; cd /opt/elora; umask 077; v=$(cat); grep -v "^FIREBASE_SERVICE_ACCOUNT=" .env > .env.new; printf "FIREBASE_SERVICE_ACCOUNT=%s\n" "$v" >> .env.new; mv .env.new .env; docker compose up -d --no-build api worker'
gh workflow run android.yml --ref main
echo "The server is ready. GitHub is building the app now (about 20 minutes); install it once more, sign in and allow notifications."
