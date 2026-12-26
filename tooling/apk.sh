#!/usr/bin/env bash
# Builds the signed APK to share: apps/android/dist/cric360-<version>.apk
# Needs a JDK and the Android SDK, from JAVA_HOME and ANDROID_HOME or from
# .local/android/env.sh. The signing key stays in private/, never in Git.
set -euo pipefail
umask 077
root=$PWD
[[ -f .local/android/env.sh ]] && source .local/android/env.sh
: "${JAVA_HOME:?Set JAVA_HOME to a JDK 17}" "${ANDROID_HOME:?Set ANDROID_HOME to the Android SDK}"
export EXPO_NO_TELEMETRY=1
# People always get the live site.
unset EXPO_PUBLIC_API_URL
key=$root/private/android-signing
if [[ ! -f $key/cric360.jks ]]; then
  # A new key cannot update an app that is already installed.
  [[ ${1-} == --new-key ]] || {
    echo "No signing key in private/android-signing. Restore the backup, or pass --new-key for a first build." >&2
    exit 1
  }
  mkdir -p "$key"
  head -c 24 /dev/urandom | base64 | tr -d '/+=\n' > "$key/password.txt"
  "$JAVA_HOME/bin/keytool" -genkeypair -keystore "$key/cric360.jks" -storetype PKCS12 \
    -alias cric360 -keyalg RSA -keysize 4096 -validity 10950 -dname "CN=Cric360" \
    -storepass:file "$key/password.txt" 2>/dev/null
fi
cd apps/android
[[ -d node_modules ]] || pnpm install --frozen-lockfile
npx tsc --noEmit
npx expo prebuild -p android --no-install --clean
version=$(node -p 'require("./app.json").expo.version')
# Phones only. Emulators on a computer need x86_64: ABIS=x86_64 pnpm apk
abis=${ABIS:-arm64-v8a,armeabi-v7a}
(cd android && ./gradlew :app:assembleRelease --no-daemon -PreactNativeArchitectures="$abis")
if unzip -p android/app/build/outputs/apk/release/app-release.apk assets/index.android.bundle |
  grep -aqE "https?://(localhost|127\.0\.0\.1|10\.0\.2\.2):5"; then
  echo "This build talks to a computer instead of the live site." >&2
  exit 1
fi
mkdir -p dist
out=dist/cric360-$version${ABIS:+-$ABIS}.apk
rm -f "$out"
# Gradle signs with a debug key that everyone has. Replace it with ours, or
# anyone could make an update for people's phones.
signer=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)/apksigner
"$signer" sign --ks "$key/cric360.jks" --ks-key-alias cric360 \
  --ks-pass "file:$key/password.txt" --v4-signing-enabled false \
  --out "$out" android/app/build/outputs/apk/release/app-release.apk
certificate=$("$signer" verify --print-certs "$out")
if ! grep -q "DN: CN=Cric360$" <<< "$certificate"; then
  rm -f "$out"
  echo "The APK does not have the Cric360 signature." >&2
  exit 1
fi
chmod 644 "$out"
grep -E "DN|SHA-1|SHA-256" <<< "$certificate" | head -3
ls -lh "$out"
