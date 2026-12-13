// ============================================================
//  UI Init — εφαρμόζει άμεσα τις αρχικές κλάσεις πριν το main.js
// ============================================================
(function() {
    try {
        const tg = document.getElementById('toggle-group');
        const sb = document.getElementById('settings-btn');
        const settingsCollapsedRaw = localStorage.getItem('latex_settings_collapsed');
        const settingsCollapsed = settingsCollapsedRaw === null ? true : (settingsCollapsedRaw === 'true');
        if (tg) tg.classList.toggle('hidden', settingsCollapsed);
        if (sb) {
            sb.classList.toggle('active', settingsCollapsed);
            sb.setAttribute('aria-expanded', settingsCollapsed ? 'false' : 'true');
        }

        const applyToggle = (id, key) => {
            const el = document.getElementById(id);
            if (!el) return;
            const v = localStorage.getItem(key);
            if (v !== null) el.checked = (v === 'true');
        };
        applyToggle('tex-toggle', 'latex_tex_toggle');
        applyToggle('inline-toggle', 'latex_inline_toggle');
        applyToggle('displaystyle-toggle', 'latex_displaystyle_toggle');

        const tb = document.getElementById('toolbars-container');
        if (tb && localStorage.getItem('latex_toolbar_hidden') === 'true') {
            tb.classList.add('hidden');
        }

        const dsSel = document.getElementById('toolbar-dataset-select');
        const storedDataset = localStorage.getItem('latex_toolbar_dataset');
        if (dsSel && storedDataset) {
            const normalizedDataset = storedDataset === 'codecogs_alike'
                ? 'advanced'
                : (storedDataset === 'science' ? 'stem' : storedDataset);
            if (normalizedDataset === 'basic' || normalizedDataset === 'advanced' || normalizedDataset === 'stem') {
                dsSel.value = normalizedDataset;
            }
        }

        const npTb = document.getElementById('phpbb-toolbar');
        const npTbBtn = document.getElementById('notepad-toolbar-toggle-btn');
        const npTbHidden = localStorage.getItem('latex_notepad_toolbar_hidden') === 'true';
        if (npTb && npTbHidden) {
            npTb.classList.add('hidden');
        }
        if (npTbBtn) {
            npTbBtn.classList.toggle('active', !npTbHidden);
            npTbBtn.setAttribute('aria-pressed', !npTbHidden ? 'true' : 'false');
        }

        const VALID_LAYOUTS = ['left', 'right', 'top', 'bottom'];
        const storedLay = localStorage.getItem('latex_preview_layout');
        const legacyLay = localStorage.getItem('latex_notepad_layout');
        const lay = VALID_LAYOUTS.includes(storedLay)
            ? storedLay
            : (legacyLay === 'right' || legacyLay === 'bottom' ? legacyLay : 'bottom');
        const npBody = document.querySelector('.notepad-body');
        if (npBody) {
            npBody.setAttribute('data-preview-layout', lay);
            npBody.setAttribute('data-notepad-layout', lay === 'left' || lay === 'right' ? lay : 'bottom');
        }

        if (localStorage.getItem('latex_preview_hidden') === 'true') {
            const po = document.querySelector('.preview-outer');
            const rz = document.getElementById('resizer-middle');
            const npPo = document.getElementById('notepad-preview-outer');
            const npRz = document.getElementById('notepad-resizer');
            if (po) po.classList.add('hidden');
            if (rz) rz.classList.add('hidden');
            if (npPo) npPo.classList.add('hidden');
            if (npRz) npRz.classList.add('hidden');
        }

        const autoBadges = [
            ['text-size-auto-badge', 'latex_editor_font_auto'],
            ['preview-size-auto-badge', 'latex_preview_zoom_auto'],
            ['toolbar-auto-badge', 'latex_toolbar_scale_auto'],
            ['header-btn-auto-badge', 'latex_header_btn_scale_auto']
        ];

        for (let i = 0; i < autoBadges.length; i++) {
            const badgeId = autoBadges[i][0];
            const key = autoBadges[i][1];
            const el = document.getElementById(badgeId);
            if (!el) continue;
            const v = localStorage.getItem(key);
            const active = (v === null) ? true : (v === 'true');
            el.classList.toggle('active', active);
            el.setAttribute('aria-pressed', active ? 'true' : 'false');
        }

        const hasLoc = typeof location !== 'undefined';
        const locSearch = hasLoc ? (location.search || '') : '';
        const locProto = hasLoc ? (location.protocol || '') : '';
        const isDesktopCtx = Boolean(
            (typeof window !== 'undefined' && window.mathglassDesktop && window.mathglassDesktop.isDesktop) ||
            /[?&]mode=desktop\b/.test(locSearch)
        );
        const isInlineCtx = Boolean(/[?&]mode=inline\b/.test(locSearch));
        const isExtensionCtx = Boolean(locProto === 'chrome-extension:' || locProto === 'moz-extension:');
        const isMobileCtx = Boolean(
            (typeof window !== 'undefined' && (
                window.MathGlassAndroid ||
                (window.Capacitor && (typeof window.Capacitor.isNativePlatform !== 'function' || window.Capacitor.isNativePlatform()))
            )) ||
            locProto === 'capacitor:' ||
            /[?&]mode=mobile\b/.test(locSearch)
        );
        const aiOcrMeta = document.querySelector?.('meta[name="mg-ai-ocr"]');
        const isHttpWeb = !hasLoc || locProto === 'http:' || locProto === 'https:';
        const aiOcrSupported = Boolean(
            isHttpWeb &&
            !isDesktopCtx &&
            !isInlineCtx &&
            !isExtensionCtx &&
            !isMobileCtx &&
            (!aiOcrMeta || aiOcrMeta.getAttribute('content') !== 'disabled')
        );

        const aiEnabled = aiOcrSupported && localStorage.getItem('latex_ai_feature_enabled') === 'true';
        const ocrEnabled = aiOcrSupported && localStorage.getItem('latex_ocr_feature_enabled') === 'true';
        if (document.documentElement) {
            document.documentElement.setAttribute('data-ai-ocr-supported', aiOcrSupported ? 'true' : 'false');
            document.documentElement.setAttribute('data-ai-enabled', aiEnabled ? 'true' : 'false');
            document.documentElement.setAttribute('data-ocr-enabled', ocrEnabled ? 'true' : 'false');
        }
        for (const id of ['editor-ai-btn', 'notepad-ai-btn']) {
            const btn = document.getElementById(id);
            if (btn) {
                btn.hidden = !aiEnabled;
                btn.classList.toggle('hidden', !aiEnabled);
            }
        }
        for (const id of ['editor-ocr-btn', 'notepad-ocr-btn']) {
            const btn = document.getElementById(id);
            if (btn) {
                btn.hidden = !ocrEnabled;
                btn.classList.toggle('hidden', !ocrEnabled);
            }
        }
    } catch (e) { /* ignore */ }
})();
