#!/data/data/com.termux/files/usr/bin/bash
set -e

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APK_DIR="$ROOT_DIR/android-apk"
BUILD_DIR="$APK_DIR/build"
ANDROID_JAR="$APK_DIR/android.jar"
KEYSTORE="$ROOT_DIR/certs/challenge-p2p.jks"
KEY_ALIAS="challengep2p"
KEY_PASS="challengep2p123"
OUT_APK="$HOME/storage/downloads/Challenge-P2P.apk"

mkdir -p "$ROOT_DIR/certs" "$APK_DIR/res/raw"
if [ ! -f "$ROOT_DIR/certs/cert.pem" ] || [ ! -f "$ROOT_DIR/certs/key.pem" ]; then
  echo "[0/7] Generating mesh TLS certificate..."
  openssl req -x509 -nodes -days 3650 -newkey rsa:2048 -keyout "$ROOT_DIR/certs/key.pem" -out "$ROOT_DIR/certs/cert.pem" -subj "/CN=Challenge-P2P"
fi
if [ ! -f "$KEYSTORE" ]; then
  echo "[0/7] Generating APK signing keystore..."
  keytool -genkeypair -v -keystore "$KEYSTORE" -alias "$KEY_ALIAS" -keyalg RSA -keysize 2048 -validity 10000 -storepass "$KEY_PASS" -keypass "$KEY_PASS" -dname "CN=Challenge-P2P, O=Challenge-P2P, C=SA"
fi

if [ ! -f "$ANDROID_JAR" ]; then
  echo "[1/7] Downloading Android API 33 platform android.jar..."
  curl -L -o "$ANDROID_JAR" "https://raw.githubusercontent.com/Sable/android-platforms/master/android-33/android.jar"
fi

echo "[2/7] Packaging static mesh TLS certificate..."
cp "$ROOT_DIR/certs/cert.pem" "$APK_DIR/res/raw/server_cert.pem"
openssl pkcs12 -export -certpbe PBE-SHA1-3DES -keypbe PBE-SHA1-3DES -macalg sha1 \
  -in "$ROOT_DIR/certs/cert.pem" \
  -inkey "$ROOT_DIR/certs/key.pem" \
  -out "$APK_DIR/res/raw/mesh_identity.p12" \
  -name "mesh" -passout "pass:$KEY_PASS" 2>/dev/null || \
openssl pkcs12 -export \
  -in "$ROOT_DIR/certs/cert.pem" \
  -inkey "$ROOT_DIR/certs/key.pem" \
  -out "$APK_DIR/res/raw/mesh_identity.p12" \
  -name "mesh" -passout "pass:$KEY_PASS"

rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR/gen" "$BUILD_DIR/classes" "$BUILD_DIR/dex"

echo "[3/7] Compiling Android resources..."
aapt2 compile --dir "$APK_DIR/res" -o "$BUILD_DIR/res.zip"

echo "[4/7] Linking resources + bundling public/ into APK assets..."
aapt2 link \
  -o "$BUILD_DIR/unsigned.apk" \
  -I "$ANDROID_JAR" \
  --manifest "$APK_DIR/AndroidManifest.xml" \
  -A "$ROOT_DIR/public" \
  --java "$BUILD_DIR/gen" \
  "$BUILD_DIR/res.zip"

echo "[5/7] Compiling Java sources (Java 8 target)..."
javac --release 8 \
  -cp "$ANDROID_JAR" \
  -d "$BUILD_DIR/classes" \
  "$APK_DIR/src/org/challengep2p/app/"*.java \
  "$BUILD_DIR/gen/org/challengep2p/app/R.java"

echo "[6/7] Converting bytecode to classes.dex..."
dx --dex --output="$BUILD_DIR/dex/classes.dex" "$BUILD_DIR/classes"
cd "$BUILD_DIR/dex"
zip -uj "$BUILD_DIR/unsigned.apk" classes.dex

echo "[7/7] Signing APK with static release keystore..."
apksigner sign \
  --ks "$KEYSTORE" \
  --ks-key-alias "$KEY_ALIAS" \
  --ks-pass "pass:$KEY_PASS" \
  --key-pass "pass:$KEY_PASS" \
  --out "$BUILD_DIR/Challenge-P2P.apk" \
  "$BUILD_DIR/unsigned.apk"

apksigner verify --verbose "$BUILD_DIR/Challenge-P2P.apk"
cp "$BUILD_DIR/Challenge-P2P.apk" "$OUT_APK"

echo ""
echo "DONE! Standalone Mesh APK saved to: $OUT_APK"
