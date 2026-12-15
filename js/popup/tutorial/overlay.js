import { $, clamp } from '../../core/dom.js';

export function getCombinedVisibleRect(selectors) {
  if (!selectors || !selectors.length) return null;
  let minL = Infinity;
  let minT = Infinity;
  let maxR = -Infinity;
  let maxB = -Infinity;
  let found = 0;

  for (const sel of selectors) {
    const el = typeof sel === 'string' ? $(sel) : sel;
    if (!el) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
    const r = el.getBoundingClientRect();
    let left = r.left, top = r.top, right = r.right, bottom = r.bottom;
    const popupAncestor = el.closest?.('.panel-popup');
    if (popupAncestor && popupAncestor !== el) {
      const pr = popupAncestor.getBoundingClientRect();
      left = Math.max(left, pr.left);
      top = Math.max(top, pr.top);
      right = Math.min(right, pr.right);
      bottom = Math.min(bottom, pr.bottom);
    }
    if ((right - left) < 2 || (bottom - top) < 2) continue;
    minL = Math.min(minL, left);
    minT = Math.min(minT, top);
    maxR = Math.max(maxR, right);
    maxB = Math.max(maxB, bottom);
    found++;
  }
  if (!found) return null;
  return { left: minL, top: minT, right: maxR, bottom: maxB, width: maxR - minL, height: maxB - minT };
}

export function createTutorialOverlay() {
  const overlayEl = document.createElement('div');
  overlayEl.className = 'mg-tut-overlay';
  overlayEl.id = 'mg-tutorial-overlay';
  overlayEl.setAttribute('role', 'dialog');
  overlayEl.setAttribute('aria-modal', 'true');
  overlayEl.setAttribute('aria-labelledby', 'mg-tut-title');

  const backdropEl = document.createElement('div');
  backdropEl.className = 'mg-tut-backdrop';
  const spotlightEl = document.createElement('div');
  spotlightEl.className = 'mg-tut-spotlight';
  const cardEl = document.createElement('div');
  cardEl.className = 'mg-tut-card';

  overlayEl.append(backdropEl, spotlightEl, cardEl);
  overlayEl.addEventListener('click', e => e?.stopPropagation?.());
  document.body.appendChild(overlayEl);
  return { overlayEl, backdropEl, spotlightEl, cardEl };
}

export function positionCardAndSpotlight(els, step, hostRect = null) {
  const { overlayEl, backdropEl, spotlightEl, cardEl } = els;
  if (!overlayEl || !spotlightEl || !cardEl || !backdropEl) return;
  const vw = window.innerWidth || document.documentElement.clientWidth || 640;
  const vh = window.innerHeight || document.documentElement.clientHeight || 520;
  const rect = getCombinedVisibleRect(step.targets);

  cardEl.style.maxHeight = '';

  if (rect) {
    const pad = 5;
    const sLeft = clamp(rect.left - pad, 4, vw - 12);
    const sTop = clamp(rect.top - pad, 4, vh - 12);
    const sRight = clamp(rect.right + pad, sLeft + 8, vw - 4);
    const sBottom = clamp(rect.bottom + pad, sTop + 8, vh - 4);
    const sWidth = sRight - sLeft;
    const sHeight = sBottom - sTop;

    spotlightEl.style.display = 'block';
    spotlightEl.style.left = `${Math.round(sLeft)}px`;
    spotlightEl.style.top = `${Math.round(sTop)}px`;
    spotlightEl.style.width = `${Math.round(sWidth)}px`;
    spotlightEl.style.height = `${Math.round(sHeight)}px`;
    backdropEl.classList.remove('mg-tut-backdrop--full');

    cardEl.style.visibility = 'hidden';
    cardEl.style.display = 'flex';
    const cardRect = cardEl.getBoundingClientRect();
    const cw = cardRect.width || Math.min(340, vw - 24);
    const ch = cardRect.height || 190;
    const gap = 10;
    const margin = 8;
    const spaceBelow = vh - sBottom - margin;
    const spaceAbove = sTop - margin;
    const spaceLeft = sLeft - margin;
    const spaceRight = vw - sRight - margin;

    let top;
    let left = clamp(sLeft + sWidth / 2 - cw / 2, 10, Math.max(10, vw - cw - 10));
    if (spaceBelow >= ch + gap) {
      top = sBottom + gap;
    } else if (spaceAbove >= ch + gap) {
      top = sTop - ch - gap;
    } else if (spaceLeft >= cw + gap) {
      left = sLeft - cw - gap;
      top = clamp(sTop + sHeight / 2 - ch / 2, 10, Math.max(10, vh - ch - 10));
    } else if (spaceRight >= cw + gap) {
      left = sRight + gap;
      top = clamp(sTop + sHeight / 2 - ch / 2, 10, Math.max(10, vh - ch - 10));
    } else if (Math.max(spaceBelow, spaceAbove) >= 120 + gap) {
      const useBelow = spaceBelow >= spaceAbove;
      const bandAvail = Math.max(120, Math.floor((useBelow ? spaceBelow : spaceAbove) - gap));
      cardEl.style.maxHeight = `${bandAvail}px`;
      const clampedH = Math.min(ch, bandAvail);
      top = useBelow
        ? sBottom + gap
        : Math.max(margin, sTop - clampedH - gap);
    } else if (Math.max(spaceLeft, spaceRight) >= 200 + gap) {
      const useRight = spaceRight >= spaceLeft;
      const bandH = Math.max(120, vh - margin * 2);
      cardEl.style.maxHeight = `${bandH}px`;
      left = useRight ? (sRight + gap) : Math.max(margin, sLeft - cw - gap);
      top = margin;
    } else if (sHeight > vh * 0.72) {
      top = clamp((vh - ch) / 2, 10, Math.max(10, vh - ch - 10));
    } else {
      top = spaceBelow >= spaceAbove
        ? clamp(sBottom + gap, 10, Math.max(10, vh - ch - 10))
        : clamp(sTop - ch - gap, 10, Math.max(10, vh - ch - 10));
    }

    cardEl.style.left = `${Math.round(left)}px`;
    cardEl.style.top = `${Math.round(top)}px`;
    cardEl.style.visibility = 'visible';
  } else if (hostRect && Number.isFinite(hostRect.left) && Number.isFinite(hostRect.width)) {
    spotlightEl.style.display = 'none';
    backdropEl.classList.add('mg-tut-backdrop--full');
    cardEl.style.visibility = 'hidden';
    cardEl.style.display = 'flex';
    const cardRect = cardEl.getBoundingClientRect();
    const cw = cardRect.width || Math.min(350, vw - 24);
    const ch = cardRect.height || 200;
    const gap = 12;
    const anchorBottom = Math.max(0, Number(hostRect.bottom) || 0);
    const top = clamp(anchorBottom + gap, 10, Math.max(10, vh - ch - 12));
    const centerX = Number(hostRect.left) + Number(hostRect.width) / 2;
    const left = clamp(centerX - cw / 2, 12, Math.max(12, vw - cw - 12));
    cardEl.style.left = `${Math.round(left)}px`;
    cardEl.style.top = `${Math.round(top)}px`;
    cardEl.style.visibility = 'visible';
  } else {
    spotlightEl.style.display = 'none';
    backdropEl.classList.add('mg-tut-backdrop--full');
    cardEl.style.visibility = 'hidden';
    cardEl.style.display = 'flex';
    const cardRect = cardEl.getBoundingClientRect();
    const cw = cardRect.width || Math.min(350, vw - 24);
    const ch = cardRect.height || 200;
    cardEl.style.left = `${Math.round(Math.max(12, (vw - cw) / 2))}px`;
    cardEl.style.top = `${Math.round(Math.max(12, (vh - ch) / 2))}px`;
    cardEl.style.visibility = 'visible';
  }
}

export function renderStepCardHtml(cardEl, step, idx, total, { isOnboardingStep = false, canGoBackFromFirst = false, onClose, onPrev, onNext }) {
  if (!cardEl) return;
  const isFirst = idx === 0;
  const isLast = idx === total - 1;
  const showPrev = !isFirst || Boolean(isOnboardingStep && canGoBackFromFirst);
  const chipsHtml = (step.shortcuts || []).map(sc => `<span class="mg-tut-kbd">${sc}</span>`).join('');
  const badgeText = isOnboardingStep
    ? `Βήμα 4 από 4 · Οδηγός ${idx + 1} / ${total}`
    : `Οδηγός ${idx + 1} / ${total}`;

  cardEl.innerHTML = `
    <div class="mg-tut-head">
      <span class="mg-tut-badge">${badgeText}</span>
      <button type="button" class="mg-tut-skip-x" id="mg-tut-close-x" title="Παράλειψη οδηγού (Esc)" aria-label="Κλείσιμο οδηγού">&times;</button>
    </div>
    <h3 class="mg-tut-title" id="mg-tut-title">${step.title}</h3>
    <p class="mg-tut-body">${step.body}</p>
    ${chipsHtml ? `<div class="mg-tut-kbds">${chipsHtml}</div>` : ''}
    <div class="mg-tut-progress" aria-hidden="true">
      <div class="mg-tut-progress-bar" style="width:${Math.round(((idx + 1) / total) * 100)}%"></div>
    </div>
    <div class="mg-tut-actions">
      <button type="button" class="mg-tut-btn mg-tut-btn-ghost" id="mg-tut-skip">Παράλειψη</button>
      <div class="mg-tut-nav-btns">
        ${showPrev ? '<button type="button" class="mg-tut-btn mg-tut-btn-ghost" id="mg-tut-prev">Προηγούμενο</button>' : ''}
        <button type="button" class="mg-tut-btn mg-tut-btn-primary" id="mg-tut-next">${isLast ? 'Τέλος' : 'Επόμενο'}</button>
      </div>
    </div>
  `;

  const stopAnd = fn => e => {
    e?.stopPropagation?.();
    fn();
  };
  $('#mg-tut-close-x')?.addEventListener('click', stopAnd(() => onClose(true)));
  $('#mg-tut-skip')?.addEventListener('click', stopAnd(() => onClose(true)));
  $('#mg-tut-prev')?.addEventListener('click', stopAnd(onPrev));
  $('#mg-tut-next')?.addEventListener('click', stopAnd(() => onNext(isLast)));
}
