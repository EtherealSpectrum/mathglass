// Export CSS — το πλήρες stylesheet για PNG/PDF/SVG/HTML exports.
// Περιλαμβάνει και το inline MathJax SVG CSS ή KaTeX CSS (αυτοτελές, με embedded fonts).
import { getMathJaxCss, getEngine, ENGINE_KATEX, ENGINE_CM } from '../../core/math-engine.js';

export const PHPBB_EXPORT_CSS = `
.phpbb-export-root {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  color: #111827;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
  overflow-wrap: anywhere;
  box-sizing: border-box;
}
.phpbb-export-root ul { list-style: disc; padding-left: 22px; margin: 4px 0; }
.phpbb-export-root ol { list-style: decimal; padding-left: 22px; margin: 4px 0; }
.phpbb-export-root blockquote.phpbb-quote {
  margin: 6px 0; padding: 6px 12px;
  border-left: 3px solid #4338ca;
  background: rgba(67, 56, 202, 0.06);
  border-radius: 0 6px 6px 0;
  color: #111827;
}
.phpbb-export-root pre.phpbb-code,
.phpbb-export-root .bb-code-block {
  margin: 6px 0; padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
  background: #f1f5f9;
  color: #0f172a;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.88em;
  white-space: pre-wrap;
  word-break: break-word;
  overflow: visible;
}
.phpbb-export-root[data-export-transparent="true"] pre.phpbb-code,
.phpbb-export-root[data-export-transparent="true"] .bb-code-block {
  background: rgba(15, 23, 42, 0.06) !important;
  border-color: rgba(15, 23, 42, 0.25) !important;
}
.phpbb-export-root table.phpbb-table { border-collapse: collapse; margin: 6px 0; width: 100%; max-width: 100%; }
.phpbb-export-root table.phpbb-table th,
.phpbb-export-root table.phpbb-table td { border: 1px solid #cbd5e1; padding: 4px 8px; text-align: left; word-break: break-word; overflow-wrap: anywhere; }
.phpbb-export-root table.phpbb-table th { background: rgba(67, 56, 202, 0.10); font-weight: 700; }
.phpbb-export-root .phpbb-hide { margin: 6px 0; border: 1px dashed #cbd5e1 !important; border-radius: 6px; overflow: hidden; color: #111827; background: transparent !important; }
.phpbb-export-root .phpbb-hide > summary,
.phpbb-export-root .phpbb-hide > .phpbb-hide-summary {
  padding: 6px 12px; font-weight: 600; font-size: 0.9em;
  background: #f1f5f9 !important; color: #111827 !important;
  cursor: pointer; list-style: none;
  display: flex; align-items: center; gap: 6px;
}
.phpbb-export-root .phpbb-hide > summary::-webkit-details-marker { display: none; }
.phpbb-export-root .phpbb-hide-body { padding: 8px 12px; border-top: 1px dashed #cbd5e1 !important; background: transparent !important; }
.phpbb-export-root[data-export-transparent="true"] .phpbb-hide {
  border-color: rgba(15, 23, 42, 0.28) !important;
  background: transparent !important;
}
.phpbb-export-root[data-export-transparent="true"] .phpbb-hide > summary,
.phpbb-export-root[data-export-transparent="true"] .phpbb-hide > .phpbb-hide-summary {
  background: rgba(15, 23, 42, 0.06) !important;
  color: #111827 !important;
}
.phpbb-export-root[data-export-transparent="true"] .phpbb-hide-body {
  border-top-color: rgba(15, 23, 42, 0.25) !important;
  background: transparent !important;
}
.phpbb-export-root .phpbb-ggb {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 4px 10px; border-radius: 6px;
  border: 1px solid #4338ca; background: rgba(67, 56, 202, 0.08);
  color: #111827; font-size: 0.88em; margin: 4px 0;
}
.phpbb-export-root .phpbb-center { text-align: center; margin: 4px 0; }
.phpbb-export-root a { color: #4338ca; text-decoration: underline; }
.phpbb-export-root img:not(.mg-busytex-img) { max-width: 100%; height: auto; border-radius: 6px; margin: 4px 0; }
.phpbb-export-root img.mg-busytex-img { max-width: 100%; height: auto !important; border-radius: 0 !important; margin: 0 !important; vertical-align: middle; }
.phpbb-export-root[data-export-layout="fixed"] img.mg-busytex-img { max-width: none !important; height: auto !important; }
.mg-busytex-host { display: inline-block; max-width: 100%; font-size: 1.21em; vertical-align: middle; }
.mg-busytex-host[data-busytex-display="1"] { display: block; width: 100%; text-align: center; margin: 10px 0; }
.mg-busytex-host[data-busytex-display="1"][data-fleqn="true"] { text-align: left; }
.mg-busytex-box { position: relative; display: inline-block; line-height: 0; }
.phpbb-export-root .katex,
.phpbb-export-root mjx-container[jax="SVG"] { white-space: normal !important; max-width: 100%; }
.phpbb-export-root .np-math-inline {
  display: inline-block !important;
  vertical-align: middle !important;
  margin: 0 2px !important;
  max-width: calc(100% - 4px) !important;
  overflow: visible !important;
}
.phpbb-export-root .np-math-inline > .katex,
.phpbb-export-root .np-math-inline > mjx-container[jax="SVG"],
.phpbb-export-root .np-math-inline .katex-partial-valid > .katex,
.phpbb-export-root .np-math-inline .katex-partial-valid > mjx-container[jax="SVG"] {
  display: inline-block !important;
  max-width: 100% !important;
  white-space: normal !important;
  overflow: visible !important;
}
.phpbb-export-root .np-math-display {
  display: block !important;
  margin: 10px 0 !important;
  max-width: 100% !important;
  overflow: visible !important;
}
.phpbb-export-root .np-math-display .katex-display,
.phpbb-export-root .np-math-display mjx-container[jax="SVG"][display="true"] {
  margin: 0 !important;
  max-width: 100% !important;
  overflow: visible !important;
}
.phpbb-export-root .np-math-display .katex-display > .katex {
  white-space: normal !important;
  max-width: 100% !important;
}
.katex-display[data-fleqn="true"] {
  text-align: left !important;
}
`;

const FALLBACK_KATEX_CSS =
  '.katex{font:normal 1.21em KaTeX_Main,Times New Roman,serif;line-height:1.2;text-indent:0;text-rendering:auto}' +
  '.katex-display{display:block;margin:1em 0;text-align:center}' +
  '.katex-display[data-fleqn="true"]{text-align:left}' +
  '.katex-display>.katex{display:block;text-align:center;white-space:nowrap}' +
  '.katex-display[data-fleqn="true"]>.katex{text-align:left}';

let cachedInlineKatexCssPromise = null;

function arrayBufferToBase64(buf) {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function buildInlineKatexCss() {
  if (typeof fetch !== 'function') return FALLBACK_KATEX_CSS;
  try {
    const cssUrl = typeof document !== 'undefined' && document.baseURI
      ? new URL('lib/katex/katex.min.css', document.baseURI).href
      : 'lib/katex/katex.min.css';
    const res = await fetch(cssUrl);
    if (!res.ok) return FALLBACK_KATEX_CSS;
    let cssText = await res.text();
    const woff2Urls = new Set();
    cssText.replace(/url\((['"]?)(fonts\/[^'")?#]+\.woff2)\1\)/gi, (_, _q, rel) => {
      woff2Urls.add(rel);
      return '';
    });
    const dataUriMap = new Map();
    await Promise.all(Array.from(woff2Urls).map(async rel => {
      try {
        const fontHref = typeof document !== 'undefined' && document.baseURI
          ? new URL(`lib/katex/${rel}`, document.baseURI).href
          : `lib/katex/${rel}`;
        const fRes = await fetch(fontHref);
        if (!fRes.ok) return;
        const buf = await fRes.arrayBuffer();
        dataUriMap.set(rel, `data:font/woff2;base64,${arrayBufferToBase64(buf)}`);
      } catch { }
    }));
    cssText = cssText.replace(/url\((['"]?)(fonts\/[^'")?#]+\.(?:woff2|woff|ttf))\1\)/gi, (full, _q, rel) => {
      const base = rel.replace(/\.(woff|ttf)$/i, '.woff2');
      const dataUrl = dataUriMap.get(rel) || dataUriMap.get(base);
      return dataUrl ? `url("${dataUrl}")` : full;
    });
    return `${cssText}\n.katex-display[data-fleqn="true"]{text-align:left!important;}`;
  } catch {
    return FALLBACK_KATEX_CSS;
  }
}

export function mountExportStyleTag() {
  const existing = document.getElementById('mg-export-temp-style');
  if (existing) existing.remove();
  const st = document.createElement('style');
  st.id = 'mg-export-temp-style';
  const eng = getEngine();
  let extraCss = '';
  if (eng === ENGINE_CM && !document.getElementById('MJX-CM-SVG-styles')) {
    extraCss = `\n${getMathJaxCss(ENGINE_CM)}`;
  } else if (eng !== ENGINE_KATEX && !document.getElementById('MJX-SVG-styles')) {
    extraCss = `\n${getMathJaxCss(eng)}`;
  }
  st.textContent = `${PHPBB_EXPORT_CSS}${extraCss}`;
  document.head.appendChild(st);
  return st;
}

export async function getInlineKatexCss() {
  if (!cachedInlineKatexCssPromise) {
    cachedInlineKatexCssPromise = buildInlineKatexCss();
  }
  return cachedInlineKatexCssPromise;
}

export async function getInlineMathCss(engine = getEngine()) {
  if (engine === ENGINE_KATEX) {
    return getInlineKatexCss();
  }
  return getMathJaxCss(engine);
}