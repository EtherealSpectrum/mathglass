(() => {
  'use strict';

  const OVERRIDE_CLASS = 'mg-math-override';
  const SKIP_TAGS = new Set([
    'SCRIPT',
    'STYLE',
    'NOSCRIPT',
    'TEXTAREA',
    'INPUT',
    'SELECT',
    'OPTION',
    'CODE',
    'PRE',
    'KBD',
    'SAMP',
    'SVG',
    'MJX-CONTAINER',
    'TITLE',
  ]);

  function isTargetOverrideUrl(rawUrl) {
    try {
      const u = new URL(rawUrl, 'https://www.mathematica.gr');
      if (u.protocol !== 'https:' || u.hostname !== 'www.mathematica.gr') return false;
      if (u.pathname === '/forum/' && u.search === '') return true;
      if (u.pathname === '/forum/viewtopic.php') {
        return u.searchParams.has('p') && String(u.searchParams.get('p') || '').trim().length > 0;
      }
      if (u.pathname === '/forum/posting.php') {
        return (
          u.searchParams.get('mode') === 'reply' &&
          u.searchParams.has('t') &&
          String(u.searchParams.get('t') || '').trim().length > 0
        );
      }
      return false;
    } catch {
      return false;
    }
  }

  function isEscapedAt(str, index) {
    let slashes = 0;
    for (let i = index - 1; i >= 0 && str[i] === '\\'; i--) {
      slashes++;
    }
    return slashes % 2 === 1;
  }

  function findClosingDoubleDollar(str, startIdx) {
    for (let i = startIdx; i < str.length - 1; i++) {
      if (str[i] === '$' && str[i + 1] === '$' && !isEscapedAt(str, i)) {
        return i;
      }
    }
    return -1;
  }

  function findClosingSingleDollar(str, startIdx) {
    for (let i = startIdx; i < str.length; i++) {
      const ch = str[i];
      if (ch === '\n' || ch === '\r') return -1;
      if (ch === '$' && !isEscapedAt(str, i)) {
        if (str[i + 1] === '$') {
          i++;
          continue;
        }
        return i;
      }
    }
    return -1;
  }

  function tokenizeMathText(input) {
    const str = String(input ?? '');
    if (!str) return [];
    const hasDollar = str.includes('$');
    const hasTexTag = /\[tex\]/i.test(str);
    if (!hasDollar && !hasTexTag) return [{ type: 'text', value: str }];

    const tokens = [];
    let cursor = 0;
    let textBuf = '';

    const flushText = () => {
      if (textBuf) {
        tokens.push({ type: 'text', value: textBuf });
        textBuf = '';
      }
    };

    while (cursor < str.length) {
      const ch = str[cursor];

      // Check [tex]...[/tex]
      if ((ch === '[' || ch === '[') && /^\[tex\]/i.test(str.slice(cursor, cursor + 5))) {
        const restLower = str.slice(cursor + 5).toLowerCase();
        const closeRel = restLower.indexOf('[/tex]');
        if (closeRel !== -1) {
          const formula = str.slice(cursor + 5, cursor + 5 + closeRel);
          if (formula.trim().length > 0) {
            flushText();
            tokens.push({
              type: 'math',
              value: formula.trim(),
              display: false,
              delimiter: 'tex',
            });
            cursor += 5 + closeRel + 6;
            continue;
          }
        }
      }

      // Handle escaped \$ cleanly without starting math
      if (ch === '\\' && str[cursor + 1] === '$') {
        textBuf += '\\$';
        cursor += 2;
        continue;
      }

      // Check $$...$$
      if (ch === '$' && str[cursor + 1] === '$') {
        const closeIdx = findClosingDoubleDollar(str, cursor + 2);
        if (closeIdx !== -1) {
          const formula = str.slice(cursor + 2, closeIdx);
          if (formula.trim().length > 0) {
            flushText();
            tokens.push({
              type: 'math',
              value: formula.trim(),
              display: true,
              delimiter: '$$',
            });
            cursor = closeIdx + 2;
            continue;
          }
        }
        textBuf += '$$';
        cursor += 2;
        continue;
      }

      // Check $...$
      if (ch === '$') {
        const closeIdx = findClosingSingleDollar(str, cursor + 1);
        if (closeIdx !== -1) {
          const formula = str.slice(cursor + 1, closeIdx);
          if (formula.trim().length > 0) {
            flushText();
            tokens.push({
              type: 'math',
              value: formula.trim(),
              display: false,
              delimiter: '$',
            });
            cursor = closeIdx + 1;
            continue;
          }
        }
      }

      textBuf += ch;
      cursor++;
    }

    flushText();
    return tokens;
  }

  function ensureMathJaxStylesheet(doc = document) {
    if (!doc) return;
    if (doc.getElementById('MJX-SVG-styles')) return;
    const mj = (typeof window !== 'undefined' && window.MathJax) || (typeof globalThis !== 'undefined' && globalThis.MathJax);
    if (!mj || typeof mj.svgStylesheet !== 'function') return;
    try {
      const sheet = mj.svgStylesheet();
      if (sheet && (doc.head || doc.documentElement)) {
        (doc.head || doc.documentElement).appendChild(sheet);
      }
    } catch { }
  }

  function removeResidualKatexAssets(doc = document) {
    if (!doc?.querySelectorAll) return;
    try {
      doc.querySelectorAll('link[href*="katex"], script[src*="katex"]').forEach(el => {
        try {
          if (el.tagName === 'LINK') el.disabled = true;
          el.remove();
        } catch { }
      });
    } catch { }
  }

  function renderFormulaToNode(formula, displayMode, doc = document) {
    const mj = (typeof window !== 'undefined' && window.MathJax) || (typeof globalThis !== 'undefined' && globalThis.MathJax);
    if (!mj || typeof mj.tex2svg !== 'function') return null;
    ensureMathJaxStylesheet(doc);
    return mj.tex2svg(String(formula ?? ''), { display: Boolean(displayMode) });
  }

  function renderTexintegrElement(el, doc = document) {
    if (!el) return false;
    const formula = el.getAttribute('data-formula');
    if (formula === null) return false;

    const alreadyRendered =
      el.getAttribute('data-mg-rendered') === '1' &&
      el.getAttribute('data-mg-formula') === formula &&
      el.querySelector?.('mjx-container[jax="SVG"]');
    if (alreadyRendered) return false;

    const display = el.getAttribute('data-display') === 'true';
    try {
      const mjxNode = renderFormulaToNode(formula, display, doc);
      if (!mjxNode) return false;
      if (el.style) {
        try {
          if (el.style.color === 'red') el.style.color = '';
          el.style.removeProperty?.('color');
        } catch { }
      }
      el.textContent = '';
      el.appendChild(mjxNode);
      el.classList?.add?.(OVERRIDE_CLASS);
      el.setAttribute('data-mg-rendered', '1');
      el.setAttribute('data-mg-formula', formula);
      return true;
    } catch {
      return false;
    }
  }

  function hasMathJaxError(mjxNode) {
    if (!mjxNode) return true;
    try {
      if (typeof mjxNode.querySelector === 'function') {
        if (mjxNode.querySelector('mjx-merror, [data-mml-node="merror"]')) return true;
      }
      const html = mjxNode.outerHTML || '';
      if (html) {
        if ((/data-mml-node=["']merror["']|<mjx-merror/i).test(html)) return true;
      } else {
        const stack = [mjxNode];
        while (stack.length > 0) {
          const cur = stack.pop();
          if (!cur || cur.nodeType !== 1) continue;
          if (cur.tagName === 'MJX-MERROR' || cur.getAttribute?.('data-mml-node') === 'merror') {
            return true;
          }
          const ch = cur.childNodes || cur.children || [];
          for (let i = 0; i < ch.length; i++) stack.push(ch[i]);
        }
      }
    } catch { }
    return false;
  }

  function isLatexrenderImage(el) {
    if (!el || el.nodeType !== 1 || el.tagName !== 'IMG') return false;
    const src = String(el.getAttribute?.('src') || el.src || '').trim();
    if (!src) return false;
    return /latexrender\/pictures\//i.test(src);
  }

  function extractLatexrenderFormula(imgEl) {
    if (!imgEl) return '';
    const title = imgEl.getAttribute?.('title');
    if (title !== null && title !== undefined && String(title).trim().length > 0) {
      return String(title).trim();
    }
    const alt = imgEl.getAttribute?.('alt');
    if (alt !== null && alt !== undefined && String(alt).trim().length > 0) {
      return String(alt).trim();
    }
    return '';
  }

  function renderLatexrenderImageElement(imgEl, doc = document) {
    if (!isLatexrenderImage(imgEl)) return false;
    if (imgEl.getAttribute?.('data-mg-rendered') === '1') return false;
    const parent = imgEl.parentNode;
    if (!parent) return false;

    const formula = extractLatexrenderFormula(imgEl);
    if (!formula) return false;

    try {
      const mjxNode = renderFormulaToNode(formula, false, doc);
      if (!mjxNode || hasMathJaxError(mjxNode)) return false;

      const wrap = doc.createElement('span');
      wrap.className = `${OVERRIDE_CLASS} mg-tex-inline`;
      wrap.setAttribute('data-mg-rendered', '1');
      wrap.setAttribute('data-formula', formula);
      wrap.setAttribute('data-mg-formula', formula);
      wrap.setAttribute('data-mg-source', 'latexrender-img');
      wrap.setAttribute('data-display', 'false');
      wrap.appendChild(mjxNode);

      parent.insertBefore(wrap, imgEl);
      parent.removeChild(imgEl);
      return true;
    } catch {
      return false;
    }
  }

  function shouldSkipElement(el) {
    if (!el || el.nodeType !== 1) return false;
    if (SKIP_TAGS.has(el.tagName)) return true;
    if (el.id === 'mathglass-inline-panel' || el.id === 'mg-source-popup' || el.id === 'search-box' || el.id === 'MJX-SVG-styles') return true;
    if (el.classList?.contains?.('texintegr-katex')) return true;
    if (el.classList?.contains?.(OVERRIDE_CLASS)) return true;
    if (el.classList?.contains?.('mgi-header')) return true;
    if (el.classList?.contains?.('codebox')) return true;
    if (el.getAttribute?.('contenteditable') === 'true') return true;
    return false;
  }

  function hasSkippedAncestor(node, boundaryRoot) {
    let cur = node?.parentNode;
    while (cur && cur !== boundaryRoot) {
      if (cur.nodeType === 1 && shouldSkipElement(cur)) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  function collectLatexrenderImages(root) {
    const out = [];
    if (!root) return out;
    if (isLatexrenderImage(root)) {
      if (!hasSkippedAncestor(root, null)) out.push(root);
      return out;
    }
    if (root.nodeType === 1 && shouldSkipElement(root)) return out;
    const walk = node => {
      const children = node.childNodes || node.children || [];
      for (let i = 0; i < children.length; i++) {
        const ch = children[i];
        if (!ch || ch.nodeType !== 1) continue;
        if (shouldSkipElement(ch)) continue;
        if (isLatexrenderImage(ch)) {
          out.push(ch);
          continue;
        }
        walk(ch);
      }
    };
    walk(root);
    return out;
  }

  function collectMathTextNodes(root) {
    const out = [];
    if (!root) return out;
    const walk = node => {
      if (!node) return;
      if (node.nodeType === 3) {
        const val = node.nodeValue ?? node.textContent ?? '';
        if (val && (val.includes('$') || /\[tex\]/i.test(val))) {
          if (!hasSkippedAncestor(node, root.parentNode)) {
            out.push(node);
          }
        }
        return;
      }
      if (node.nodeType === 1 && shouldSkipElement(node)) return;
      const children = node.childNodes || node.children || [];
      for (let i = 0; i < children.length; i++) {
        walk(children[i]);
      }
    };
    walk(root);
    return out;
  }

  function renderTextNode(textNode, doc = document) {
    const parent = textNode?.parentNode;
    if (!parent) return false;
    const raw = textNode.nodeValue ?? textNode.textContent ?? '';
    const tokens = tokenizeMathText(raw);
    if (!tokens.some(t => t.type === 'math')) return false;

    const nodes = [];
    for (const token of tokens) {
      if (token.type === 'text') {
        nodes.push(doc.createTextNode(token.value));
        continue;
      }
      const mjxNode = renderFormulaToNode(token.value, token.display, doc);
      if (!mjxNode) {
        const prefix = token.delimiter === 'tex' ? '[tex]' : token.delimiter;
        const suffix = token.delimiter === 'tex' ? '[/tex]' : token.delimiter;
        nodes.push(doc.createTextNode(prefix + token.value + suffix));
        continue;
      }
      const wrap = doc.createElement('span');
      wrap.className = `${OVERRIDE_CLASS} ${token.display ? 'mg-tex-display' : 'mg-tex-inline'}`;
      wrap.setAttribute('data-mg-rendered', '1');
      wrap.setAttribute('data-formula', token.value);
      wrap.setAttribute('data-mg-formula', token.value);
      wrap.setAttribute('data-mg-delimiter', token.delimiter || '$');
      wrap.setAttribute('data-display', token.display ? 'true' : 'false');
      wrap.appendChild(mjxNode);
      nodes.push(wrap);
    }

    for (const n of nodes) {
      parent.insertBefore(n, textNode);
    }
    parent.removeChild(textNode);
    return true;
  }

  function scanAndRender(rootNode, doc = document) {
    const scope = rootNode || doc.body || doc.documentElement;
    if (!scope) return { texintegrCount: 0, latexrenderImgCount: 0, textCount: 0 };

    removeResidualKatexAssets(doc);
    ensureMathJaxStylesheet(doc);

    let texintegrCount = 0;
    if (scope.classList?.contains?.('texintegr-katex')) {
      if (renderTexintegrElement(scope, doc)) texintegrCount++;
    }
    if (typeof scope.querySelectorAll === 'function') {
      scope.querySelectorAll('.texintegr-katex').forEach(el => {
        if (renderTexintegrElement(el, doc)) texintegrCount++;
      });
    }

    let latexrenderImgCount = 0;
    const latexrenderImages = collectLatexrenderImages(scope);
    for (const imgEl of latexrenderImages) {
      if (renderLatexrenderImageElement(imgEl, doc)) latexrenderImgCount++;
    }

    let textCount = 0;
    if (!shouldSkipElement(scope)) {
      const textNodes = collectMathTextNodes(scope);
      for (const tn of textNodes) {
        if (renderTextNode(tn, doc)) textCount++;
      }
    }

    return { texintegrCount, latexrenderImgCount, textCount };
  }

  function buildSourcePayloads(formula) {
    const raw = String(formula ?? '').trim();
    return {
      raw,
      bbcode: raw ? `[tex]${raw}[/tex]` : '',
    };
  }

  if (typeof window !== 'undefined') {
    window.__mathglassOverrideHelpers = {
      isTargetOverrideUrl,
      tokenizeMathText,
      renderFormulaToNode,
      renderTexintegrElement,
      isLatexrenderImage,
      renderLatexrenderImageElement,
      scanAndRender,
      removeResidualKatexAssets,
      ensureMathJaxStylesheet,
      buildSourcePayloads,
    };
  }

  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  if (!isTargetOverrideUrl(window.location.href)) return;
  if (window.__mathglassOverrideMounted) return;
  window.__mathglassOverrideMounted = true;

  let isRendering = false;
  let scheduledTimer = null;
  const pendingRoots = new Set();

  function flushRenderQueue() {
    scheduledTimer = null;
    if (isRendering) return;
    const mj = window.MathJax;
    if (!mj || typeof mj.tex2svg !== 'function') return;

    isRendering = true;
    try {
      const roots = Array.from(pendingRoots);
      pendingRoots.clear();
      if (roots.length === 0) {
        scanAndRender(document.body || document.documentElement, document);
      } else {
        for (const root of roots) {
          if (root && document.contains?.(root)) {
            scanAndRender(root, document);
          }
        }
      }
    } finally {
      isRendering = false;
    }
  }

  function scheduleScan(targetNode) {
    if (targetNode) pendingRoots.add(targetNode);
    if (scheduledTimer !== null) return;
    scheduledTimer = setTimeout(flushRenderQueue, 32);
  }

  let sourcePopupEl = null;
  let sourceActiveEl = null;
  let sourcePinned = false;
  let sourceShowTimer = null;
  let sourceHideTimer = null;
  let pointerInsidePopup = false;
  let pointerDownInPopup = false;
  let suppressOutsideClickUntil = 0;
  let lastPointer = { x: -1, y: -1, hasCoords: false };

  function clearSourceTimers() {
    if (sourceShowTimer) { clearTimeout(sourceShowTimer); sourceShowTimer = null; }
    if (sourceHideTimer) { clearTimeout(sourceHideTimer); sourceHideTimer = null; }
  }

  function isPopupActive() {
    return Boolean(sourcePopupEl?.classList?.contains?.('active'));
  }

  function isPointInsideRect(rect, x, y, pad = 0) {
    if (!rect || !Number.isFinite(x) || !Number.isFinite(y)) return false;
    return (
      x >= rect.left - pad &&
      x <= rect.right + pad &&
      y >= rect.top - pad &&
      y <= rect.bottom + pad
    );
  }

  function hasSelectionInsidePopup() {
    if (!sourcePopupEl || typeof window.getSelection !== 'function') return false;
    try {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !String(sel).trim()) return false;
      return Boolean(
        (sel.anchorNode && sourcePopupEl.contains(sel.anchorNode)) ||
        (sel.focusNode && sourcePopupEl.contains(sel.focusNode))
      );
    } catch {
      return false;
    }
  }

  function isPointerInsidePopup(x = lastPointer.x, y = lastPointer.y, pad = 0) {
    if (!isPopupActive() || !sourcePopupEl) return false;
    if (pointerInsidePopup || pointerDownInPopup) return true;
    try {
      if (sourcePopupEl.matches?.(':hover')) return true;
    } catch { }
    if (lastPointer.hasCoords || (Number.isFinite(x) && Number.isFinite(y) && x >= 0 && y >= 0)) {
      const pr = sourcePopupEl.getBoundingClientRect?.();
      if (pr && pr.width > 0 && pr.height > 0 && isPointInsideRect(pr, x, y, pad)) {
        return true;
      }
    }
    return false;
  }

  function isPointInBridgeCorridor(x, y) {
    if (!isPopupActive() || !sourceActiveEl || !sourcePopupEl) return false;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    const r = sourceActiveEl.getBoundingClientRect?.();
    const pr = sourcePopupEl.getBoundingClientRect?.();
    if (!r || !pr || r.width <= 0 || pr.width <= 0) return false;
    const minX = Math.min(r.left, pr.left) - 4;
    const maxX = Math.max(r.right, pr.right) + 4;
    if (x < minX || x > maxX) return false;
    if (pr.top >= r.bottom && pr.top - r.bottom <= 16) {
      return y >= r.bottom - 2 && y <= pr.top + 2;
    }
    if (r.top >= pr.bottom && r.top - pr.bottom <= 16) {
      return y >= pr.bottom - 2 && y <= r.top + 2;
    }
    return false;
  }

  function scheduleHideSourcePopup(delay = 360) {
    clearTimeout(sourceHideTimer);
    sourceHideTimer = setTimeout(() => {
      sourceHideTimer = null;
      if (sourcePinned) return;
      if (pointerDownInPopup || isPointerInsidePopup() || hasSelectionInsidePopup()) return;
      if (sourceActiveEl?.matches?.(':hover')) return;
      hideSourcePopup();
    }, delay);
  }

  function copyFormulaText(text, btn) {
    const str = String(text ?? '');
    if (!str) return;
    const markCopied = () => {
      if (!btn) return;
      const orig = btn.dataset.origLabel || btn.textContent;
      btn.dataset.origLabel = orig;
      btn.textContent = 'Αντιγράφηκε ✓';
      clearTimeout(btn._copyTimer);
      btn._copyTimer = setTimeout(() => { btn.textContent = orig; }, 1400);
    };
    const fallbackCopy = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = str;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        markCopied();
      } catch { }
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(str).then(markCopied).catch(fallbackCopy);
    } else {
      fallbackCopy();
    }
  }

  function hideSourcePopup() {
    clearSourceTimers();
    sourcePinned = false;
    pointerInsidePopup = false;
    pointerDownInPopup = false;
    if (sourceActiveEl) {
      sourceActiveEl.classList?.remove?.('mg-source-active');
      sourceActiveEl = null;
    }
    if (sourcePopupEl) {
      sourcePopupEl.classList.remove('active');
    }
  }

  function ensureSourcePopup() {
    if (sourcePopupEl && document.body?.contains(sourcePopupEl)) return sourcePopupEl;
    const pop = document.createElement('div');
    pop.id = 'mg-source-popup';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Πηγαίος κώδικας μαθηματικής έκφρασης');
    pop.innerHTML = `
      <div class="mg-src-head">
        <span>Πηγαίος κώδικας LaTeX</span>
        <button type="button" class="mg-src-close" aria-label="Κλείσιμο">&times;</button>
      </div>
      <div class="mg-src-block">
        <div class="mg-src-row">
          <span class="mg-src-label">LaTeX</span>
          <button type="button" class="mg-src-copy" data-copy-kind="raw">Αντιγραφή LaTeX</button>
        </div>
        <code class="mg-src-code" id="mg-src-raw"></code>
      </div>
      <div class="mg-src-block">
        <div class="mg-src-row">
          <span class="mg-src-label">BBCode ([tex])</span>
          <button type="button" class="mg-src-copy" data-copy-kind="bbcode">Αντιγραφή [tex]</button>
        </div>
        <code class="mg-src-code" id="mg-src-bbcode"></code>
      </div>
    `;
    pop.addEventListener('pointerenter', e => {
      if (e.pointerType === 'touch') return;
      pointerInsidePopup = true;
      clearSourceTimers();
    });
    pop.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') return;
      lastPointer = { x: e.clientX, y: e.clientY, hasCoords: true };
      pointerInsidePopup = true;
      clearSourceTimers();
    });
    pop.addEventListener('pointerdown', () => {
      pointerDownInPopup = true;
      pointerInsidePopup = true;
      clearSourceTimers();
    });
    pop.addEventListener('pointerleave', e => {
      if (sourcePinned || e.pointerType === 'touch' || pointerDownInPopup) return;
      const pr = pop.getBoundingClientRect?.();
      if (pr && Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
        if (e.clientX > pr.left + 1 && e.clientX < pr.right - 1 && e.clientY > pr.top + 1 && e.clientY < pr.bottom - 1) {
          pointerInsidePopup = true;
          return;
        }
      }
      pointerInsidePopup = false;
      const related = e.relatedTarget;
      if (related && sourceActiveEl?.contains?.(related)) return;
      if (hasSelectionInsidePopup()) return;
      scheduleHideSourcePopup(320);
    });
    pop.querySelector('.mg-src-close')?.addEventListener('click', e => {
      e.stopPropagation();
      hideSourcePopup();
    });
    pop.querySelectorAll('.mg-src-copy').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const kind = btn.getAttribute('data-copy-kind');
        const target = kind === 'bbcode' ? pop.querySelector('#mg-src-bbcode') : pop.querySelector('#mg-src-raw');
        copyFormulaText(target?.textContent || '', btn);
      });
    });
    (document.body || document.documentElement).appendChild(pop);
    sourcePopupEl = pop;
    return pop;
  }

  function showSourcePopupFor(el, pinned = false) {
    if (!el) return;
    const formula = el.getAttribute('data-mg-formula') || el.getAttribute('data-formula') || '';
    const { raw, bbcode } = buildSourcePayloads(formula);
    if (!raw) return;

    const pop = ensureSourcePopup();
    if (sourceActiveEl && sourceActiveEl !== el) {
      sourceActiveEl.classList.remove('mg-source-active');
    }
    sourceActiveEl = el;
    sourceActiveEl.classList.add('mg-source-active');
    sourcePinned = Boolean(pinned);

    const rawEl = pop.querySelector('#mg-src-raw');
    const bbEl = pop.querySelector('#mg-src-bbcode');
    if (rawEl) rawEl.textContent = raw;
    if (bbEl) bbEl.textContent = bbcode;

    pop.classList.add('active');
    const GAP = 4;
    const r = el.getBoundingClientRect();
    const pr = pop.getBoundingClientRect();
    const vw = window.innerWidth || document.documentElement.clientWidth || 1024;
    const vh = window.innerHeight || document.documentElement.clientHeight || 768;
    let left = Math.max(8, Math.min(r.left, vw - pr.width - 8));
    let top = r.bottom + GAP;
    if (top + pr.height > vh - 8 && r.top - pr.height - GAP >= 8) {
      top = r.top - pr.height - GAP;
    } else if (top + pr.height > vh - 8) {
      top = Math.max(8, vh - pr.height - 8);
    }
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
    if (lastPointer.hasCoords) {
      const finalRect = pop.getBoundingClientRect?.();
      pointerInsidePopup = Boolean(finalRect && isPointInsideRect(finalRect, lastPointer.x, lastPointer.y));
    }
  }

  function installSourcePopupListeners() {
    if (window.__mathglassSourcePopupBound) return;
    if (typeof document.addEventListener !== 'function') return;
    window.__mathglassSourcePopupBound = true;

    document.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') return;
      lastPointer = { x: e.clientX, y: e.clientY, hasCoords: true };
      if (!isPopupActive() || !sourcePopupEl) return;
      const pr = sourcePopupEl.getBoundingClientRect?.();
      if (pr && isPointInsideRect(pr, e.clientX, e.clientY)) {
        pointerInsidePopup = true;
        clearSourceTimers();
        return;
      }
      if (!pointerDownInPopup && pointerInsidePopup) {
        pointerInsidePopup = false;
        if (!sourcePinned && !sourceActiveEl?.matches?.(':hover') && !hasSelectionInsidePopup()) {
          scheduleHideSourcePopup(320);
        }
        return;
      }
      if (sourceHideTimer && !sourcePinned && isPointInBridgeCorridor(e.clientX, e.clientY)) {
        scheduleHideSourcePopup(400);
      }
    }, { passive: true, capture: true });

    const finishPopupPointerDown = e => {
      if (!pointerDownInPopup) return;
      pointerDownInPopup = false;
      const pr = sourcePopupEl?.getBoundingClientRect?.();
      const inside = Boolean(pr && Number.isFinite(e?.clientX) && Number.isFinite(e?.clientY) && isPointInsideRect(pr, e.clientX, e.clientY));
      pointerInsidePopup = inside;
      if (!inside) {
        suppressOutsideClickUntil = Date.now() + 160;
        if (!sourcePinned && !hasSelectionInsidePopup() && !sourceActiveEl?.matches?.(':hover')) {
          scheduleHideSourcePopup(320);
        }
      }
    };
    window.addEventListener?.('pointerup', finishPopupPointerDown, true);
    window.addEventListener?.('pointercancel', finishPopupPointerDown, true);

    document.addEventListener('pointerover', e => {
      if (e.pointerType === 'touch') return;
      if (Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
        lastPointer = { x: e.clientX, y: e.clientY, hasCoords: true };
      }
      if (sourcePopupEl?.contains(e.target)) {
        pointerInsidePopup = true;
        clearSourceTimers();
        return;
      }
      if (isPointerInsidePopup(e.clientX, e.clientY)) return;
      const target = e.target?.closest?.(`.${OVERRIDE_CLASS}`);
      if (!target) return;
      if (sourceHideTimer) { clearTimeout(sourceHideTimer); sourceHideTimer = null; }
      if (isPopupActive() && sourceActiveEl === target) return;
      clearTimeout(sourceShowTimer);
      sourceShowTimer = setTimeout(() => {
        if (isPointerInsidePopup()) return;
        if (!sourcePinned || sourceActiveEl === target) showSourcePopupFor(target, sourcePinned);
      }, 140);
    }, true);

    document.addEventListener('pointerout', e => {
      if (e.pointerType === 'touch' || sourcePinned) return;
      const target = e.target?.closest?.(`.${OVERRIDE_CLASS}`);
      if (!target) return;
      const related = e.relatedTarget;
      if (related && (target.contains(related) || sourcePopupEl?.contains(related))) return;
      if (isPointerInsidePopup(e.clientX, e.clientY)) return;
      clearTimeout(sourceShowTimer);
      if (isPopupActive() && sourceActiveEl === target) {
        scheduleHideSourcePopup(420);
      }
    }, true);

    document.addEventListener('pointerleave', () => {
      lastPointer.hasCoords = false;
      if (!sourcePinned && !pointerDownInPopup && isPopupActive() && !hasSelectionInsidePopup()) {
        pointerInsidePopup = false;
        scheduleHideSourcePopup(260);
      }
    });

    document.addEventListener('click', e => {
      if (sourcePopupEl?.contains(e.target)) return;
      if (Date.now() < suppressOutsideClickUntil) return;
      const target = e.target?.closest?.(`.${OVERRIDE_CLASS}`);
      if (target) {
        if (sourcePinned && sourceActiveEl === target && isPopupActive()) {
          hideSourcePopup();
        } else {
          showSourcePopupFor(target, true);
        }
        return;
      }
      if (isPopupActive()) hideSourcePopup();
    }, true);

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && isPopupActive()) hideSourcePopup();
    }, true);

    window.addEventListener?.('scroll', e => {
      if (!isPopupActive()) return;
      if (e?.target && (e.target === sourcePopupEl || sourcePopupEl?.contains?.(e.target))) return;
      if (sourcePinned || pointerDownInPopup || isPointerInsidePopup()) return;
      hideSourcePopup();
    }, { passive: true, capture: true });
  }

  function startOverride() {
    isRendering = true;
    try {
      scanAndRender(document.body || document.documentElement, document);
    } finally {
      isRendering = false;
    }
    installSourcePopupListeners();

    if (typeof MutationObserver === 'function' && (document.body || document.documentElement)) {
      const observer = new MutationObserver(mutations => {
        if (isRendering) return;
        for (const m of mutations) {
          if (!m.addedNodes || m.addedNodes.length === 0) continue;
          const targetEl = m.target?.nodeType === 1 ? m.target : m.target?.parentElement;
          if (targetEl?.closest?.('#mathglass-inline-panel, #mg-source-popup, mjx-container, .mg-math-override, #MJX-SVG-styles')) {
            continue;
          }
          for (const node of m.addedNodes) {
            if (!node) continue;
            if (node.nodeType === 1) {
              if (node.id === 'mathglass-inline-panel' || node.id === 'mg-source-popup' || node.id === 'MJX-SVG-styles' || node.tagName === 'MJX-CONTAINER' || node.classList?.contains?.(OVERRIDE_CLASS)) {
                continue;
              }
              scheduleScan(node);
            } else if (node.nodeType === 3) {
              const val = node.nodeValue || '';
              if (val.includes('$') || /\[tex\]/i.test(val)) {
                scheduleScan(targetEl || document.body);
              }
            }
          }
        }
      });
      observer.observe(document.body || document.documentElement, {
        childList: true,
        subtree: true,
      });
      window.__mathglassOverrideObserver = observer;
    }
  }

  function bootWhenMathJaxReady() {
    const mj = window.MathJax;
    if (mj && typeof mj.tex2svg === 'function') {
      startOverride();
      return;
    }
    if (mj?.startup?.promise && typeof mj.startup.promise.then === 'function') {
      mj.startup.promise.then(() => startOverride()).catch(() => { });
      return;
    }
    startOverride();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootWhenMathJaxReady, { once: true });
  } else {
    bootWhenMathJaxReady();
  }
})();
