import { renderToString as renderMathToString, isEngineReady, getEngine } from '../../core/math-engine.js';

export const OOBE_PRESETS = [
  {
    key: 'basic',
    title: 'Επίπεδο 1 · Βασικά Μαθηματικά',
    badge: 'Γυμνάσιο · Άλγεβρα & Γεωμετρία',
    desc: 'Καθαρό, απλό σετ για Γυμνάσιο και καθημερινή χρήση: πράξεις, κλάσματα, ρίζες, σύνολα και γεωμετρία.',
    highlights: [
      'Δυνάμεις, κλάσματα, ρίζες & πράξεις',
      'Βασική τριγωνομετρία, λογάριθμοι & απόλυτες τιμές',
      'Σύνολα, ελληνικό αλφάβητο & γεωμετρικά σύμβολα',
      'Απλά συστήματα εξισώσεων & χρώματα',
    ],
    samples: [
      '\\frac{a}{b}', '\\sqrt{x}', '\\sin x', '\\alpha\\,\\beta\\,\\Delta', '\\mathbb{R}',
      '\\in\\,\\cup\\,\\cap', '\\widehat{AB\\Gamma}', '\\overline{AB}', '\\pm', '90^{\\circ}',
    ],
    fallbackCounts: { groups: 14, items: 120 },
  },
  {
    key: 'advanced',
    title: 'Επίπεδο 2 · Προχωρημένα Μαθηματικά',
    badge: 'Λύκειο & Ανάλυση · Προεπιλογή',
    desc: 'Ολοκληρωμένη συλλογή για Λύκειο, Πανελλαδικές και Ανάλυση: όρια, παράγωγοι, ολοκληρώματα, μιγαδικοί και πίνακες.',
    highlights: [
      'Όρια, παράγωγοι, ολοκληρώματα & σειρές',
      'Μιγαδικοί αριθμοί & θεωρία αριθμών',
      'Πίνακες, ορίζουσες, λογική & ποσοδείκτες',
      'Πιθανότητες, στατιστική & πλήρης τριγωνομετρία',
    ],
    samples: [
      '\\dfrac{a}{b}', '\\int_{a}^{b}', '\\sum_{i=1}^{n}', '\\lim_{x\\to\\infty}', '\\binom{n}{k}',
      '\\Re(z)', '\\Longleftrightarrow', '\\mathbb{E}[X]', '\\partial', '\\mathcal{L}',
    ],
    fallbackCounts: { groups: 20, items: 251 },
  },
  {
    key: 'stem',
    title: 'Επίπεδο 3 · Επιστήμες / Μηχανική',
    badge: 'Πανεπιστήμιο & Έρευνα · Πλήρες Σετ',
    desc: 'Το πλήρες επιστημονικό σετ για Φυσική, Πολυτεχνείο και έρευνα με γραμμική άλγεβρα, διανύσματα και εξειδικευμένους τελεστές.',
    highlights: [
      'Γραμμική Άλγεβρα (det, rank, tr, eig)',
      'Διανυσματικός Λογισμός (grad, div, curl, ∇²)',
      'Πολλαπλά, επικαμπύλια & τριπλά ολοκληρώματα',
      'Πλήρης συλλογή τελεστών, βελών & στατιστικής',
    ],
    samples: [
      '\\nabla\\times\\mathbf{F}', '\\operatorname{rank}(A)', '\\det(A)', '\\iiint_V', '\\oint_C',
      '\\hbar', '\\otimes', '\\operatorname{Cov}(X,Y)', '\\vdash', '\\propto',
    ],
    fallbackCounts: { groups: 23, items: 441 },
  },
];

export function getPresetCounts(presetKey, fallback) {
  const map = {
    basic: window.TOOLBARS_BASIC_MATH,
    advanced: window.TOOLBARS_ADVANCED_MATH,
    stem: window.TOOLBARS_STEM_SCIENCE,
  };
  const rows = map[presetKey];
  if (!Array.isArray(rows) || !rows.length) return fallback;
  let groups = 0;
  let items = 0;
  for (const r of rows) {
    const gs = r?.groups || [];
    groups += gs.length;
    for (const g of gs) items += (g?.items || []).length;
  }
  return groups > 0 ? { groups, items } : fallback;
}

const oobeSampleCache = new Map();

function renderSampleHtml(tex) {
  const ready = isEngineReady();
  const key = `${ready ? getEngine() : 'raw'}:${tex}`;
  if (oobeSampleCache.has(key)) return oobeSampleCache.get(key);
  let html = `<code>${tex}</code>`;
  try {
    if (ready) {
      html = renderMathToString(tex, { throwOnError: false, displayMode: false, symbolAtlas: true });
    }
  } catch { }
  if (ready) oobeSampleCache.set(key, html);
  return html;
}

export function prefersReducedMotion() {
  try {
    return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  } catch {
    return false;
  }
}

export function buildDatasetSlideInnerHtml(oobeSlideIdx) {
  const activePreset = OOBE_PRESETS[oobeSlideIdx] || OOBE_PRESETS[1];
  const counts = getPresetCounts(activePreset.key, activePreset.fallbackCounts);
  const highlightsHtml = activePreset.highlights.map(text => `<li class="mg-oobe-hi-item">${text}</li>`).join('');
  const samplesHtml = activePreset.samples.map(tex => `<span class="mg-oobe-sample-cell" title="${tex}">${renderSampleHtml(tex)}</span>`).join('');
  return `
    <div class="mg-oobe-slide" key="${activePreset.key}">
      <div class="mg-oobe-slide-head">
        <div>
          <div class="mg-oobe-slide-name">${activePreset.title}</div>
          <div class="mg-oobe-slide-desc">${activePreset.desc}</div>
        </div>
        <div class="mg-oobe-slide-stats">${counts.groups} ομάδες · ${counts.items} σύμβολα</div>
      </div>
      <div class="mg-oobe-samples-grid" aria-label="Δείγμα συμβόλων">${samplesHtml}</div>
      <ul class="mg-oobe-hi-list">${highlightsHtml}</ul>
    </div>
  `;
}

export function buildDatasetChooserHtml(oobeSlideIdx, oobeAutoPlaying) {
  const activePreset = OOBE_PRESETS[oobeSlideIdx] || OOBE_PRESETS[1];

  const cardsHtml = OOBE_PRESETS.map((p, idx) => {
    const selected = idx === oobeSlideIdx;
    const pCounts = getPresetCounts(p.key, p.fallbackCounts);
    return `
      <button type="button" class="mg-oobe-option${selected ? ' is-selected' : ''}" data-oobe-idx="${idx}" role="radio" aria-checked="${selected}">
        <span class="mg-oobe-radio" aria-hidden="true"></span>
        <span class="mg-oobe-opt-body">
          <span class="mg-oobe-opt-top">
            <span class="mg-oobe-opt-title">${p.title}</span>
            <span class="mg-oobe-opt-meta">${pCounts.groups} ομάδες</span>
          </span>
          <span class="mg-oobe-opt-sub">${p.badge}</span>
        </span>
      </button>
    `;
  }).join('');

  const slideInnerHtml = buildDatasetSlideInnerHtml(oobeSlideIdx);
  const dotsHtml = OOBE_PRESETS.map((p, idx) => `
    <button type="button" class="mg-oobe-dot${idx === oobeSlideIdx ? ' is-active' : ''}" data-oobe-dot="${idx}" aria-label="Προβολή διαφάνειας: ${p.title}" title="${p.title}"></button>
  `).join('');

  return `
    <div class="mg-oobe-backdrop"></div>
    <div class="mg-oobe-card">
      <div class="mg-oobe-header">
        <div class="mg-oobe-eyebrow">Βήμα 1 από 4 · Εργαλειοθήκη</div>
        <button type="button" class="mg-oobe-close" id="mg-oobe-close-x" title="Παράλειψη (Esc)" aria-label="Κλείσιμο">&times;</button>
      </div>
      <h2 class="mg-oobe-title" id="mg-oobe-title">🧰 Επιλογή Εργαλειοθήκης</h2>
      <p class="mg-oobe-subtitle">Οι διαφάνειες εναλλάσσονται αυτόματα για να συγκρίνετε τις διαφορές. Μπορείτε να το αλλάξετε αργότερα από τις Ρυθμίσεις.</p>
      <div class="mg-oobe-grid">
        <div class="mg-oobe-options" role="radiogroup" aria-label="Σετ Εργαλειοθήκης">${cardsHtml}</div>
        <div class="mg-oobe-showcase" aria-live="polite">
          <div class="mg-oobe-slide-slot" id="mg-oobe-slide-slot">${slideInnerHtml}</div>
          <div class="mg-oobe-slide-bar">
            <div class="mg-oobe-slide-nav">
              <button type="button" class="mg-oobe-nav-btn" id="mg-oobe-prev-slide" title="Προηγούμενη διαφάνεια" aria-label="Προηγούμενη διαφάνεια">&#8249;</button>
              <div class="mg-oobe-dots">${dotsHtml}</div>
              <button type="button" class="mg-oobe-nav-btn" id="mg-oobe-next-slide" title="Επόμενη διαφάνεια" aria-label="Επόμενη διαφάνεια">&#8250;</button>
            </div>
            <button type="button" class="mg-oobe-play-btn${oobeAutoPlaying ? ' is-playing' : ''}" id="mg-oobe-autoplay-toggle" aria-pressed="${oobeAutoPlaying}" title="${oobeAutoPlaying ? 'Παύση αυτόματης εναλλαγής διαφανειών' : 'Συνέχιση αυτόματης εναλλαγής διαφανειών'}">
              ${oobeAutoPlaying ? 'Παύση διαφανειών' : 'Αυτόματη προβολή'}
            </button>
          </div>
          <div class="mg-oobe-timer-track" aria-hidden="true">
            <div class="mg-oobe-timer-fill${oobeAutoPlaying && !prefersReducedMotion() ? ' is-animating' : ''}"></div>
          </div>
        </div>
      </div>
      <div class="mg-oobe-footer">
        <button type="button" class="mg-tut-btn mg-tut-btn-ghost" id="mg-oobe-skip">Παράλειψη</button>
        <button type="button" class="mg-tut-btn mg-tut-btn-primary" id="mg-oobe-confirm">Συνέχεια με «${activePreset.title}»</button>
      </div>
    </div>
  `;
}
