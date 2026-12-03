# 📋 MathGlass Remix — Inline Panel Injection (To-Do)

> **Περιεχόμενο:** Δημιουργία νέας επέκτασης (Remix) που θα λειτουργεί ως userscript. Θα κάνει inject το panel της εφαρμογής απευθείας μέσα στη σελίδα του φόρουμ (mathematica.gr), τοποθετώντας το ακριβώς πάνω από το πλαίσιο απάντησης.

---

## 🎯 Λογική Προτεραιότητα

| Επίπεδο | Κριτήριο | Ενότητες |
| :---: | :--- | :--- |
| 🔴 **P1 — Core Injection Logic** | Σωστός εντοπισμός της σελίδας και τοποθέτηση του panel στο DOM | Target URL, DOM Injection |
| 🟠 **P2 — UI/UX & Integration** | Ομαλή ενσωμάτωση του panel χωρίς να σπάει το layout του φόρουμ | Styling, Data Sync |

**Σειρά εκτέλεσης:** P1 → P2

---

## 📑 Πίνακας Περιεχομένων

1. [🔴 P1: Στόχευση & Inject του Panel](#1--p1-στόχευση--inject-του-panel)
2. [🟠 P2: Ενσωμάτωση (Data Sync & Styling)](#2--p2-ενσωμάτωση-data-sync--styling)
3. [✅ Checklist](#3--checklist)

---

## 1. 🔴 P1: Στόχευση & Inject του Panel

**Απαίτηση:** 
Η νέα επέκταση θα πρέπει να λειτουργεί σαν content script (userscript) και να κάνει inject το UI του MathGlass δυναμικά μέσα στη σελίδα του φόρουμ.

**Συγκεκριμένες Λεπτομέρειες:**
1.  **Target URL:** Η ενέργεια θα εκτελείται αποκλειστικά όταν το URL ταιριάζει με:
    `https://www.mathematica.gr/forum/posting.php?mode=reply&t=`
2.  **Target Element (DOM):** 
    Ο στόχος είναι το πλαίσιο απάντησης του phpBB. Το HTML που πρέπει να εντοπιστεί είναι το εξής:
    ```html
    <div id="message-box" class="message-box">
        <textarea name="message" id="message" rows="15" cols="76" tabindex="4" onselect="storeCaret(this);" onclick="storeCaret(this);" onkeyup="storeCaret(this);" onfocus="initInsertions();" class="inputbox" style="position: relative;"></textarea>
    </div>
    ```
3.  **Τοποθέτηση (Positioning):** 
    Το panel (με τον επεξεργαστή LaTeX και τις λειτουργίες εξαγωγής) θα πρέπει να εισάγεται (inject) **ακριβώς πάνω από το `#message-box`**, ώστε να εμφανίζεται πριν από το πεδίο κειμένου.

---

## 2. 🟠 P2: Ενσωμάτωση (Data Sync & Styling)

**Απαιτήσεις:**
1.  **Ομαλή Εμφάνιση:** Το panel θα πρέπει να έχει CSS ώστε να "δένει" οπτικά με το φόρουμ και να μην καλύπτει άλλα σημαντικά στοιχεία του phpBB.
2.  **Data Sync (Προαιρετικό/Ανάλογα):** Επειδή είναι remix, θα πρέπει να καθοριστεί πώς το κουμπί "Εισαγωγή στη σελίδα" (ή οποιοδήποτε κουμπί) αλληλεπιδρά με το `textarea#message` (π.χ. μέσω JS για εισαγωγή του κειμένου στο σωστό σημείο).

---

## 3. ✅ Checklist

### 🔴 P1 — Core Injection Logic
- [ ] Ρύθμιση του manifest (ή του script) ώστε να τρέχει στη σελίδα `posting.php?mode=reply`.
- [ ] JS script που εντοπίζει το `#message-box` και εισάγει το panel πριν από αυτό.

### 🟠 P2 — UI/UX & Integration
- [ ] Προσθήκη CSS για να ευθυγραμμιστεί το injected panel με το UI του mathematica.gr.
- [ ] Έλεγχος ότι η εισαγωγή δεδομένων (αν υπάρχει κουμπί) στοχεύει σωστά το `textarea#message`.

---

**Τέλος αρχείου**