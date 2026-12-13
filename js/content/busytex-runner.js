// Extension-origin postMessage RPC bridge for BusyTeX compilation on mathematica.gr.
import {
  compileBusyTex,
  ensureBusyTexReady,
  subscribeBusyTexProgress,
} from '../core/busytex/index.js';

const targetParent = (typeof window !== 'undefined' && window.parent && window.parent !== window)
  ? window.parent
  : null;

function postToHost(payload) {
  if (!targetParent) return;
  try {
    targetParent.postMessage(payload, '*');
  } catch { }
}

subscribeBusyTexProgress(progress => {
  postToHost({
    type: 'mg-busytex-progress',
    progress,
  });
});

window.addEventListener('message', async event => {
  if (!targetParent || event.source !== targetParent) return;
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'mg-busytex-warmup') {
    const id = msg.id;
    try {
      await ensureBusyTexReady();
      postToHost({ type: 'mg-busytex-warmup-result', id, ok: true });
    } catch (err) {
      postToHost({
        type: 'mg-busytex-warmup-result',
        id,
        ok: false,
        error: err?.greekMessage || err?.message || String(err),
      });
    }
    return;
  }

  if (msg.type === 'mg-busytex-compile') {
    const id = msg.id;
    try {
      const res = await compileBusyTex(msg.tex, {
        displayMode: msg.displayMode !== false,
        scale: Number.isFinite(msg.scale) ? msg.scale : 1,
        fleqn: Boolean(msg.fleqn),
        textColor: msg.textColor || null,
        pdfScale: Number.isFinite(msg.pdfScale) ? msg.pdfScale : 4,
        padPx: Number.isFinite(msg.padPx) ? msg.padPx : 2,
        useCache: true,
      });
      postToHost({
        type: 'mg-busytex-result',
        id,
        ok: true,
        result: {
          empty: Boolean(res?.empty),
          dataUrl: res?.dataUrl || '',
          widthPx: Number(res?.widthPx) || 0,
          heightPx: Number(res?.heightPx) || 0,
          widthEm: Number(res?.widthEm) || 0,
          heightEm: Number(res?.heightEm) || 0,
          depthEm: Number.isFinite(res?.depthEm) ? res.depthEm : null,
        },
      });
    } catch (err) {
      postToHost({
        type: 'mg-busytex-result',
        id,
        ok: false,
        error: err?.greekMessage || err?.message || String(err),
      });
    }
  }
});

postToHost({ type: 'mg-busytex-runner-ready' });
