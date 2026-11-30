const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const mobileDir = __dirname;
const androidDir = path.join(mobileDir, 'android');
const distDir = path.join(mobileDir, 'dist');
const pkg = JSON.parse(fs.readFileSync(path.join(mobileDir, 'package.json'), 'utf8'));

const variant = (process.argv[2] || 'debug').toLowerCase() === 'release' ? 'release' : 'debug';
const isWin = process.platform === 'win32';

function hasBinary(cmd) {
  try {
    execSync(isWin ? `where ${cmd}` : `which ${cmd}`, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function run(cmd, cwd = mobileDir) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { cwd, stdio: 'inherit' });
}

console.log(`=== MathGlass Android (.apk) Build [${variant.toUpperCase()}] ===`);

run('node prepare-web.js', mobileDir);

if (!fs.existsSync(path.join(mobileDir, 'node_modules', '@capacitor', 'android'))) {
  console.error('\nΣφάλμα: Λείπουν οι εξαρτήσεις Capacitor (node_modules/@capacitor/android).');
  console.error('Εκτελέστε πρώτα στον φάκελο mobile/:');
  console.error('  npm install');
  console.error('Δείτε επίσης το mobile/README.md για τις πλήρεις οδηγίες.');
  process.exit(1);
}

const hasJava = Boolean(process.env.JAVA_HOME) || hasBinary('java');
const hasSdk = Boolean(process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT);
if (!hasJava || !hasSdk) {
  console.error('\nΣφάλμα: Δεν εντοπίστηκε ολοκληρωμένο περιβάλλον Android build.');
  if (!hasJava) console.error(' - Λείπει το Java JDK (17 ή 21) / JAVA_HOME.');
  if (!hasSdk) console.error(' - Λείπει το Android SDK (ANDROID_HOME ή ANDROID_SDK_ROOT).');
  console.error('Ακολουθήστε τα βήματα στο mobile/README.md για εγκατάσταση Android Studio / SDK και δοκιμάστε ξανά.');
  process.exit(1);
}

run('npx cap sync android', mobileDir);

const gradlewWin = path.join(androidDir, 'gradlew.bat');
const gradlewUnix = path.join(androidDir, 'gradlew');
let gradleCmd = null;
if (isWin && fs.existsSync(gradlewWin)) {
  gradleCmd = 'gradlew.bat';
} else if (!isWin && fs.existsSync(gradlewUnix)) {
  try { fs.chmodSync(gradlewUnix, 0o755); } catch {}
  gradleCmd = './gradlew';
} else if (hasBinary('gradle')) {
  gradleCmd = 'gradle';
}

if (!gradleCmd) {
  console.error('\nΣφάλμα: Δεν βρέθηκε το Gradle wrapper (android/gradlew) ούτε εγκατεστημένο gradle στο PATH.');
  console.error('Ανοίξτε τον φάκελο mobile/android στο Android Studio ("Build > Build Bundle(s) / APK(s) > Build APK(s)")');
  console.error('ή εκτελέστε "gradle wrapper" μέσα στο mobile/android (βλ. mobile/README.md).');
  process.exit(1);
}

const gradleTask = variant === 'release' ? 'assembleRelease' : 'assembleDebug';
run(`${gradleCmd} ${gradleTask}`, androidDir);

const apkBaseDir = path.join(androidDir, 'app', 'build', 'outputs', 'apk', variant);
if (!fs.existsSync(apkBaseDir)) {
  console.error(`Δεν βρέθηκε φάκελος εξόδου APK: ${apkBaseDir}`);
  process.exit(1);
}

const apks = fs.readdirSync(apkBaseDir).filter(f => f.endsWith('.apk'));
if (apks.length === 0) {
  console.error(`Δεν παράχθηκε αρχείο .apk στον φάκελο ${apkBaseDir}`);
  process.exit(1);
}

fs.mkdirSync(distDir, { recursive: true });
for (const file of apks) {
  const srcApk = path.join(apkBaseDir, file);
  let suffix = variant;
  if (variant === 'release') {
    suffix = file.includes('unsigned') ? 'universal-unsigned' : 'universal';
  }
  const outName = `MathGlass-Android-${pkg.version}-${suffix}.apk`;
  const destApk = path.join(distDir, outName);
  fs.copyFileSync(srcApk, destApk);
  console.log(`\nΈτοιμο APK: ${destApk}`);
}
