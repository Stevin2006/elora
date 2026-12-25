#!/usr/bin/env bash
# Run once. Makes the key that signs the Android app and stores it in this GitHub repository's secrets.
# Keep ~/elora-android-key safe and private: without it, phones won't accept updates to an installed Elora.
set -euo pipefail; umask 077; cd "$(dirname "$0")/.."; dir=$HOME/elora-android-key
command -v keytool >/dev/null && gh auth status >/dev/null || { echo "Needs a JDK and a signed-in gh."; exit 1; }
if [ ! -f "$dir/elora.jks" ]; then
  mkdir -p "$dir"; openssl rand -hex 24 > "$dir/password"
  keytool -genkeypair -keystore "$dir/elora.jks" -alias elora -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Elora" -storetype PKCS12 -storepass:file "$dir/password"
fi
base64 -w0 "$dir/elora.jks" | gh secret set ANDROID_KEYSTORE
tr -d '\n' < "$dir/password" | gh secret set ANDROID_KEYSTORE_PASSWORD
echo "Done. The key is in $dir; copy that folder somewhere safe."
