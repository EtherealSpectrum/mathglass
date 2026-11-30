# 📋 MathGlass — Auto-Update Support & Release Naming (To-Do)

> **Περιεχόμενο:** Επέκταση της λειτουργίας αυτόματης ενημέρωσης (Auto-Update) για την έκδοση Android (.apk) και καθορισμός της ονοματολογίας των αρχείων (assets) στο GitHub Releases, ώστε να λειτουργεί απρόσκοπτα ο μηχανισμός ελέγχου εκδόσεων.

---

## 🎯 Λογική Προτεραιότητα

| Επίπεδο | Κριτήριο | Ενότητες |
| :---: | :--- | :--- |
| 🔴 **P1 — Core Logic** | Λειτουργικά κενά στον μηχανισμό ενημερώσεων (Updater) για τη νέα πλατφόρμα | Auto-Update Support (Android) |
| 🟠 **P2 — Release Management** | Καθορισμός προτύπων για την ομαλή λειτουργία του CI/CD και του Updater | Naming Conventions (GitHub Assets) |

**Σειρά εκτέλεσης:** P1 → P2

---

## 📑 Πίνακας Περιεχομένων

1. [🔴 P1: Auto-Update Support για Android (.apk)](#1--p1-auto-update-support-για-android-apk)
2. [🟠 P2: Naming Conventions για τα Assets του GitHub](#2--p2-naming-conventions-για-τα-assets-του-github)
3. [✅ Checklist](#3--checklist)

---

## 1. 🔴 P1: Auto-Update Support για Android (.apk)

**Πρόβλημα / Κατάσταση:** 
Η εφαρμογή διαθέτει ήδη μηχανισμό ελέγχου ενημερώσεων (Auto-Update) που διαβάζει τα Releases από το GitHub (για την έκδοση Desktop/Extension). Ωστόσο, πρέπει να διασφαλιστεί ότι η λογική αυτή επεκτείνεται σωστά και για την έκδοση Android.

**Απαίτηση:** 
1.  Ο updater θα πρέπει να αναγνωρίζει ότι τρέχει σε περιβάλλον Android.
2.  Όταν εντοπίζεται νέα έκδοση, θα πρέπει να εντοπίζει το σωστό αρχείο `.apk` στο release του GitHub.
3.  Να κατεβάζει το `.apk` και να ενεργοποιεί το κατάλληλο Android Intent (ή τη σωστή ροή εγκατάστασης) ώστε ο χρήστης να μπορεί να κάνει τη νέα εγκατάσταση, εφόσον το επιθυμεί.

---

## 2. 🟠 P2: Naming Conventions για τα Assets του GitHub

**Απάντηση στο ερώτημα:** 
Για να βρίσκει ο updater αυτόματα το σωστό αρχείο, η ονοματολογία πρέπει να ακολουθεί ένα **αυστηρό, προβλέψιμο μοτίβο (pattern)**. 

Το μοτίβο που χρησιμοποιείτε ήδη για το Desktop είναι πολύ καλό:
`MathGlass-Desktop-{version}-win-x64.exe`

Για την έκδοση Android, προτείνεται το αντίστοιχο μοτίβο:
`MathGlass-Android-{version}-universal.apk` (ή `arm64-v8a.apk` αν στοχεύετε συγκεκριμένη αρχιτεκτονική).

**Παράδειγμα για την v3.5.3:**
*   **Desktop:** `MathGlass-Desktop-3.5.3-win-x64.exe`
*   **Android:** `MathGlass-Android-3.5.3-universal.apk`
*   **Extension:** `MathGlass-Web-Extension-3.5.3.zip`

**Απαίτηση για τον Developer:** 
Ο κώδικας του updater θα πρέπει να αναζητά στο GitHub API το asset που περιέχει τη λέξη `Android` και την κατάληξη `.apk` (και αντίστοιχα `Desktop` για `.exe`, `Web-Extension` για `.zip`). Η τήρηση αυτού του naming convention είναι **υποχρεωτική** κατά τη δημιουργία των releases.

---

## 3. ✅ Checklist

### 🔴 P1 — Core Logic
- [ ] Updater: Εντοπισμός της πλατφόρμας (Android) και αναζήτηση του σωστού asset (`.apk`) στο GitHub.
- [ ] Updater: Ροή λήψης και έναρξης εγκατάστασης του `.apk` στο Android.

### 🟠 P2 — Release Management
- [ ] Τήρηση προτύπου ονομασίας: `MathGlass-Android-{version}-universal.apk` για όλα τα μελλοντικά releases.

---

**Τέλος αρχείου**