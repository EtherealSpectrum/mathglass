# 📋 MathGlass — Mobile Keyboard Refinements & Extension Fullscreen (To-Do)

> **Περιεχόμενο:** Βελτιώσεις στη συμπεριφορά του custom πληκτρολογίου Android (διάταξη, αφή, UI), επέκταση της λειτουργίας True Fullscreen στην Web Extension, και προετοιμασία της νέας έκδοσης (Release & Docs).

---

## 🎯 Λογική Προτεραιότητα

| Επίπεδο | Κριτήριο | Ενότητες |
| :---: | :--- | :--- |
| 🔴 **P1 — Mobile UX & Touch Fixes** | Διορθώσεις στη διάταξη του πληκτρολογίου και επίλυση σοβαρού bug στην αφή (long-press) | Mobile: Keyboard Layout, Long-Press Sensitivity |
| 🟠 **P2 — Functional Gaps** | Επέκταση λειτουργιών σε άλλες πλατφόρμες | Desktop & Web Extension: True Fullscreen |
| 🟡 **P3 — Release & Documentation** | Ενέργειες απαραίτητες για το κλείσιμο της έκδοσης | Version Bump, README Update |

**Σειρά εκτέλεσης:** P1 → P2 → P3

---

## 📑 Πίνακας Περιεχομένων

1. [🔴 P1: Mobile — Keyboard Layout & UI Updates](#1--p1-mobile--keyboard-layout--ui-updates)
2. [🔴 P1: Mobile — Long-Press Touch Sensitivity](#2--p1-mobile--long-press-touch-sensitivity)
3. [🟠 P2: Desktop & Web Extension — True Fullscreen (`Ctrl + F11`)](#3--p2-desktop--web-extension--true-fullscreen-ctrl--f11)
4. [🟡 P3: Version Bump & README Update](#4--p3-version-bump--readme-update)
5. [✅ Checklist](#5--checklist)

---

## 1. 🔴 P1: Mobile — Keyboard Layout & UI Updates

**Απαιτήσεις για την τελική διάταξη του πληκτρολογίου (Gboard-style):**

1.  **Κουμπιά Undo / Redo:** Να μετακινηθούν στη **μεσαία σειρά** του πληκτρολογίου (εκεί που βρίσκονται τώρα τα LaTeX, ΕΛ, EN, 123). 
    *   *Συνθήκη:* Θα εμφανίζονται **μόνο** όταν υπάρχει διαθέσιμη ενέργεια για αναίρεση ή επανάληψη (αντίστοιχα). Σε κάθε άλλη περίπτωση θα είναι κρυμμένα.
2.  **Κουμπιά Γλώσσας (ΕΛ / EN):** Να **αφαιρεθούν** τα ξεχωριστά κουμπιά "ΕΛ" και "EN".
3.  **Υδρόγειος Σφαίρα (Globe):** Να προστεθεί ένα εικονίδιο υδρογείου **αριστερά από το Spacebar**. Όταν πατιέται, θα εναλλάσσει τη γλώσσα μεταξύ Ελληνικών και Αγγλικών.
4.  **Κουμπί LaTeX:** Να μετακινηθεί **αριστερά από την υδρόγειο σφαίρα** (και να αφαιρεθεί από την πάνω μπάρα/θέση του).
    *   *Νέα σειρά (από αριστερά προς τα δεξιά):* `[LaTeX]` `[Υδρόγειος]` `[Spacebar]` `[Backspace]`
5.  **Spacebar:** Να μην αναγράφει πάνω του σε ποια γλώσσα/λειτουργία βρίσκεται ο χρήστης (ούτε "ΕΛ", ούτε "EN", ούτε "LaTeX"). Θα είναι καθαρό, έτοιμο για ολίσθηση (swipe/trackpad).

---

## 2. 🔴 P1: Mobile — Long-Press Touch Sensitivity

**Πρόβλημα:** 
Το παρατεταμένο πάτημα (long-press) για την επιλογή τόνων/συμβόλων (π.χ. οξεία, διαλυτικά) δεν λειτουργεί σωστά. Χάνεται πολύ εύκολα με το παραμικρό (πιθανώς λόγω πολύ ευαίσθητης ανίχνευσης κίνησης του δακτύλου), με αποτέλεσμα ο χρήστης να μην προλαβαίνει να διαλέξει το επιθυμητό σύμβολο.

**Απαίτηση:** 
Να διορθωθεί η λογική του touch event (πιθανώς το `pointermove` cancel threshold). Θα πρέπει να υπάρχει ένα μικρό "περιθώριο ανοχής" (tolerance/deadzone), ώστε ο χρήστης να μπορεί να κρατήσει πατημένο το πλήκτρο και να σύρει ελαφρώς το δάχτυλό του για να επιλέξει το σωστό σύμβολο, χωρίς να ακυρώνεται η ενέργεια.

---

## 3. 🟠 P2: Desktop & Web Extension — True Fullscreen (`Ctrl + F11`)

**Απαίτηση:** 
Η συντόμευση `Ctrl + F11` (True Fullscreen) που υλοποιήθηκε για την Desktop έκδοση, να μεταφερθεί και να λειτουργεί με τον ίδιο ακριβώς τρόπο και στην **Web Extension**.

*   **`Ctrl + F11` (True Fullscreen):** Θα κάνει το panel της επέκτασης (ή την οθόνη του browser) να καλύπτει όλη την οθόνη, αποκρύπτοντας ακόμη και τη γραμμή εργασιών (Taskbar) των Windows.
*   **Κανονική Μεγιστοποίηση:** Θα λειτουργεί ως έχει (εντός των ορίων του browser).

---

## 4. 🟡 P3: Version Bump & README Update

**Απαιτήσεις για την ολοκλήρωση της έκδοσης:**
1.  **Αύξηση Έκδοσης (Version Bump):** Δεδομένου του μεγάλου όγκου των αλλαγών, η έκδοση θα πρέπει να αυξηθεί αναλόγως (π.χ. σε `v3.6.0` ή ανάλογα με το Semantic Versioning). Η αλλαγή πρέπει να εφαρμοστεί σε όλα τα σχετικά αρχεία (`manifest.json`, `package.json`, Android build config κ.λπ.).
2.  **Ενημέρωση `README.md`:** Το αρχείο τεκμηρίωσης πρέπει να ενημερωθεί με ακρίβεια ώστε να αντικατοπτρίζει:
    *   Τη νέα συντόμευση `Ctrl + F11` (True Fullscreen) για Desktop & Web Extension.
    *   Το νέο Gboard-style πληκτρολόγιο (διάταξη, υδρόγειος, κρυφά undo/redo).
    *   Τη νέα διαχείριση τοπικών εικόνων (χρήση path αντί για Base64).
    *   Οποιαδήποτε άλλη αλλαγή προέκυψε από τα προηγούμενα To-Do.

---

## 5. ✅ Checklist

### 🔴 P1 — Mobile UX & Touch Fixes
- [ ] Mobile Keyboard: Μετακίνηση Undo/Redo στη μεσαία σειρά (με συνθήκη ορατότητας).
- [ ] Mobile Keyboard: Αφαίρεση κουμπιών "ΕΛ" / "EN".
- [ ] Mobile Keyboard: Προσθήκη εικονιδίου Υδρογείου αριστερά από το Spacebar για εναλλαγή γλώσσας.
- [ ] Mobile Keyboard: Μετακίνηση κουμπιού "LaTeX" αριστερά από την Υδρόγειο.
- [ ] Mobile Keyboard: Αφαίρεση κειμένου (ΕΛ/EN/LaTeX) από το Spacebar.
- [ ] Mobile Keyboard: Διόρθωση της ευαισθησίας στο long-press (αύξηση tolerance για επιλογή τόνων).

### 🟠 P2 — Functional Gaps
- [ ] Web Extension: Ενεργοποίηση `Ctrl + F11` για True Fullscreen (απόκρυψη taskbar).

### 🟡 P3 — Release & Documentation
- [ ] Version Bump: Αύξηση της έκδοσης σε όλα τα config αρχεία.
- [ ] README: Ενημέρωση με τις νέες αλλαγές (Shortcuts, Keyboard, Files).

---

**Τέλος αρχείου**