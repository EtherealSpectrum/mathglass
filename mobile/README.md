# 📱 MathGlass Android (`.apk`) — Οδηγίες Χρήσης & Δημιουργίας Build

Αυτός ο φάκελος (`mobile/`) περιέχει τη ρύθμιση **Capacitor + Android** για να τρέχει το **MathGlass** εγγενώς σε κινητά και tablet Android ως αρχείο εγκατάστασης **`.apk`**, με βελτιστοποιημένο Touch UX (tap-to-open στις υποκατηγορίες συμβόλων χωρίς ανάγκη hover, μεγαλύτεροι στόχοι αφής,safe-area margins και αποθήκευση εξαγωγών PNG/PDF/SVG/TEX/HTML/MD απευθείας στο φάκελο `Downloads/MathGlass` του κινητού).

> **Σημείωση:** Για την παραγωγή του τελικού αρχείου `.apk` απαιτείται τοπικά στον υπολογιστή σας **Java JDK (17 ή 21)** και το **Android SDK** (συνήθως μέσω **Android Studio**), καθώς αυτά δεν περιλαμβάνονται σε απλά web περιβάλλοντα. Ακολουθήστε τα παρακάτω βήματα με τη σειρά.

---

## 1. Προαπαιτούμενα στον Υπολογιστή σας

1. **Node.js (v18 ή νεότερο)** & `npm`
   - Έλεγχος: `node -v` και `npm -v`
2. **Java Development Kit (JDK 17 ή 21)** *(απαιτείται από το Android Gradle Plugin 8.5)*
   - Έλεγχος: `java -version`
   - Ορίστε τη μεταβλητή περιβάλλοντος `JAVA_HOME` (π.χ. `C:\Program Files\Eclipse Adoptium\jdk-17...` στα Windows ή το ενσωματωμένο JBR του Android Studio).
3. **Android Studio & Android SDK**
   - Κατεβάστε και εγκαταστήστε το [Android Studio](https://developer.android.com/studio).
   - Ανοίξτε το **SDK Manager** (*Settings → Languages & Frameworks → Android SDK*) και εγκαταστήστε:
     - **Android SDK Platform 34** (Android 14)
     - **Android SDK Build-Tools 34.x**
     - **Android SDK Platform-Tools**
   - Βεβαιωθείτε ότι η μεταβλητή περιβάλλοντος `ANDROID_HOME` (ή `ANDROID_SDK_ROOT`) δείχνει στον φάκελο του SDK:
     - Windows: `C:\Users\<Χρήστης>\AppData\Local\Android\Sdk`
     - macOS: `~/Library/Android/sdk`
     - Linux: `~/Android/Sdk`

---

## 2. Εγκατάσταση Εξαρτήσεων & Προετοιμασία Αρχείων

Από τον ριζικό φάκελο του αποθετηρίου `mathglass`:

```bash
cd mobile
npm install
npm run sync
```

Τι εκτελούν οι παραπάνω εντολές:
- Το `npm run prepare-web` (μέσα στο `npm run sync`) αντιγράφει αυτόματα τα ενημερωμένα web αρχεία (`popup.html`, `css/`, `js/`, `lib/`, `icons/`) στον φάκελο `mobile/www/` και συγχρονίζει τα εικονίδια launcher στα `mipmap-*` του Android.
- Το `npx cap sync android` δημιουργεί τα εσωτερικά Capacitor bridge assets μέσα στο `mobile/android/`.

---

## 3. Παραγωγή του Αρχείου `.apk`

### Επιλογή Α — Μέσω Android Studio (Εύκολη / Γραφική Μέθοδος)

1. Εκτελέστε από τον φάκελο `mobile/`:
   ```bash
   npm run open
   ```
   *(ή ανοίξτε χειροκίνητα από το Android Studio τον φάκελο `mobile/android`).*
2. Περιμένετε να ολοκληρωθεί το **Gradle Sync** (την πρώτη φορά κατεβάζει αυτόματα τις βιβλιοθήκες AndroidX / Gradle).
3. Από το επάνω μενού επιλέξτε:
   - Για δοκιμαστικό / άμεσης εγκατάστασης `.apk`:
     **Build → Build Bundle(s) / APK(s) → Build APK(s)**
   - Για release (υπογεγραμμένο) `.apk`:
     **Build → Generate Signed Bundle / APK… → APK** → επιλέξτε ή δημιουργήστε ένα `.jks` keystore → επιλέξτε build variant **`release`**.
4. Όταν ολοκληρωθεί, το Android Studio θα εμφανίσει ειδοποίηση με σύνδεσμο **locate**, που οδηγεί στο αρχείο `.apk`:
   - Debug APK: `mobile/android/app/build/outputs/apk/debug/app-debug.apk`
   - Release APK: `mobile/android/app/build/outputs/apk/release/app-release.apk`

---

### Επιλογή Β — Μέσω Γραμμής Εντολών (CLI)

1. Αν δεν υπάρχει ακόμα το Gradle wrapper (`mobile/android/gradlew`), δημιουργήστε το μία φορά (αν έχετε εγκατεστημένο το `gradle` στο PATH) ή ανοίξτε μία φορά το project στο Android Studio ώστε να το παράγει αυτόματα:
   ```bash
   cd android
   gradle wrapper --gradle-version 8.7
   cd ..
   ```
2. Δημιουργήστε το **Debug APK** αυτόματα με το helper script:
   ```bash
   npm run apk:debug
   ```
   Το έτοιμο αρχείο θα αντιγραφεί στον φάκελο:
   `mobile/dist/MathGlass-Android-4.0.2-debug.apk`

3. Για **Release APK**:
   - Προσθέστε τη ρύθμιση `signingConfigs` στο `mobile/android/app/build.gradle` (με το δικό σας `.jks` keystore) ή υπογράψτε το unsigned APK με `apksigner` από τα Android Build-Tools.
   - Εκτελέστε:
     ```bash
     npm run apk:release
     ```
   - Έξοδος: `mobile/dist/MathGlass-Android-4.0.2-universal.apk` (ή `...-universal-unsigned.apk` αν δεν έχει ρυθμιστεί signing config).

---

## 4. Εγκατάσταση του `.apk` στο Κινητό Android

1. Μεταφέρετε το `.apk` στο Android κινητό σας (μέσω USB, cloud, ή email) **ή** συνδέστε το κινητό με **USB Debugging** ενεργοποιημένο και τρέξτε:
   ```bash
   adb install -r mobile/dist/MathGlass-Android-4.0.2-debug.apk
   ```
2. Αν το ανοίξετε απευθείας από τον Διαχειριστή Αρχείων (Files) του κινητού:
   - Ενεργοποιήστε την επιλογή **«Εγκατάσταση άγνωστων εφαρμογών» (Install unknown apps)** για τον file manager/browser σας.
   - Πατήστε **Εγκατάσταση (Install)** και ανοίξτε το **MathGlass**.

---

## 5. Χρήση σε Οθόνες Αφής (Touch UX)

- **Πληκτρολόγιο Gboard Parity & Τόνοι Με Παρατεταμένο Πάτημα:** Στην κάτω σειρά βρίσκονται αριστερά τα `[123/ABC]`, `[TeX]` και **Υδρόγειος (`ΕΛ ↔ EN`)** (με ιώδη ένδειξη στο ενεργό πλήκτρο) δίπλα στο καθαρό **Spacebar Trackpad (`↔`)** (χωρίς κείμενο γλώσσας). Διαθέτει φούσκα προεπισκόπησης πλήκτρου, ομαλό σύρσιμο ύψους από την επάνω λαβή (με μαγνήτη στα `236 px` και μπάρα επαναφοράς όταν κλείνει) και επιλογή τόνων/διαλυτικών (`ά`, `έ`, `ή`, `ί`, `ϊ`, `ΐ`, `ό`, `ύ`, `ϋ`, `ΰ`, `ώ`) κρατώντας πατημένα τα ελληνικά φωνήεντα με αυξημένη ανοχή αφής.
- **Ενσωματωμένο Spacebar Trackpad & Δυναμικά Undo/Redo:** Στο κέντρο της μεσαίας μπάρας εμφανίζονται τα κουμπιά **Undo (`↶`) / Redo (`↷`)** μόνο όταν υπάρχει διαθέσιμη ενέργεια, ενώ στο Spacebar το εικονίδιο **διπλών βελών (`↔`)** επιτρέπει οριζόντια ολίσθηση για ακριβή μετακίνηση κέρσορα ή πάτημα για κενό.
- **Υποκατηγορίες Συμβόλων (Χωρίς Hover):** Πατήστε (tap) στο βελάκι **`▼`** (ή στο κενό πλαίσιο της ομάδας συμβόλων) για να ανοίξει η πλήρης καρτέλα υποκατηγορίας. Πατήστε ξανά το `▼` ή οπουδήποτε έξω από την καρτέλα για να κλείσει.
- **Οριζόντια Κύλιση Μπάρας & Φαρδύς Διαχωριστής:** Σύρετε αριστερά/δεξιά την εργαλειοθήκη συμβόλων LaTeX, την εργαλειοθήκη phpBB και τη μπάρα κεφαλίδας, ή σύρετε τον διαχωριστή προεπισκόπησης (`18 px` επιφάνεια αφής) για αλλαγή μεγέθους.
- **Αυτόματες Ενημερώσεις (Auto-Update):** Ο ενσωματωμένος updater εντοπίζει το αρχείο `MathGlass-Android-*-universal.apk` στα GitHub Releases, κατεβάζει με ασφάλεια (HTTPS + επαλήθευση SHA-256) και ανοίγει απευθείας το παράθυρο εγκατάστασης Android.
- **Εξαγωγές & Εικόνες:** Οι εξαγωγές (`PNG`, `PDF`, `SVG`, `.tex`, `.html`, `.md`) αποθηκεύονται απευθείας στον φάκελο **`Downloads/MathGlass`** της συσκευής, με υποστήριξη επιλογής τοπικών εικόνων στο Σημειωματάριο (`[img]`, έως `25 MB`).
