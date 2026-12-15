# Contributing to MathGlass

Thank you for helping improve **MathGlass**, an open-source LaTeX equation editor and phpBB notepad across Web, Browser Extension, Windows Desktop (Electron), and Android (Capacitor).

---

## Architecture & Module Map

The codebase avoids monolithic files in favor of small, single-responsibility modules organized by domain:

### Core Web App (`js/`)

| Directory | Responsibility |
| :--- | :--- |
| `js/core/` | Shared constants (`constants.js`), storage adapters (`storage.js`, `media-store.js`), scale math (`scale.js`), error localization (`errors.js`), history (`text-history.js`), MathJax/KaTeX rendering (`math-engine.js`), LaTeX editing helpers (`latex/`, `latex-click/`, `latex-nav.js`, `latex-search.js`). |
| `js/core/busytex/` | BusyTeX (`pdfLaTeX` WASM) engine: Greek text normalization (`greek-map.js`), TeX document wrapping (`tex-document.js`), PDF rasterization (`pdf-raster.js`), worker/runner orchestration (`runner.js`), and MathJax sync overlay (`sync-layer.js`). |
| `js/core/tikz/` | Offline TikZ-to-SVG compiler: constants/macros, expression evaluator (`math-eval.js`), style resolver, path/coordinate parser, path ops, and SVG renderer. |
| `js/data/` | Symbol palettes for Basic, Advanced, and STEM datasets. |
| `js/popup/` | Application shell (`main.js`, `bridge.js`, `highlighter.js`, `matrix.js`, `web-browser.js`), plus modular sub-packages: |
| `js/popup/actions/` | Copy, insert, wrap, text/canvas/CSS export runners, and `export-font/` Chrome-Print-style export preview modal. |
| `js/popup/editor/` | Code formatting, autocomplete, `clipboard/` persistence + DOM modal, and `mobile-keyboard/` (`constants.js`, `state.js`, `edit-actions.js`, `prefs.js`, `dom-builder.js`, `touch-controller.js`). |
| `js/popup/layout/` | Split-pane layout switcher and resizer (`layout-manager.js`, `layout-styles.css`). |
| `js/popup/monotonicity/` | Interactive sign/monotonicity & concavity table model and builder modal. |
| `js/popup/music/` | Ambient background audio player (`tracks.js`, `player.js`, `ui.js`). |
| `js/popup/notepad/` | phpBB BBCode + hybrid LaTeX tokenizer, preview renderer, and cursor sync. |
| `js/popup/onboarding/` | First-run setup flow (engine picker, font picker). |
| `js/popup/preview/` | Live LaTeX preview state, balanced/partial fallback compilation, and caret overlay. |
| `js/popup/settings/` | Settings defaults, persistence, controls, adaptive theme, visuals, and history/favorites. |
| `js/popup/shortcuts/` | Keyboard shortcut bindings, dispatch, and UI hints. |
| `js/popup/toolbar/` | Dynamic toolbar rows, search bar, recent popups, and flyout positioning. |
| `js/popup/wallpaper/` | Built-in presets, blurred backdrop canvas renderer, and gallery popover UI. |
| `js/content/` | Classic content scripts injected into host pages and `mathematica.gr` (`floating-panel.js`, `mathematica-latex-override.js`, `mathematica-inline.js`, `tracker.js`). |

### Stylesheets (`css/`)

| Stylesheet | Scope |
| :--- | :--- |
| `css/style.css` | Base theme variables, window chrome, editor/notepad layout, toolbars, modals. |
| `css/v350-additions.css` | Core visual enhancements, font picker, auto-updater banner, math engines, BusyTeX & TikZ hosts. |
| `css/mobile-keyboard.css` | In-app touch keyboard, clipboard panel, key-press popups, mobile autocomplete. |
| `css/web-browser.css` | Bookmarklet setup modal in the Web App (`mg-bm-*`). |
| `css/export-preview.css` | Export preview & scale customization modal. |
| `css/ambient-music.css` | Ambient playlist header toggle, transport controls, and track list. |
| `css/wallpaper.css` | Wallpaper canvas/image layer and gallery popover. |
| `css/blur-and-phpbb-patch.css`, `css/notepad-placeholder-fix.css` | Glass transparency fixes and notepad placeholder alignment. |
| `css/inline-mathematica.css`, `css/mathematica-latex-override.css` | Injected styles for `mathematica.gr` forum pages and inline reply panels. |

### Platform Wrappers (`desktop/`, `mobile/`, `server.js`)

- **`server.js`**: Local Express development/web host on port `3000` with `/api/bookmarklet.js`, `/api/ai/*`, and custom audio/wallpaper endpoints under `/api/assets/*`.
- **`desktop/`**: Electron shell (`main.js`, `preload.js`), Snap/edge flyout (`snap-controller.js`), forum browser (`forum-window.js`, `forum-injector.js`, `forum-utils.js`), and in-place GitHub Releases auto-updater (`updater.js`, `updater-download.js`, `updater-scripts.js`).
- **`mobile/`**: Capacitor Android wrapper (`prepare-web.js` + native `MainActivity.java`).

---

## Development Workflow

### Prerequisites

- **Node.js** `>= 20` and **npm**
- Run `npm install` at the repository root.

### Useful Scripts

| Command | Purpose |
| :--- | :--- |
| `npm start` | Start the local web server (`server.js`) on `http://localhost:3000`. |
| `npm run sync:bundles` | Synchronize root `popup.html`, `css/`, `js/`, `icons/`, `assets/`, and `lib/` into `desktop/.bundle/web` and `mobile/www`. |
| `npm run lint` | Verify syntax, relative ES module imports, JSON manifests, and HTML asset references (`scripts/check-project.mjs`). |
| `npm test` | Run the full Node.js test suite under `tests/`. |
| `npm run build` | Validate the codebase, run tests, and print build status (`npm run lint && npm test`). |

> **Important:** Whenever you change files in `popup.html`, `css/`, `js/`, `assets/`, `icons/`, or `lib/`, always run `npm run sync:bundles` before committing or packaging Desktop/Android builds.

---

## Coding Conventions

1. **ES Modules with explicit imports/exports**: Use `.js` extensions on all relative imports (`import { ... } from './foo.js'`).
2. **Classic content scripts (`js/content/`)**: Keep `floating-panel.js`, `mathematica-latex-override.js`, and `mathematica-inline.js` self-contained without top-level ESM imports, as Browser Extension content scripts, Electron `executeJavaScript`, and Android WebView evaluate them directly.
3. **Single-responsibility files**: Keep modules focused; prefer extracting cohesive helpers/submodules over growing large files.
4. **No secrets or telemetry**: All user state stays local; built-in media in `assets/` remains subject to Pixabay Content License terms (`THIRD-PARTY-LICENSES.txt`), while original source code is MIT-licensed (`LICENSE`).
5. **Test coverage**: Run `npm test` after every refactor and add targeted unit tests in `tests/` for new features or bug fixes.
