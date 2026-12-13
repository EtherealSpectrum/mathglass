import '../pdfjs-polyfills.js';
import { isPureTikzDocument, splitTikzSegments, renderTikzToSvg, buildTikzSvgDataUrl } from '../tikz/index.js';
import { getPdfJs, PREVIEW_PDF_SCALE, renderPdfBytesToImage } from './pdf-raster.js';
import {
  buildBusyTexDocument,
  colorToRgbTuple,
  parseBusyTexLogError,
  parseMgBoxMetrics,
  resolveRootAssetUrl,
} from './tex-document.js';

const BUSYTEX_BASE_PATH = resolveRootAssetUrl('lib/busytex', '../../../lib/busytex');
const PRELOAD_PACKAGES = [`${BUSYTEX_BASE_PATH}/texlive-basic.js`];
const CACHE_MAX = 200;

const previewCache = new Map();
const inFlightMap = new Map();

let runnerInstance = null;
let pdfLatexInstance = null;
let initPromise = null;
let compileMutex = Promise.resolve();

const progressSubscribers = new Set();
let progressState = {
  status: 'idle',
  percent: 0,
  phase: 'idle',
  label: '',
  error: null,
};

let compileTickerId = null;
let compileRunSeq = 0;

function emitProgress(patch) {
  progressState = { ...progressState, ...patch };
  const snapshot = { ...progressState };
  for (const fn of progressSubscribers) {
    try { fn(snapshot); } catch { }
  }
}

export function getBusyTexProgress() {
  return { ...progressState };
}

export function subscribeBusyTexProgress(fn) {
  if (typeof fn !== 'function') return () => {};
  progressSubscribers.add(fn);
  try { fn({ ...progressState }); } catch { }
  return () => progressSubscribers.delete(fn);
}

export function clearBusyTexCache() {
  previewCache.clear();
}

function stopCompileTicker() {
  if (compileTickerId !== null) {
    clearInterval(compileTickerId);
    compileTickerId = null;
  }
}

function startCompileTicker(runSeq, label = 'Μεταγλώττιση BusyTeX…') {
  stopCompileTicker();
  const startedAt = Date.now();
  emitProgress({ status: 'compiling', phase: 'compiling', percent: 15, label, error: null });
  compileTickerId = setInterval(() => {
    if (runSeq !== compileRunSeq) {
      stopCompileTicker();
      return;
    }
    const elapsed = Date.now() - startedAt;
    const p = 15 + Math.round(63 * (1 - Math.exp(-elapsed / 420)));
    if (p > progressState.percent && p < 79) {
      emitProgress({ status: 'compiling', phase: 'compiling', percent: p, label, error: null });
    }
  }, 55);
}

function enqueueCompile(fn) {
  const next = compileMutex.then(fn, fn);
  compileMutex = next.then(() => {}, () => {});
  return next;
}

export function isBusyTexReady() {
  return Boolean(runnerInstance?.isInitialized?.());
}

export async function ensureBusyTexReady() {
  if (runnerInstance?.isInitialized?.() && pdfLatexInstance) {
    return { runner: runnerInstance, pdflatex: pdfLatexInstance };
  }
  if (initPromise) return initPromise;

  initPromise = (async () => {
    emitProgress({
      status: 'loading',
      phase: 'wasm',
      percent: Math.max(2, progressState.percent || 0),
      label: 'Φόρτωση BusyTeX…',
      error: null,
    });

    const { BusyTexRunner, PdfLatex } = await import('../../../lib/busytex/texlyre-busytex.js');
    if (!runnerInstance) {
      runnerInstance = new BusyTexRunner({
        busytexBasePath: BUSYTEX_BASE_PATH,
        engineMode: 'combined',
        preloadDataPackages: PRELOAD_PACKAGES,
        catalogDataPackages: [],
        verbose: false,
        onDownloadProgress: prog => {
          const pct = Math.max(0, Math.min(100, Math.round(Number(prog?.percent) || 0)));
          const phase = prog?.phase || 'data';
          let label = 'Φόρτωση BusyTeX…';
          if (phase === 'wasm') label = 'Φόρτωση BusyTeX WASM…';
          else if (phase === 'data') label = 'Φόρτωση TeXLive πακέτων…';
          else if (phase === 'init') label = 'Αρχικοποίηση BusyTeX…';
          else if (phase === 'ready') label = 'BusyTeX έτοιμο';

          emitProgress({
            status: pct >= 100 && phase === 'ready' ? 'ready' : 'loading',
            phase,
            percent: pct,
            label,
            error: null,
          });
        },
      });
    }

    await runnerInstance.initialize(true);
    if (!pdfLatexInstance) {
      pdfLatexInstance = new PdfLatex(runnerInstance, false);
    }

    await getPdfJs();

    emitProgress({
      status: 'ready',
      phase: 'ready',
      percent: 100,
      label: 'BusyTeX έτοιμο',
      error: null,
    });

    return { runner: runnerInstance, pdflatex: pdfLatexInstance };
  })().catch(err => {
    initPromise = null;
    emitProgress({
      status: 'error',
      phase: 'error',
      percent: 0,
      label: 'Σφάλμα φόρτωσης BusyTeX',
      error: err,
    });
    throw err;
  });

  return initPromise;
}

function makeCacheKey(trimmed, options) {
  const {
    displayMode = true,
    scale = 1,
    fleqn = false,
    pdfScale = PREVIEW_PDF_SCALE,
    padPx = 2,
    bgColor = null,
    textColor = null,
  } = options;
  const colorKey = colorToRgbTuple(textColor) || 'black';
  return `${displayMode ? '1' : '0'}:${fleqn ? '1' : '0'}:${scale.toFixed(3)}:${pdfScale}:${padPx}:${bgColor || 'none'}:${colorKey}:${trimmed}`;
}

export async function compileBusyTex(rawTex, options = {}) {
  const {
    displayMode = true,
    scale = 1,
    fleqn = false,
    pdfScale = PREVIEW_PDF_SCALE,
    padPx = 2,
    bgColor = null,
    textColor = null,
    useCache = true,
    shouldAbort = null,
  } = options;

  const trimmed = String(rawTex ?? '').trim();
  if (!trimmed) {
    return {
      ok: true,
      empty: true,
      dataUrl: '',
      widthPx: 0,
      heightPx: 0,
      widthEm: 0,
      heightEm: 0,
      depthEm: 0,
      pdfBytes: null,
    };
  }

  const cacheKey = makeCacheKey(trimmed, { displayMode, scale, fleqn, pdfScale, padPx, bgColor, textColor });
  if (useCache && previewCache.has(cacheKey)) {
    const hit = previewCache.get(cacheKey);
    previewCache.delete(cacheKey);
    previewCache.set(cacheKey, hit);
    emitProgress({
      status: 'ready',
      phase: 'done',
      percent: 100,
      label: 'BusyTeX (από μνήμη): 100%',
      error: null,
    });
    return hit;
  }

  if (isPureTikzDocument(trimmed)) {
    const segments = splitTikzSegments(trimmed).filter(s => s.type === 'tikz');
    const inkColor = textColor || '#000000';
    const scaleFactor = Number.isFinite(scale) && scale > 0 ? Number(scale) : 1;
    const renderedParts = segments.map(s => renderTikzToSvg(s.raw, { inkColor })).filter(Boolean);
    if (renderedParts.length > 0) {
      const target = renderedParts[0];
      const out = {
        ok: true,
        empty: false,
        tex: trimmed,
        displayMode,
        dataUrl: buildTikzSvgDataUrl(target.svgMarkup),
        canvas: null,
        widthPx: Math.max(1, target.widthPx * scaleFactor),
        heightPx: Math.max(1, target.heightPx * scaleFactor),
        widthEm: target.widthEm * scaleFactor,
        heightEm: target.heightEm * scaleFactor,
        depthEm: 0,
        pdfBytes: null,
        isTikzSvg: true,
        svgMarkup: target.svgMarkup,
      };
      if (useCache) {
        if (previewCache.size >= CACHE_MAX) {
          previewCache.delete(previewCache.keys().next().value);
        }
        previewCache.set(cacheKey, out);
      }
      emitProgress({ status: 'ready', phase: 'done', percent: 100, label: 'TikZ SVG: 100%', error: null });
      return out;
    }
  }

  if (inFlightMap.has(cacheKey)) {
    const existingFlight = inFlightMap.get(cacheKey);
    if (typeof shouldAbort === 'function') {
      existingFlight.checks.add(shouldAbort);
    } else {
      existingFlight.checks.add(() => false);
    }
    return existingFlight.promise;
  }

  const abortChecks = new Set();
  if (typeof shouldAbort === 'function') {
    abortChecks.add(shouldAbort);
  }
  const isJobSuperseded = () => abortChecks.size > 0 && Array.from(abortChecks).every(fn => {
    try { return Boolean(fn()); } catch { return false; }
  });
  const makeAbortedError = () => {
    const err = new Error('BusyTeX compile superseded');
    err.mgAborted = true;
    return err;
  };

  const promise = (async () => {
    const runSeq = ++compileRunSeq;
    try {
      await ensureBusyTexReady();
      if (isJobSuperseded()) throw makeAbortedError();

      emitProgress({ status: 'compiling', phase: 'preparing', percent: 8, label: 'Προετοιμασία κώδικα TeX…', error: null });
      const { texDocument, userStartLine, processed } = buildBusyTexDocument(trimmed, { displayMode, scale, fleqn, textColor });

      const result = await enqueueCompile(async () => {
        if (isJobSuperseded()) throw makeAbortedError();
        const mySeq = runSeq;
        startCompileTicker(mySeq, 'Μεταγλώττιση BusyTeX…');
        try {
          return await pdfLatexInstance.compile({
            input: texDocument,
            mainTexPath: 'main.tex',
            bibtex: false,
            makeindex: false,
            rerun: false,
            verbose: 'silent',
          });
        } finally {
          stopCompileTicker();
        }
      });

      if (!result?.success || !result?.pdf || result.pdf.length === 0) {
        if (isJobSuperseded()) throw makeAbortedError();
        const err = parseBusyTexLogError(result?.log || '', trimmed, { userStartLine, processed });
        emitProgress({
          status: 'error',
          phase: 'error',
          percent: 100,
          label: 'Σφάλμα μεταγλώττισης TeX',
          error: err,
        });
        throw err;
      }

      if (isJobSuperseded()) throw makeAbortedError();

      const boxMetrics = parseMgBoxMetrics(result.log);
      emitProgress({ status: 'compiling', phase: 'pdf-parse', percent: 80, label: 'Αποκωδικοποίηση PDF…', error: null });
      const rendered = await renderPdfBytesToImage(result.pdf, {
        pdfScale,
        padPx,
        bgColor,
        boxMetrics,
        onStage: (pct, lbl) => emitProgress({ status: 'compiling', phase: 'rasterizing', percent: pct, label: lbl, error: null }),
      });

      const out = {
        ok: true,
        empty: Boolean(rendered.empty),
        tex: trimmed,
        displayMode,
        dataUrl: rendered.dataUrl,
        canvas: useCache ? null : rendered.canvas,
        widthPx: rendered.widthPx,
        heightPx: rendered.heightPx,
        widthEm: rendered.widthEm,
        heightEm: rendered.heightEm,
        depthEm: rendered.depthEm,
        inkBox: rendered.inkBox || null,
        pdfBytes: new Uint8Array(result.pdf),
      };

      if (useCache) {
        if (previewCache.size >= CACHE_MAX) {
          previewCache.delete(previewCache.keys().next().value);
        }
        previewCache.set(cacheKey, out);
      }

      emitProgress({
        status: 'ready',
        phase: 'done',
        percent: 100,
        label: 'Μεταγλώττιση: 100%',
        error: null,
      });

      return out;
    } finally {
      inFlightMap.delete(cacheKey);
    }
  })();

  inFlightMap.set(cacheKey, { promise, checks: abortChecks });
  return promise;
}

export async function compileBusyTexDocumentToPdf(fullTexSource) {
  const runSeq = ++compileRunSeq;
  try {
    await ensureBusyTexReady();
    emitProgress({ status: 'compiling', phase: 'preparing', percent: 10, label: 'Προετοιμασία εγγράφου LaTeX…', error: null });

    const result = await enqueueCompile(async () => {
      startCompileTicker(runSeq, 'Μεταγλώττιση PDF via BusyTeX…');
      try {
        return await pdfLatexInstance.compile({
          input: fullTexSource,
          mainTexPath: 'main.tex',
          bibtex: false,
          makeindex: false,
          rerun: true,
          verbose: 'silent',
        });
      } finally {
        stopCompileTicker();
      }
    });

    if (!result?.success || !result?.pdf || result.pdf.length === 0) {
      const err = parseBusyTexLogError(result?.log || '', fullTexSource, { userStartLine: 1, processed: fullTexSource });
      emitProgress({ status: 'error', phase: 'error', percent: 100, label: 'Σφάλμα μεταγλώττισης TeX', error: err });
      throw err;
    }

    emitProgress({ status: 'ready', phase: 'done', percent: 100, label: 'Μεταγλώττιση PDF: 100%', error: null });
    return new Uint8Array(result.pdf);
  } catch (err) {
    stopCompileTicker();
    throw err;
  }
}

export function getCachedBusyTexResult(rawTex, options = {}) {
  const trimmed = String(rawTex ?? '').trim();
  if (!trimmed) return null;
  const cacheKey = makeCacheKey(trimmed, options);
  return previewCache.get(cacheKey) || null;
}
