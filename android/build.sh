set -e
export JAVA_HOME=$(ls -d /tmp/tc/jdk-17*); export PATH=$JAVA_HOME/bin:$PATH
BT=/tmp/sdk/build-tools/34.0.0; AJ=/tmp/sdk/platforms/android-34/android.jar
cd /downloads/v06/android; rm -rf out gen && mkdir -p out gen
rm -rf assets && mkdir -p assets && cp -r ../www assets/www
$BT/aapt2 compile --dir res -o out/res.zip
$BT/aapt2 link -o out/base.apk -I $AJ --manifest AndroidManifest.xml -A assets --java gen --min-sdk-version 24 --target-sdk-version 34 --version-code 4 --version-name 0.6 out/res.zip
mkdir -p out/classes
javac -encoding UTF-8 --release 8 -classpath $AJ -d out/classes gen/com/mohamed/qatary/R.java src/com/mohamed/qatary/*.java
$BT/d8 --lib $AJ --min-api 24 --output out $(find out/classes -name '*.class')
cd out && cp base.apk app-unsigned.apk && zip -q -u app-unsigned.apk classes.dex 2>/dev/null || zip -q app-unsigned.apk classes.dex; cd ..
$BT/zipalign -f -p 4 out/app-unsigned.apk out/app-aligned.apk
[ -f qatary.jks ] || keytool -genkeypair -keystore qatary.jks -storepass $KS_PASS -keypass $KS_PASS -alias qatary -keyalg RSA -keysize 2048 -validity 9125 -dname "CN=Qatary,O=Personal"
$BT/apksigner sign --ks qatary.jks --ks-pass pass:$KS_PASS --key-pass pass:$KS_PASS --out out/qatary-v0.6.apk out/app-aligned.apk
$BT/apksigner verify --verbose out/qatary-v0.6.apk | head -6
ls -la out/qatary-v0.6.apk; sha256sum out/qatary-v0.6.apk
$BT/aapt2 dump badging out/qatary-v0.6.apk | head -12
