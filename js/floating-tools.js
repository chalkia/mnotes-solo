/* ===========================================================
   FLOATING TOOLS & ATTACHMENTS v2.1 (Multi-Window, ABC/PDF/IMG)
   =========================================================== */

const FloatingTools = {
    instances: {}, // map of id -> { el, isMinimized, url, title, kind, attObj, abcSource, pdfObj, pdfPage, pdfRendering, resizeObserver }
    _autoLoadTimers: [],
    VIEW_PREFS_KEY: 'mnotes_fw_view_prefs',

    getViewPrefs: function() {
        let parsed = null;
        try {
            const raw = localStorage.getItem(this.VIEW_PREFS_KEY);
            if (raw) parsed = JSON.parse(raw);
        } catch (_) {}
        const rawOp = parsed && Number(parsed.opacity);
        const opacity = Number.isFinite(rawOp) ? Math.min(1, Math.max(0.3, Math.round(rawOp * 100) / 100)) : 1;
        const passThrough = !!(parsed && parsed.passThrough);
        return { opacity, passThrough };
    },

    setViewPrefs: function(patch) {
        const cur = this.getViewPrefs();
        const nextRawOp = (patch && patch.opacity !== undefined) ? Number(patch.opacity) : cur.opacity;
        const opacity = Number.isFinite(nextRawOp) ? Math.min(1, Math.max(0.3, Math.round(nextRawOp * 100) / 100)) : cur.opacity;
        const passThrough = (patch && patch.passThrough !== undefined) ? !!patch.passThrough : cur.passThrough;
        const next = { opacity, passThrough };
        try {
            if (typeof safeSetLocal === 'function') safeSetLocal(this.VIEW_PREFS_KEY, JSON.stringify(next));
            else localStorage.setItem(this.VIEW_PREFS_KEY, JSON.stringify(next));
        } catch (_) {}
        Object.keys(this.instances || {}).forEach(id => this.applyViewPrefs(id, next));
        return next;
    },

    applyViewPrefs: function(viewerId, prefsObj) {
        const inst = this.instances[viewerId];
        if (!inst || !inst.el) return;
        const prefs = prefsObj || this.getViewPrefs();
        const el = inst.el;
        const pct = Math.round((prefs.opacity || 1) * 100);
        const isTranslucent = !inst.isMinimized && pct < 100;
        el.classList.toggle('is-translucent', isTranslucent);
        el.classList.toggle('is-pass-through', !inst.isMinimized && !!prefs.passThrough);
        if (isTranslucent) {
            el.style.setProperty('--fw-body-opacity', String(prefs.opacity));
        } else {
            el.style.removeProperty('--fw-body-opacity');
        }
        const slider = el.querySelector('.fw-opacity-slider');
        if (slider && Number(slider.value) !== pct) {
            slider.value = String(pct);
        }
        const lockBtn = el.querySelector('.fw-btn-lock');
        if (lockBtn) {
            lockBtn.classList.toggle('is-active', !!prefs.passThrough);
            lockBtn.setAttribute('aria-pressed', prefs.passThrough ? 'true' : 'false');
            const ico = lockBtn.querySelector('i');
            if (ico) ico.className = prefs.passThrough ? 'fas fa-lock' : 'fas fa-unlock';
        }
    },

    togglePassThrough: function(viewerId) {
        const cur = this.getViewPrefs();
        return this.setViewPrefs({ passThrough: !cur.passThrough });
    },

    setOpacityPercent: function(pct) {
        const val = Math.min(100, Math.max(30, parseInt(pct, 10) || 100));
        return this.setViewPrefs({ opacity: val / 100 });
    },

    _esc: function(v) {
        if (typeof window.escHtml === 'function') return window.escHtml(v);
        return String(v || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },

    _clearAutoLoadTimers: function() {
        while (this._autoLoadTimers.length) {
            clearTimeout(this._autoLoadTimers.pop());
        }
    },

    _isEditorOpen: function() {
        const ed = document.getElementById('view-editor');
        return !!(ed && ed.classList.contains('active-view'));
    },

    // Αποθηκεύει προσωρινά για 434 την κατάσταση όλων των ανοιχτών/ελαχιστοποιημένων αιωρούμενων παραθύρων
    captureAllState: function() {
        const list = [];
        let savedLayouts = {};
        try { savedLayouts = JSON.parse(localStorage.getItem('mnotes_viewer_layouts') || '{}'); } catch (_) {}

        Object.keys(this.instances || {}).forEach(id => {
            const inst = this.instances[id];
            if (!inst || !inst.el || !document.body.contains(inst.el)) return;
            const el = inst.el;
            const stableUrl = (inst.attObj && inst.attObj.originalUrl) || el.dataset.url || inst.url || '';
            const wasHidden = el.dataset.hiddenByVisualLayer === '1';
            const visible = el.style.display !== 'none';
            const rect = visible ? el.getBoundingClientRect() : null;
            const saved = stableUrl ? savedLayouts[stableUrl] : null;

            const styleL = parseInt(el.style.left, 10);
            const styleT = parseInt(el.style.top, 10);
            const left = Number.isFinite(styleL) ? styleL : (rect && rect.width > 0 ? Math.round(rect.left) : parseInt(saved?.left, 10) || 8);
            const top = Number.isFinite(styleT) ? styleT : (rect && rect.height > 0 ? Math.round(rect.top) : parseInt(saved?.top, 10) || 8);

            let width = null;
            let height = null;
            if (!inst.isMinimized) {
                const styleW = parseInt(el.style.width, 10);
                const styleH = parseInt(el.style.height, 10);
                width = (rect && rect.width > 0) ? Math.round(rect.width) : (Number.isFinite(styleW) ? styleW : (parseInt(saved?.width, 10) || null));
                height = (rect && rect.height > 0) ? Math.round(rect.height) : (Number.isFinite(styleH) ? styleH : (parseInt(saved?.height, 10) || null));
            } else if (saved) {
                width = parseInt(saved.width, 10) || null;
                height = parseInt(saved.height, 10) || null;
            }

            const body = document.getElementById(`${id}-body`);
            let scrollTop = 0;
            if (body) {
                const scroller = body.querySelector('.fw-abc-paper, .fw-pdf-stage, .fw-img-wrap');
                if (scroller) scrollTop = Math.round(scroller.scrollTop || 0);
            }
            const page = inst.kind === 'pdf'
                ? (inst.pdfPage || 1)
                : (inst.kind === 'abc' ? (inst.abcPage || 1) : 1);

            list.push({
                url: stableUrl,
                title: inst.title || '',
                kind: inst.kind || 'unknown',
                attObj: inst.attObj ? Object.assign({}, inst.attObj) : null,
                isMinimized: !!inst.isMinimized,
                left,
                top,
                width,
                height,
                page,
                scrollTop,
                zIndex: parseInt(el.style.zIndex, 10) || 500,
                wasHiddenByVisualLayer: wasHidden
            });
        });
        return list;
    },

    // Helper to generate a unique ID based on the URL
    getIdFromUrl: function(url) {
        const s = String(url || '');
        let hash = 0;
        for (let i = 0; i < s.length; i++) {
            const char = s.charCodeAt(i);
            hash = ((hash << 5) - hash) + char;
            hash = hash & hash; // Convert to 32bit integer
        }
        return 'fw_' + Math.abs(hash);
    },

    // Φέρνει το παράθυρο μπροστά (πάνω από Stage controls, αλλά κάτω από modals z-index:3000)
    bringToFront: function(viewerId) {
        const viewers = document.querySelectorAll('.floating-window');
        viewers.forEach(v => {
            if (v.id === viewerId) v.style.zIndex = 501;
            else v.style.zIndex = 500;
        });
    },

    // Κλείνει ΟΛΑ τα παράθυρα
    closeAll: function() {
        this._clearAutoLoadTimers();
        Object.keys(this.instances).forEach(id => this.close(id));
        document.querySelectorAll('.floating-window').forEach(el => el.remove());
    },

    close: function(viewerId) {
        if (!viewerId) {
            this.closeAll();
            return;
        }

        const instance = this.instances[viewerId];
        if (instance && instance.resizeObserver) {
            instance.resizeObserver.disconnect();
        }
        if (instance && instance._resizeTimer) {
            clearTimeout(instance._resizeTimer);
        }

        const viewer = document.getElementById(viewerId);
        const closedUrl = (instance && instance.url) || (viewer && viewer.dataset.url) || '';
        if (closedUrl) {
            try {
                const raw = localStorage.getItem('mnotes_viewer_layouts');
                if (raw) {
                    const allLayouts = JSON.parse(raw);
                    if (allLayouts && allLayouts[closedUrl]) {
                        allLayouts[closedUrl].isMinimized = false;
                        safeSetLocal('mnotes_viewer_layouts', JSON.stringify(allLayouts));
                    }
                }
            } catch (_) {}
        }
        if (viewer) {
            viewer.remove();
        }
        delete this.instances[viewerId];
    },

    _detectKind: function(url, type, customTitle, attObj) {
        const probe = (attObj && typeof attObj === 'object')
            ? Object.assign({ url, name: customTitle, file_type: type }, attObj)
            : { url, name: customTitle, file_type: type };
        if (typeof window.getAttachmentKind === 'function') {
            return window.getAttachmentKind(probe);
        }
        const cleanUrl = String(url || '').split('?')[0].toLowerCase();
        const tLow = String(type || probe.file_type || probe.type || '').toLowerCase();
        if (cleanUrl.endsWith('.abc') || tLow === 'score') return 'abc';
        if (tLow.includes('image') || /\.(jpg|jpeg|png|webp|gif|svg|bmp)$/i.test(cleanUrl)) return 'image';
        if (tLow.includes('pdf') || cleanUrl.endsWith('.pdf')) return 'pdf';
        return 'unknown';
    },

    _renderUnsupportedBody: function(viewerId) {
        const inst = this.instances[viewerId];
        const body = document.getElementById(`${viewerId}-body`);
        if (!inst || !body) return;
        const msg = (typeof t === 'function') ? t('msg_file_cannot_display', 'Δεν μπορεί να εμφανιστεί αυτό το αρχείο') : 'Δεν μπορεί να εμφανιστεί αυτό το αρχείο';
        const dlLabel = (typeof t === 'function') ? t('btn_download_file', 'Λήψη αρχείου') : 'Λήψη αρχείου';
        const esc = (typeof window.escHtml === 'function') ? window.escHtml : (v => String(v || ''));
        body.innerHTML = `
            <div class="fw-unsupported">
                <i class="fas fa-file-circle-question fa-2x" aria-hidden="true"></i>
                <p>${esc(msg)}</p>
                <button type="button" class="btn-secondary fw-unsupported-dl">
                    <i class="fas fa-download" aria-hidden="true"></i> <span>${esc(dlLabel)}</span>
                </button>
            </div>
        `;
        const dlBtn = body.querySelector('.fw-unsupported-dl');
        if (dlBtn) {
            dlBtn.addEventListener('click', () => {
                if (typeof window.downloadAssetLocal === 'function') {
                    window.downloadAssetLocal(inst.url, inst.title);
                } else if (inst.url) {
                    window.open(inst.url, '_blank', 'noopener');
                }
            });
        }
    },

    _renderByKind: function(viewerId, kind) {
        const inst = this.instances[viewerId];
        const body = document.getElementById(`${viewerId}-body`);
        if (!inst || !body) return;
        inst.kind = kind;

        const iconEl = inst.el.querySelector('.fw-title i');
        if (iconEl) {
            iconEl.className = kind === 'abc' ? 'fas fa-music' : (kind === 'image' ? 'fas fa-image' : (kind === 'pdf' ? 'fas fa-file-pdf' : 'fas fa-file'));
        }
        const expandBtn = inst.el.querySelector('.fw-btn-expand');
        if (expandBtn) {
            expandBtn.style.display = (kind === 'unknown') ? 'none' : 'inline-flex';
        }
        const esc = (v) => this._esc(v);
        const safeTitleHtml = esc(String(inst.title || '').replace(/\.abc$/i, ''));

        if (kind === 'abc') {
            const prevLbl = esc(typeof t === 'function' ? t('btn_prev_page', 'Προηγούμενη σελίδα') : 'Προηγούμενη σελίδα');
            const nextLbl = esc(typeof t === 'function' ? t('btn_next_page', 'Επόμενη σελίδα') : 'Επόμενη σελίδα');
            body.innerHTML = `
                <div class="fw-abc-wrap">
                    <div class="fw-abc-paper" id="${viewerId}-abc-paper">
                        <div class="fw-abc-pages" id="${viewerId}-abc-pages"></div>
                    </div>
                    <div class="fw-pager" id="${viewerId}-abc-pager" hidden>
                        <button type="button" class="fw-page-btn fw-page-prev" onclick="FloatingTools.prevAbcPage('${viewerId}')" aria-label="${prevLbl}">◀</button>
                        <span class="fw-page-info" id="${viewerId}-abc-info">1 / 1</span>
                        <button type="button" class="fw-page-btn fw-page-next" onclick="FloatingTools.nextAbcPage('${viewerId}')" aria-label="${nextLbl}">▶</button>
                    </div>
                </div>
            `;
            this._loadAbcIntoInstance(viewerId);
        } else if (kind === 'pdf') {
            this._loadPdfIntoInstance(viewerId);
        } else if (kind === 'image') {
            body.innerHTML = `<div class="fw-img-wrap"><img alt="${safeTitleHtml}"></div>`;
            const wrap = body.querySelector('.fw-img-wrap');
            const imgEl = body.querySelector('img');
            if (imgEl && inst._silentRestore) {
                imgEl.addEventListener('error', () => {
                    console.warn('[FloatingTools] Silent image restore failed, closing:', viewerId);
                    this.close(viewerId);
                }, { once: true });
            }
            const bindImgScroll = () => {
                if (!wrap || !imgEl || !(Number(inst._restoreScrollTop) > 0)) return;
                const applyImgScroll = () => {
                    if (Number(inst._restoreScrollTop) > 0) {
                        wrap.scrollTop = Number(inst._restoreScrollTop);
                        inst._restoreScrollTop = 0;
                    }
                };
                if (imgEl.complete && imgEl.naturalWidth > 0) applyImgScroll();
                else imgEl.addEventListener('load', applyImgScroll, { once: true });
            };
            if (inst.url && String(inst.url).startsWith('local://') && typeof window.resolveAttachmentUrl === 'function') {
                Promise.resolve(window.resolveAttachmentUrl(inst.url, inst.title || 'image', { silent: !!inst._silentRestore })).then(resolved => {
                    if (!this.instances[viewerId]) return;
                    if (!resolved || !resolved.url) {
                        if (inst._silentRestore) this.close(viewerId);
                        return;
                    }
                    if (imgEl && document.body.contains(imgEl)) {
                        imgEl.src = resolved.url;
                        bindImgScroll();
                    }
                });
            } else {
                if (imgEl) {
                    imgEl.src = inst.url;
                    bindImgScroll();
                }
            }
        } else {
            this._renderUnsupportedBody(viewerId);
        }
    },

    loadContent: function(url, type, customTitle = null, attObj = null, opts = {}) {
        if (typeof window.beforeOpenAttachmentUrl === 'function' && !window.beforeOpenAttachmentUrl(url, customTitle || type)) {
            return;
        }
        if (this._isEditorOpen() && !(opts && opts.userInitiated)) {
            return;
        }

        const probe = (attObj && typeof attObj === 'object') ? attObj : { url, name: customTitle, file_type: type };
        const kind = this._detectKind(url, type, customTitle, probe);

        // Solo local:// resolution hook:
        // Για ABC/PDF/εικόνες κρατάμε το σταθερό local:// key σύγχρονα (ώστε viewerId, minimized state 432
        // και timers στη Σκηνή να μην έχουν async race) — το blob/ArrayBuffer επιλύεται μέσα στο render.
        // Μόνο για 'unknown' MIME κάνουμε ασύγκριτη ανίχνευση πρώτα, με φύλακα κατά το κλείσιμο/μεγιστοποίηση.
        if (kind === 'unknown' && typeof window.resolveAttachmentUrl === 'function' && typeof url === 'string' && url.startsWith('local://')) {
            Promise.resolve(window.resolveAttachmentUrl(url, customTitle || type)).then(resolved => {
                if (!resolved || !resolved.url) return;
                if (!(opts && opts.userInitiated) && (this._isEditorOpen() || window.isVisualLayerOpen)) return;
                this.loadContent(resolved.url, resolved.mime || type, customTitle, Object.assign({}, probe, { originalUrl: url }), opts);
            });
            return;
        }

        const effectiveKey = (probe && probe.originalUrl) || url || (probe.id || probe.asset_id || customTitle || 'abc');
        const viewerId = this.getIdFromUrl(effectiveKey);
        const userInitiated = !!(opts && opts.userInitiated);
        const startMinimized = !!(opts && opts.startMinimized);
        const forceExpanded = !!(opts && opts.forceExpanded);
        const hiddenByVisualLayer = !!(opts && opts.hiddenByVisualLayer);
        const restoreRect = (opts && opts.restoreRect && typeof opts.restoreRect === 'object') ? opts.restoreRect : null;

        if (userInitiated && !startMinimized && !hiddenByVisualLayer && typeof window !== 'undefined' && (window.isVisualLayerOpen || document.getElementById('stageVisualLayer')?.style.display === 'flex') && typeof window.closeVisualLayer === 'function') {
            document.querySelectorAll('.floating-window[data-hidden-by-visual-layer="1"]').forEach(fw => {
                if (fw.id === viewerId) delete fw.dataset.hiddenByVisualLayer;
            });
            window._fwSkipMinimizeOnVisualClose = true;
            try {
                window.closeVisualLayer();
            } finally {
                window._fwSkipMinimizeOnVisualClose = false;
            }
        }

        // Αν υπάρχει ήδη, απλά εμφάνισέ το και φέρτο μπροστά
        if (this.instances[viewerId] && document.getElementById(viewerId)) {
            const inst = this.instances[viewerId];
            delete inst.el.dataset.hiddenByVisualLayer;
            if (inst.el.style.display === 'none') {
                inst.el.style.display = 'flex';
            }
            if (startMinimized) {
                this.setMinimized(viewerId, true, { skipSave: true });
            } else if (inst.isMinimized) {
                this.setMinimized(viewerId, false);
            }
            this.clampToViewport(viewerId);
            this.bringToFront(viewerId);
            if (!inst.isMinimized) this.refreshContent(viewerId);
            return;
        }

        const viewer = document.createElement('div');
        viewer.id = viewerId;
        viewer.className = 'floating-window';
        viewer.dataset.url = String(url || '');

        const isMob = typeof window.isMobileView === 'function' && window.isMobileView();
        const winW = Math.max(240, window.innerWidth || document.documentElement?.clientWidth || 1024);
        const winH = Math.max(240, window.innerHeight || document.documentElement?.clientHeight || 720);
        const cascade = Math.max(0, Number(opts && opts.cascadeIndex) || 0);
        const defW = isMob ? Math.min(340, winW - 16) : Math.min(460, Math.min(winW - 16, Math.floor(winW * 0.44)));
        const defH = isMob ? Math.min(420, Math.min(winH - 24, Math.floor(winH * 0.62))) : Math.min(540, Math.min(winH - 24, Math.floor(winH * 0.68)));
        const baseLeft = isMob
            ? Math.max(8, Math.floor((winW - defW) / 2))
            : Math.max(8, Math.min(winW - defW - 8, Math.floor(winW * 0.08) + cascade * 28));
        const baseTop = Math.max(8, Math.min(winH - defH - 8, (isMob ? Math.min(56, Math.max(8, winH - defH - 8)) : Math.floor(winH * 0.10)) + cascade * 28));

        viewer.style.cssText = `position:fixed; top:${baseTop}px; left:${baseLeft}px; width:${defW}px; height:${defH}px; max-width:calc(100vw - 16px); max-height:calc(100dvh - 24px); z-index:501; display:flex; flex-direction:column; overflow:hidden; resize:both; box-sizing:border-box;`;

        // Έλεγχος Stage Visibility για κινητά (όχι αν άνοιξε ρητά ο χρήστης από Tools -> Stage/Tools)
        if (isMob && !(opts && opts.userInitiated)) {
            const mainZone = document.getElementById('mainZone');
            const isStageActive = mainZone ? mainZone.classList.contains('mobile-view-active') : true;
            if (!isStageActive) viewer.style.display = 'none';
        }

        const esc = (v) => this._esc(v);
        const titleText = String(customTitle || probe.name || type || 'Attachment');
        const safeTitleHtml = esc(titleText.replace(/\.abc$/i, ''));
        const iconClass = kind === 'abc' ? 'fas fa-music' : (kind === 'image' ? 'fas fa-image' : 'fas fa-file-pdf');

        const expandBtnHtml = `<button type="button" class="fw-btn-expand" onclick="FloatingTools.expandToStage('${viewerId}')" title="${esc(typeof t === 'function' ? t('ttl_maximize_score', 'Μεγιστοποίηση στη Σκηνή') : 'Μεγιστοποίηση στη Σκηνή')}" aria-label="${esc(typeof t === 'function' ? t('ttl_maximize_score', 'Μεγιστοποίηση στη Σκηνή') : 'Μεγιστοποίηση στη Σκηνή')}"><i class="fas fa-expand"></i></button>`;
        const opacityTitle = esc(typeof t === 'function' ? t('ttl_fw_opacity', 'Διαφάνεια παραθύρου') : 'Διαφάνεια παραθύρου');
        const lockTitle = esc(typeof t === 'function' ? t('ttl_fw_passthrough', 'Διαπερατό (κλικ & κύλιση περνούν στους στίχους)') : 'Διαπερατό (κλικ & κύλιση περνούν στους στίχους)');
        const viewPrefs = this.getViewPrefs();
        const curPct = Math.round((viewPrefs.opacity || 1) * 100);

        viewer.innerHTML = `
            <div class="fw-header" id="${viewerId}-header">
                <span class="fw-title"><i class="${iconClass}"></i> ${safeTitleHtml}</span>
                <div class="fw-controls">
                    <label class="fw-opacity-wrap" title="${opacityTitle}">
                        <i class="fas fa-adjust" aria-hidden="true"></i>
                        <input type="range" class="fw-opacity-slider" min="30" max="100" step="5" value="${curPct}" aria-label="${opacityTitle}" oninput="FloatingTools.setOpacityPercent(this.value)">
                    </label>
                    <button type="button" class="fw-btn-lock${viewPrefs.passThrough ? ' is-active' : ''}" onclick="FloatingTools.togglePassThrough('${viewerId}')" title="${lockTitle}" aria-label="${lockTitle}" aria-pressed="${viewPrefs.passThrough ? 'true' : 'false'}"><i class="fas ${viewPrefs.passThrough ? 'fa-lock' : 'fa-unlock'}" aria-hidden="true"></i></button>
                    ${expandBtnHtml}
                    <button type="button" class="fw-btn-min" onclick="FloatingTools.toggleMinimize('${viewerId}')" title="${esc(typeof t === 'function' ? t('ttl_minimize', 'Ελαχιστοποίηση') : 'Ελαχιστοποίηση')}" aria-label="${esc(typeof t === 'function' ? t('ttl_minimize', 'Ελαχιστοποίηση') : 'Ελαχιστοποίηση')}"><i class="fas fa-minus"></i></button>
                    <button type="button" class="fw-btn-close" onclick="FloatingTools.close('${viewerId}')" title="${esc(typeof t === 'function' ? t('btn_close', 'Κλείσιμο') : 'Κλείσιμο')}" aria-label="${esc(typeof t === 'function' ? t('btn_close', 'Κλείσιμο') : 'Κλείσιμο')}"><i class="fas fa-times"></i></button>
                </div>
            </div>
            <div class="fw-body" id="${viewerId}-body">
                <div style="padding:20px; text-align:center; color:#64748b;">
                    <i class="fas fa-spinner fa-spin fa-2x"></i>
                    <p style="margin:8px 0 0;">Loading...</p>
                </div>
            </div>
            <div class="fw-resizer" id="${viewerId}-resizer"></div>
        `;

        document.body.appendChild(viewer);
        this.instances[viewerId] = {
            el: viewer,
            isMinimized: false,
            url: String(url || ''),
            title: titleText,
            kind,
            attObj: probe,
            abcSource: null,
            pdfObj: null,
            pdfPage: (opts && Number(opts.restorePage) > 0) ? Number(opts.restorePage) : 1,
            pdfRendering: false,
            _restorePage: (opts && Number(opts.restorePage) > 0) ? Number(opts.restorePage) : 0,
            _restoreScrollTop: (opts && Number(opts.restoreScrollTop) > 0) ? Number(opts.restoreScrollTop) : 0,
            _silentRestore: !!(opts && opts.silentRestore),
            _targetSongId: (opts && opts.targetSongId) || null,
            lastWidth: Math.round(viewer.getBoundingClientRect().width || defW)
        };
        this.bringToFront(viewerId);

        // Events για z-index
        viewer.addEventListener('mousedown', () => this.bringToFront(viewerId));
        viewer.addEventListener('touchstart', () => this.bringToFront(viewerId), { passive: true });

        this.makeDraggable(viewer, viewerId);
        this.makeResizable(viewer, viewerId);

        // Εφαρμογή σωσμένου layout ΠΡΙΝ τη φόρτωση περιεχομένου, ώστε να έχουμε τις σωστές διαστάσεις
        if (url && !restoreRect) {
            this.applySavedLayout(viewerId, url, { forceExpanded: forceExpanded || (userInitiated && !startMinimized), forceMinimized: startMinimized });
        }
        if (restoreRect) {
            if (Number.isFinite(restoreRect.left)) viewer.style.left = restoreRect.left + 'px';
            if (Number.isFinite(restoreRect.top)) viewer.style.top = restoreRect.top + 'px';
            if (!startMinimized) {
                if (Number.isFinite(restoreRect.width) && restoreRect.width > 0) viewer.style.width = restoreRect.width + 'px';
                if (Number.isFinite(restoreRect.height) && restoreRect.height > 0) viewer.style.height = restoreRect.height + 'px';
            }
        }
        if (startMinimized && !this.instances[viewerId].isMinimized) {
            this.setMinimized(viewerId, true, { skipSave: true });
            if (restoreRect) {
                if (Number.isFinite(restoreRect.left)) viewer.style.left = restoreRect.left + 'px';
                if (Number.isFinite(restoreRect.top)) viewer.style.top = restoreRect.top + 'px';
            }
        }
        this.clampToViewport(viewerId);
        this.applyViewPrefs(viewerId);
        if (hiddenByVisualLayer) {
            viewer.dataset.hiddenByVisualLayer = '1';
            viewer.style.display = 'none';
        }

        // ResizeObserver: αποθήκευση layout ΚΑΙ νέο render αν άλλαξε το πλάτος
        const instance = this.instances[viewerId];
        const resizeObserver = new ResizeObserver(() => {
            const inst = this.instances[viewerId];
            if (!inst || inst.isMinimized || viewer.style.display === 'none') return;
            const curW = Math.round(viewer.getBoundingClientRect().width || 0);
            this.saveLayout(viewerId);
            if (curW >= 140 && Math.abs(curW - (inst.lastWidth || 0)) > 10) {
                inst.lastWidth = curW;
                clearTimeout(inst._resizeTimer);
                inst._resizeTimer = setTimeout(() => this.refreshContent(viewerId), 80);
            }
        });
        resizeObserver.observe(viewer);
        instance.resizeObserver = resizeObserver;

        // Φόρτωση του περιεχομένου (ποτέ pdfjsLib αν kind !== 'pdf'!)
        if (kind === 'unknown' && typeof window.detectAttachmentKind === 'function') {
            window.detectAttachmentKind(probe).then(resolvedKind => {
                if (!this.instances[viewerId]) return;
                this._renderByKind(viewerId, resolvedKind || 'unknown');
            }).catch(() => {
                if (!this.instances[viewerId]) return;
                this._renderByKind(viewerId, 'unknown');
            });
        } else {
            this._renderByKind(viewerId, kind);
        }
    },

    _loadAbcIntoInstance: function(viewerId) {
        const inst = this.instances[viewerId];
        if (!inst) return;
        const paper = document.getElementById(`${viewerId}-abc-paper`);
        if (!paper) return;

        const inlineContent = inst.attObj && inst.attObj.content;
        const loadPromise = inlineContent
            ? Promise.resolve(inlineContent)
            : (inst.url && inst.url.startsWith('local://') && typeof window.soloGetLocalAssetText === 'function')
                ? window.soloGetLocalAssetText(inst.url)
                : fetch(inst.url, { cache: 'no-cache' }).then(res => {
                    if (!res.ok) throw new Error('HTTP ' + res.status);
                    return res.text();
                });

        loadPromise.then(abcSource => {
            if (!this.instances[viewerId] || !document.getElementById(`${viewerId}-abc-paper`)) return;
            const instCur = this.instances[viewerId];
            if (instCur._targetSongId && typeof currentSongId !== 'undefined' && currentSongId !== instCur._targetSongId) {
                this.close(viewerId);
                return;
            }
            const cleanSrc = String(abcSource || '').trim();
            if (!cleanSrc) {
                if (instCur._silentRestore) {
                    this.close(viewerId);
                    return;
                }
                const emptyMsg = typeof t === 'function' ? t('msg_empty_abc', 'Κενή παρτιτούρα ABC.') : 'Κενή παρτιτούρα ABC.';
                paper.innerHTML = `<div style="padding:16px; color:#64748b; text-align:center;">${this._esc(emptyMsg)}</div>`;
                return;
            }
            instCur.abcSource = abcSource;
            this._renderAbcAfterLayout(viewerId, 0);
        }).catch(err => {
            const instCur = this.instances[viewerId];
            if (instCur && instCur._silentRestore) {
                console.warn('[FloatingTools] Silent ABC restore skipped:', err);
                this.close(viewerId);
                return;
            }
            const p = document.getElementById(`${viewerId}-abc-paper`);
            const errPrefix = typeof t === 'function' ? t('msg_err_abc_load', 'Σφάλμα φόρτωσης ABC:') : 'Σφάλμα φόρτωσης ABC:';
            if (p) p.innerHTML = `<div style="padding:16px; color:#b91c1c;">${this._esc(errPrefix)} ${this._esc(err.message)}</div>`;
        });
    },

    _bindStageHalfTap: function(stageEl, onPrev, onNext) {
        if (!stageEl || stageEl._fwHalfTapBound) return;
        stageEl._fwHalfTapBound = true;
        let downX = 0, downY = 0;
        stageEl.addEventListener('pointerdown', (e) => {
            downX = e.clientX || 0;
            downY = e.clientY || 0;
        }, { passive: true });
        stageEl.addEventListener('click', (e) => {
            if (e.target && e.target.closest && e.target.closest('button, a, .fw-pager')) return;
            const dx = (e.clientX || 0) - downX;
            const dy = (e.clientY || 0) - downY;
            if (Math.hypot(dx, dy) > 12) return;
            const rect = stageEl.getBoundingClientRect();
            if (!rect || rect.width <= 0) return;
            const midX = rect.left + rect.width / 2;
            if ((e.clientX || 0) < midX) {
                if (typeof onPrev === 'function') onPrev();
            } else {
                if (typeof onNext === 'function') onNext();
            }
        });
    },

    _renderAbcAfterLayout: function(viewerId, attempt) {
        const inst = this.instances[viewerId];
        if (!inst || !inst.abcSource) return;
        const paper = document.getElementById(`${viewerId}-abc-paper`);
        const pagesEl = document.getElementById(`${viewerId}-abc-pages`);
        if (!paper || !document.body.contains(paper)) return;

        // Αν είναι ελαχιστοποιημένο ή κρυφό, θα γίνει render στο toggleMinimize/εμφάνιση
        if (inst.isMinimized || inst.el.style.display === 'none') return;

        const bodyEl = document.getElementById(`${viewerId}-body`);
        const measuredW = Math.floor(paper.clientWidth || (bodyEl ? bodyEl.clientWidth : 0) || inst.el.clientWidth || 0);
        if (measuredW < 80 && attempt < 8) {
            requestAnimationFrame(() => this._renderAbcAfterLayout(viewerId, attempt + 1));
            return;
        }
        const cw = Math.max(200, measuredW || 380);
        const curSong = (typeof currentSongId !== 'undefined' && currentSongId && typeof library !== 'undefined' && Array.isArray(library))
            ? library.find(x => x && x.id === currentSongId)
            : null;
        let savedVt = (inst.attObj && inst.attObj.transpose !== undefined) ? (parseInt(inst.attObj.transpose, 10) || 0) : 0;
        if ((!inst.attObj || inst.attObj.transpose === undefined) && curSong && Array.isArray(curSong.attachments)) {
            const mId = inst.attObj && (inst.attObj.asset_id || inst.attObj.id);
            const liveAtt = curSong.attachments.find(a => a && ((mId && (String(a.asset_id || '') === String(mId) || String(a.id || '') === String(mId))) || (inst.url && a.url === inst.url)));
            if (liveAtt && liveAtt.transpose !== undefined) savedVt = parseInt(liveAtt.transpose, 10) || 0;
        }
        const stageVt = (typeof state !== 'undefined' && state) ? ((state.t || 0) - (state.c || 0)) : 0;
        const totalVt = savedVt + stageVt;
        const prep = (typeof window.prepareAbcRender === 'function')
            ? window.prepareAbcRender(inst.abcSource, totalVt, { songKey: curSong ? (curSong.key || '') : '', chordSemitones: stageVt })
            : { text: inst.abcSource, visualTranspose: totalVt || 0 };
        const renderAbcText = prep.text;

        if (typeof ABCJS === 'undefined') {
            if (pagesEl) {
                pagesEl.innerHTML = `<div class="fw-abc-page" data-page="1"><pre style="white-space:pre-wrap; font-family:monospace;">${this._esc(renderAbcText)}</pre></div>`;
            } else {
                paper.textContent = renderAbcText;
            }
            return;
        }
        const renderOptions = {
            responsive: 'resize',
            paddingleft: 0,
            paddingright: 0,
            add_classes: true,
            oneSvgPerLine: true,
            staffwidth: Math.max(180, cw - 24)
        };
        if (prep.visualTranspose) renderOptions.visualTranspose = prep.visualTranspose;

        const tabInfo = (typeof window.parseMnotesTab === 'function')
            ? window.parseMnotesTab(renderAbcText)
            : { enabled: false };
        if (tabInfo.enabled && tabInfo.tuning) {
            renderOptions.tablature = [{
                instrument: (tabInfo.instrument === 'bass' ? 'bass' : 'guitar'),
                tuning: tabInfo.tuning
            }];
        }

        const targetContainer = pagesEl || paper;
        const staging = document.createElement('div');
        staging.id = `${viewerId}-abc-staging`;
        staging.style.cssText = 'width:100%; visibility:hidden; position:relative;';
        targetContainer.innerHTML = '';
        targetContainer.appendChild(staging);

        ABCJS.renderAbc(staging.id, renderAbcText, renderOptions);
        inst.lastWidth = Math.round(inst.el.getBoundingClientRect().width || cw);
        staging.querySelectorAll('.abcjs-tab-staff .abcjs-clef').forEach(clef => {
            clef.style.display = 'none';
        });

        const children = Array.from(staging.children);
        const rawH = Math.floor(paper.clientHeight || (bodyEl ? bodyEl.clientHeight : 0) || inst.el.clientHeight || 320);
        const pagerReserve = 52;
        const pageMaxH = Math.max(160, rawH - pagerReserve - 16);

        const buckets = [];
        let currentBucket = [];
        let accH = 0;
        children.forEach(node => {
            const rectH = Math.ceil(node.getBoundingClientRect().height || 0);
            const itemH = rectH > 0 ? rectH : 80;
            if (currentBucket.length > 0 && (accH + itemH) > pageMaxH) {
                buckets.push(currentBucket);
                currentBucket = [node];
                accH = itemH;
            } else {
                currentBucket.push(node);
                accH += itemH;
            }
        });
        if (currentBucket.length > 0) buckets.push(currentBucket);
        if (buckets.length === 0) buckets.push([]);

        targetContainer.innerHTML = '';
        buckets.forEach((items, i) => {
            const pg = document.createElement('div');
            pg.className = 'fw-abc-page';
            pg.dataset.page = String(i + 1);
            items.forEach(node => pg.appendChild(node));
            targetContainer.appendChild(pg);
        });

        inst.abcTotalPages = buckets.length;
        const targetAbcPage = (inst._restorePage && Number(inst._restorePage) > 0)
            ? Number(inst._restorePage)
            : (inst.abcPage || 1);
        inst._restorePage = 0;
        inst.abcPage = Math.max(1, Math.min(buckets.length, targetAbcPage));
        const pager = document.getElementById(`${viewerId}-abc-pager`);
        if (pager) {
            pager.hidden = buckets.length <= 1;
        }
        if (buckets.length > 1) {
            this._bindStageHalfTap(
                paper,
                () => this.prevAbcPage(viewerId),
                () => this.nextAbcPage(viewerId)
            );
        }
        this.renderAbcPageInInstance(viewerId, inst.abcPage);
        if (inst._restoreScrollTop && Number(inst._restoreScrollTop) > 0) {
            const targetTop = Number(inst._restoreScrollTop);
            inst._restoreScrollTop = 0;
            paper.scrollTop = targetTop;
            requestAnimationFrame(() => {
                if (this.instances[viewerId] && paper) paper.scrollTop = targetTop;
            });
        }
    },

    renderAbcPageInInstance: function(viewerId, pageNum) {
        const inst = this.instances[viewerId];
        if (!inst) return;
        const total = inst.abcTotalPages || 1;
        const cur = Math.max(1, Math.min(total, pageNum || 1));
        inst.abcPage = cur;
        const pagesEl = document.getElementById(`${viewerId}-abc-pages`);
        if (pagesEl) {
            pagesEl.querySelectorAll('.fw-abc-page').forEach(pg => {
                pg.style.display = (Number(pg.dataset.page) === cur) ? 'block' : 'none';
            });
        }
        const paper = document.getElementById(`${viewerId}-abc-paper`);
        if (paper) paper.scrollTop = 0;
        const info = document.getElementById(`${viewerId}-abc-info`);
        if (info) info.textContent = `${cur} / ${total}`;
        const pager = document.getElementById(`${viewerId}-abc-pager`);
        if (pager) {
            const prevBtn = pager.querySelector('.fw-page-prev');
            const nextBtn = pager.querySelector('.fw-page-next');
            if (prevBtn) prevBtn.disabled = cur <= 1;
            if (nextBtn) nextBtn.disabled = cur >= total;
        }
    },

    prevAbcPage: function(viewerId) {
        const inst = this.instances[viewerId];
        if (!inst || (inst.abcPage || 1) <= 1) return;
        this.renderAbcPageInInstance(viewerId, (inst.abcPage || 1) - 1);
    },

    nextAbcPage: function(viewerId) {
        const inst = this.instances[viewerId];
        if (!inst || (inst.abcPage || 1) >= (inst.abcTotalPages || 1)) return;
        this.renderAbcPageInInstance(viewerId, (inst.abcPage || 1) + 1);
    },

    _loadPdfIntoInstance: function(viewerId) {
        const inst = this.instances[viewerId];
        const body = document.getElementById(`${viewerId}-body`);
        if (!inst || !body) return;

        if (typeof pdfjsLib === 'undefined') {
            body.innerHTML = `<iframe src="${inst.url}#toolbar=0" style="width:100%; height:100%; border:none;"></iframe>`;
            return;
        }
        pdfjsLib.GlobalWorkerOptions.workerSrc = 'libs/pdf.worker.min.js';

        const prevLbl = this._esc(typeof t === 'function' ? t('btn_prev_page', 'Προηγούμενη σελίδα') : 'Προηγούμενη σελίδα');
        const nextLbl = this._esc(typeof t === 'function' ? t('btn_next_page', 'Επόμενη σελίδα') : 'Επόμενη σελίδα');
        body.innerHTML = `
            <div class="fw-pdf-wrap">
                <div class="fw-pdf-stage" id="${viewerId}-pdf-stage">
                    <canvas id="${viewerId}-pdf-canvas"></canvas>
                </div>
                <div class="fw-pager" id="${viewerId}-pdf-pager">
                    <button type="button" class="fw-page-btn fw-page-prev" onclick="FloatingTools.prevPdfPage('${viewerId}')" aria-label="${prevLbl}">◀</button>
                    <span class="fw-page-info" id="${viewerId}-pdf-info">1 / ?</span>
                    <button type="button" class="fw-page-btn fw-page-next" onclick="FloatingTools.nextPdfPage('${viewerId}')" aria-label="${nextLbl}">▶</button>
                </div>
            </div>
        `;
        this._bindStageHalfTap(
            document.getElementById(`${viewerId}-pdf-stage`),
            () => this.prevPdfPage(viewerId),
            () => this.nextPdfPage(viewerId)
        );

        const srcPromise = (inst.url && inst.url.startsWith('local://') && typeof window.soloGetLocalAssetArrayBuffer === 'function')
            ? window.soloGetLocalAssetArrayBuffer(inst.url).then(buf => ({ data: buf }))
            : (inst.url && inst.url.startsWith('local://') && typeof window.resolveAttachmentUrl === 'function')
                ? Promise.resolve(window.resolveAttachmentUrl(inst.url, inst.title || 'PDF')).then(r => (r && r.url) ? r.url : inst.url)
                : Promise.resolve(inst.url);

        srcPromise.then(src => pdfjsLib.getDocument(src).promise).then(pdf => {
            if (!this.instances[viewerId]) return;
            const instCur = this.instances[viewerId];
            if (instCur._targetSongId && typeof currentSongId !== 'undefined' && currentSongId !== instCur._targetSongId) {
                this.close(viewerId);
                return;
            }
            instCur.pdfObj = pdf;
            const wantPage = (instCur._restorePage && Number(instCur._restorePage) > 0) ? Number(instCur._restorePage) : 1;
            instCur._restorePage = 0;
            instCur.pdfPage = Math.max(1, Math.min(pdf.numPages, wantPage));
            this._renderPdfPageInInstance(viewerId);
        }).catch(err => {
            const instCur = this.instances[viewerId];
            if (instCur && instCur._silentRestore) {
                console.warn('[FloatingTools] Silent PDF restore skipped:', err);
                this.close(viewerId);
                return;
            }
            const stg = document.getElementById(`${viewerId}-pdf-stage`);
            const errPrefix = typeof t === 'function' ? t('msg_err_pdf_load', 'Σφάλμα φόρτωσης PDF') : 'Σφάλμα φόρτωσης PDF';
            if (stg) stg.innerHTML = `<div style="padding:16px; color:#b91c1c;">${this._esc(errPrefix)}: ${this._esc(err.message)}</div>`;
        });
    },

    _renderPdfPageInInstance: function(viewerId) {
        const inst = this.instances[viewerId];
        if (!inst || !inst.pdfObj || inst.isMinimized || inst.el.style.display === 'none') return;
        const canvas = document.getElementById(`${viewerId}-pdf-canvas`);
        const stage = document.getElementById(`${viewerId}-pdf-stage`);
        if (!canvas || !stage) return;

        inst._pdfRenderGen = (inst._pdfRenderGen || 0) + 1;
        const myGen = inst._pdfRenderGen;

        inst.pdfObj.getPage(inst.pdfPage).then(page => {
            if (!this.instances[viewerId] || inst._pdfRenderGen !== myGen) return;
            if (inst.isMinimized || inst.el.style.display === 'none' || !document.body.contains(canvas)) return;
            const stageW = Math.max(200, Math.floor((stage.clientWidth || inst.el.clientWidth || 380) - 16));
            const baseVp = page.getViewport({ scale: 1 });
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const fitScale = Math.max(0.6, stageW / Math.max(1, baseVp.width));
            const vp = page.getViewport({ scale: fitScale * dpr });
            const ctx = canvas.getContext('2d');

            const runRender = () => {
                if (!this.instances[viewerId] || inst._pdfRenderGen !== myGen) return;
                if (!document.body.contains(canvas)) return;
                canvas.width = Math.round(vp.width);
                canvas.height = Math.round(vp.height);
                canvas.style.width = `${Math.round(stageW)}px`;
                canvas.style.height = 'auto';
                const task = page.render({ canvasContext: ctx, viewport: vp });
                inst._pdfRenderTask = task;
                task.promise.catch(err => {
                    if (err && err.name === 'RenderingCancelledException') return;
                    console.warn('[FloatingPDF] render error:', err);
                }).finally(() => {
                    if (inst._pdfRenderTask === task) inst._pdfRenderTask = null;
                    if (inst._restoreScrollTop && Number(inst._restoreScrollTop) > 0 && inst._pdfRenderGen === myGen) {
                        stage.scrollTop = Number(inst._restoreScrollTop);
                        inst._restoreScrollTop = 0;
                    }
                });

                const info = document.getElementById(`${viewerId}-pdf-info`);
                if (info) {
                    info.textContent = `${inst.pdfPage} / ${inst.pdfObj.numPages}`;
                }
                const pager = document.getElementById(`${viewerId}-pdf-pager`);
                if (pager) {
                    const prevBtn = pager.querySelector('.fw-page-prev');
                    const nextBtn = pager.querySelector('.fw-page-next');
                    if (prevBtn) prevBtn.disabled = inst.pdfPage <= 1;
                    if (nextBtn) nextBtn.disabled = inst.pdfPage >= inst.pdfObj.numPages;
                }
            };

            if (inst._pdfRenderTask) {
                const prev = inst._pdfRenderTask;
                try { prev.cancel(); } catch (_) {}
                Promise.resolve(prev.promise).catch(() => {}).then(runRender);
            } else {
                runRender();
            }
        });
    },

    prevPdfPage: function(viewerId) {
        const inst = this.instances[viewerId];
        if (!inst || !inst.pdfObj || inst.pdfPage <= 1) return;
        inst.pdfPage--;
        this._renderPdfPageInInstance(viewerId);
    },

    nextPdfPage: function(viewerId) {
        const inst = this.instances[viewerId];
        if (!inst || !inst.pdfObj || inst.pdfPage >= inst.pdfObj.numPages) return;
        inst.pdfPage++;
        this._renderPdfPageInInstance(viewerId);
    },

    refreshContent: function(viewerId) {
        const inst = this.instances[viewerId];
        if (!inst || inst.isMinimized) return;
        if (inst.kind === 'abc' && inst.abcSource) {
            this._renderAbcAfterLayout(viewerId, 0);
        } else if (inst.kind === 'pdf' && inst.pdfObj) {
            const stage = document.getElementById(`${viewerId}-pdf-stage`);
            if (stage && stage.scrollTop > 0 && !inst._restoreScrollTop) {
                inst._restoreScrollTop = stage.scrollTop;
            }
            this._renderPdfPageInInstance(viewerId);
        }
    },

    setMinimized: function(viewerId, wantMin, opts) {
        const instance = this.instances[viewerId];
        if (!instance) return;
        const viewer = instance.el;
        const body = document.getElementById(`${viewerId}-body`);
        const nextState = !!wantMin;

        instance.isMinimized = nextState;
        viewer.classList.toggle('is-minimized', nextState);

        if (nextState) {
            if (body) body.style.display = 'none';
            viewer.style.height = 'auto';
            const vw = Math.max(240, window.innerWidth || document.documentElement?.clientWidth || 1024);
            viewer.style.width = Math.min(280, Math.max(200, vw - 16)) + 'px';
        } else {
            if (body) body.style.display = 'flex';
            const saved = localStorage.getItem('mnotes_viewer_layouts');
            let restored = false;
            if (saved && viewer.dataset.url) {
                try {
                    const layout = JSON.parse(saved)[viewer.dataset.url];
                    if (layout && layout.width) { viewer.style.width = layout.width; restored = true; }
                    if (layout && layout.height) { viewer.style.height = layout.height; restored = true; }
                } catch (_) {}
            }
            if (!restored) {
                const isMob = typeof window.isMobileView === 'function' && window.isMobileView();
                const vw = Math.max(240, window.innerWidth || document.documentElement?.clientWidth || 1024);
                const vh = Math.max(240, window.innerHeight || document.documentElement?.clientHeight || 720);
                const defW = isMob ? Math.min(340, vw - 16) : Math.min(450, vw - 16);
                const defH = isMob ? Math.min(420, Math.min(vh - 24, Math.floor(vh * 0.62))) : Math.min(520, vh - 24);
                viewer.style.width = defW + 'px';
                viewer.style.height = defH + 'px';
            }
        }
        this.clampToViewport(viewerId);
        this.applyViewPrefs(viewerId);
        if (!nextState) {
            requestAnimationFrame(() => this.refreshContent(viewerId));
        }
        if (!(opts && opts.skipSave)) {
            this.saveLayout(viewerId);
        }
    },

    toggleMinimize: function(viewerId) {
        const instance = this.instances[viewerId];
        if (!instance) return;
        this.setMinimized(viewerId, !instance.isMinimized);
    },

    expandToStage: function(viewerId, urlArg, titleArg) {
        const inst = this.instances[viewerId];
        const url = inst ? inst.url : urlArg;
        const title = inst ? inst.title : titleArg;
        const kind = inst ? inst.kind : this._detectKind(url, null, title);
        const attObj = inst ? inst.attObj : null;

        // ΜΗΝ κλείνεις οριστικά το αιωρούμενο παράθυρο: η openLayer() το κρύβει προσωρινά
        // (data-hidden-by-visual-layer="1") ώστε με Esc/Κλείσιμο να επανέρχεται σωστά.
        if (kind === 'abc' && typeof window.showScoreInLayer === 'function') {
            window.showScoreInLayer(url, title, attObj || { url, name: title, category: 'score' });
        } else if (kind === 'image' && typeof window.showImageInLayer === 'function') {
            window.showImageInLayer(url, title);
        } else if (kind === 'pdf' && typeof window.showPdfInLayer === 'function') {
            window.showPdfInLayer(url, title, attObj);
        } else if (typeof window.showUnsupportedInLayer === 'function') {
            window.showUnsupportedInLayer(url, title);
        } else if (typeof window.showPdfInLayer === 'function') {
            window.showPdfInLayer(url, title, attObj);
        }
    },

    makeDraggable: function(el, viewerId) {
        let pos1 = 0, pos2 = 0, pos3 = 0, pos4 = 0;
        let startX = 0, startY = 0, dragMoved = false, wasTouch = false, lastTouchEndAt = 0;
        const header = document.getElementById(`${viewerId}-header`);

        header.onmousedown = dragMouseDown;
        header.ontouchstart = dragMouseDown;

        function dragMouseDown(e) {
            e = e || window.event;
            if (e.target && e.target.closest && e.target.closest('button, input, .fw-opacity-wrap')) return;
            wasTouch = (e.type === 'touchstart');
            if (!wasTouch && Date.now() - lastTouchEndAt < 400) return;
            startX = e.clientX || (e.touches ? e.touches[0].clientX : 0);
            startY = e.clientY || (e.touches ? e.touches[0].clientY : 0);
            pos3 = startX;
            pos4 = startY;
            dragMoved = false;
            document.onmouseup = closeDragElement;
            document.onmousemove = elementDrag;
            document.ontouchend = closeDragElement;
            document.ontouchmove = elementDrag;
            FloatingTools.bringToFront(viewerId);
        }

        function elementDrag(e) {
            e = e || window.event;
            const clientX = e.clientX || (e.touches ? e.touches[0].clientX : 0);
            const clientY = e.clientY || (e.touches ? e.touches[0].clientY : 0);
            if (!dragMoved && Math.hypot(clientX - startX, clientY - startY) > 6) {
                dragMoved = true;
            }
            if (!dragMoved) return;
            e.preventDefault();
            pos1 = pos3 - clientX;
            pos2 = pos4 - clientY;
            pos3 = clientX;
            pos4 = clientY;
            const vw = Math.max(240, window.innerWidth || document.documentElement?.clientWidth || 1024);
            const vh = Math.max(240, window.innerHeight || document.documentElement?.clientHeight || 720);
            const curW = el.offsetWidth || 240;
            const curH = el.offsetHeight || 48;
            const maxLeft = Math.max(8, vw - curW - 8);
            const maxTop = Math.max(8, vh - curH - 8);
            el.style.top = Math.max(8, Math.min(maxTop, el.offsetTop - pos2)) + 'px';
            el.style.left = Math.max(8, Math.min(maxLeft, el.offsetLeft - pos1)) + 'px';
        }

        function closeDragElement() {
            document.onmouseup = null;
            document.onmousemove = null;
            document.ontouchend = null;
            document.ontouchmove = null;
            if (wasTouch) lastTouchEndAt = Date.now();
            const inst = FloatingTools.instances[viewerId];
            if (!dragMoved && inst && inst.isMinimized) {
                FloatingTools.setMinimized(viewerId, false);
                return;
            }
            if (dragMoved) {
                FloatingTools.clampToViewport(viewerId);
                FloatingTools.saveLayout(viewerId);
            }
        }
    },

    makeResizable: function(el, viewerId) {
        const resizer = document.getElementById(`${viewerId}-resizer`);
        resizer.addEventListener('mousedown', initResize, false);
        resizer.addEventListener('touchstart', initResize, { passive: false });

        function initResize(e) {
            e.preventDefault();
            window.addEventListener('mousemove', Resize, false);
            window.addEventListener('mouseup', stopResize, false);
            window.addEventListener('touchmove', Resize, { passive: false });
            window.addEventListener('touchend', stopResize, false);
            FloatingTools.bringToFront(viewerId);
        }
        function Resize(e) {
            const clientX = e.clientX || (e.touches ? e.touches[0].clientX : 0);
            const clientY = e.clientY || (e.touches ? e.touches[0].clientY : 0);
            const vw = Math.max(240, window.innerWidth || document.documentElement?.clientWidth || 1024);
            const vh = Math.max(240, window.innerHeight || document.documentElement?.clientHeight || 720);
            const maxW = Math.max(220, vw - el.offsetLeft - 8);
            const maxH = Math.max(150, vh - el.offsetTop - 8);
            el.style.width = Math.min(maxW, Math.max(220, (clientX - el.offsetLeft))) + 'px';
            el.style.height = Math.min(maxH, Math.max(160, (clientY - el.offsetTop))) + 'px';
        }
        function stopResize() {
            window.removeEventListener('mousemove', Resize, false);
            window.removeEventListener('mouseup', stopResize, false);
            window.removeEventListener('touchmove', Resize, false);
            window.removeEventListener('touchend', stopResize, false);
            FloatingTools.clampToViewport(viewerId);
            FloatingTools.saveLayout(viewerId);
            FloatingTools.refreshContent(viewerId);
        }
    },

    // Αποθηκεύει το layout με βάση το URL για να το θυμάται πάντα!
    saveLayout: function(viewerId) {
        const instance = this.instances[viewerId];
        if (!instance) return;
        const el = instance.el;
        const url = el.dataset.url;
        if (!url) return;

        const storageKey = 'mnotes_viewer_layouts';
        let allLayouts = {};
        try { allLayouts = JSON.parse(localStorage.getItem(storageKey) || '{}'); } catch (_) {}
        const layoutToSave = allLayouts[url] || {};

        layoutToSave.top = el.style.top;
        layoutToSave.left = el.style.left;
        layoutToSave.isMinimized = instance.isMinimized;

        if (!instance.isMinimized) {
            const rect = el.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
                layoutToSave.width = Math.round(rect.width) + 'px';
                layoutToSave.height = Math.round(rect.height) + 'px';
            }
        }

        allLayouts[url] = layoutToSave;
        safeSetLocal(storageKey, JSON.stringify(allLayouts));
    },

    clampToViewport: function(viewerId) {
        const instance = this.instances[viewerId];
        if (!instance || !instance.el) return null;
        const el = instance.el;
        const margin = 8;
        const vw = Math.max(240, window.innerWidth || document.documentElement?.clientWidth || 1024);
        const vh = Math.max(240, window.innerHeight || document.documentElement?.clientHeight || 720);
        const maxW = Math.max(200, vw - margin * 2);
        const maxH = Math.max(150, vh - 24);

        let curW, curH;
        el.classList.toggle('is-minimized', !!instance.isMinimized);
        if (instance.isMinimized) {
            curW = Math.min(280, maxW);
            el.style.width = curW + 'px';
            el.style.height = 'auto';
            curH = Math.max(40, el.offsetHeight || 48);
        } else {
            const rawW = parseInt(el.style.width, 10) || Math.round(el.getBoundingClientRect().width) || Math.min(340, maxW);
            const rawH = parseInt(el.style.height, 10) || Math.round(el.getBoundingClientRect().height) || Math.min(420, maxH);
            curW = Math.max(Math.min(220, maxW), Math.min(maxW, rawW));
            curH = Math.max(Math.min(160, maxH), Math.min(maxH, rawH));
            el.style.width = curW + 'px';
            el.style.height = curH + 'px';
        }

        const parsedL = parseInt(el.style.left, 10);
        const rawL = Number.isFinite(parsedL) ? parsedL : Math.round(el.getBoundingClientRect().left || margin);
        const parsedT = parseInt(el.style.top, 10);
        const rawT = Number.isFinite(parsedT) ? parsedT : Math.round(el.getBoundingClientRect().top || margin);
        const maxLeft = Math.max(margin, vw - curW - margin);
        const maxTop = Math.max(margin, vh - curH - margin);
        const clampedL = Math.max(margin, Math.min(maxLeft, rawL));
        const clampedT = Math.max(margin, Math.min(maxTop, rawT));
        el.style.left = clampedL + 'px';
        el.style.top = clampedT + 'px';
        return { left: clampedL, top: clampedT, width: curW, height: curH };
    },

    clampAllToViewport: function() {
        Object.keys(this.instances || {}).forEach(id => {
            const inst = this.instances[id];
            if (!inst || !inst.el || !document.body.contains(inst.el)) return;
            this.clampToViewport(id);
            if (!inst.isMinimized && inst.el.style.display !== 'none') {
                const curW = Math.round(inst.el.getBoundingClientRect().width || 0);
                if (curW >= 140 && Math.abs(curW - (inst.lastWidth || 0)) > 10) {
                    inst.lastWidth = curW;
                    clearTimeout(inst._resizeTimer);
                    inst._resizeTimer = setTimeout(() => this.refreshContent(id), 80);
                }
            }
        });
    },

    applySavedLayout: function(viewerId, url, opts) {
        const saved = localStorage.getItem('mnotes_viewer_layouts');
        if (!saved) return;
        let allLayouts = null;
        try { allLayouts = JSON.parse(saved); } catch (_) { return; }
        const layout = allLayouts[url];
        if (!layout) return;

        const instance = this.instances[viewerId];
        if (!instance) return;
        const el = instance.el;

        const vw = Math.max(240, window.innerWidth || document.documentElement?.clientWidth || 1024);
        const vh = Math.max(240, window.innerHeight || document.documentElement?.clientHeight || 720);

        const forceExpanded = !!(opts && opts.forceExpanded);
        const forceMinimized = !!(opts && opts.forceMinimized);
        instance.isMinimized = forceMinimized ? true : (forceExpanded ? false : !!layout.isMinimized);
        el.classList.toggle('is-minimized', instance.isMinimized);
        if (!instance.isMinimized) {
            document.getElementById(`${viewerId}-body`).style.display = 'flex';
            const parsedW = parseInt(layout.width, 10);
            const parsedH = parseInt(layout.height, 10);
            const clampedW = (Number.isFinite(parsedW) && parsedW > 0) ? Math.min(vw - 16, Math.max(220, parsedW)) : Math.min(450, vw - 16);
            const clampedH = (Number.isFinite(parsedH) && parsedH > 0) ? Math.min(vh - 24, Math.max(160, parsedH)) : Math.min(540, vh - 24);
            el.style.width = clampedW + 'px';
            el.style.height = clampedH + 'px';
        } else {
            document.getElementById(`${viewerId}-body`).style.display = 'none';
            el.style.height = 'auto';
            el.style.width = Math.min(280, Math.max(200, vw - 16)) + 'px';
        }
        if (layout.left) {
            const parsedL = parseInt(layout.left, 10);
            if (Number.isFinite(parsedL)) el.style.left = parsedL + 'px';
        }
        if (layout.top) {
            const parsedT = parseInt(layout.top, 10);
            if (Number.isFinite(parsedT)) el.style.top = parsedT + 'px';
        }
        this.clampToViewport(viewerId);
    }
};

if (typeof window !== 'undefined' && !window._floatingToolsResizeBound) {
    window._floatingToolsResizeBound = true;
    window.addEventListener('resize', () => {
        if (typeof FloatingTools !== 'undefined' && typeof FloatingTools.clampAllToViewport === 'function') {
            FloatingTools.clampAllToViewport();
        }
    });
}

// 7. Γέφυρα Αυτόματης Φόρτωσης (Ανοίγει τα attachments ενός τραγουδιού στη Σκηνή Desktop)
async function autoLoadAttachmentsForSong(song, opts) {
    if (typeof FloatingTools !== 'undefined') {
        FloatingTools.closeAll(); // Κλείνει τα προηγούμενα & ακυρώνει τυχόν εκκρεμή timers
    }

    if (!song) return;

    // --- ΑΥΤΟΜΑΤΗ ΕΝΕΡΓΟΠΟΙΗΣΗ ΡΥΘΜΟΥ ---
    if (song.rhythms && song.rhythms.length > 0) {
        const r = song.rhythms[0];
        if (typeof activateSongRhythm === 'function') {
            console.log(`[AutoLoad] Activating rhythm: ${r.name}`);
            activateSongRhythm(r.url, r.name, r.bpm || null);
        }
    } else {
        if (typeof resetRhythmToDefault === 'function') {
            resetRhythmToDefault();
        }
    }

    if (opts && opts.skipFloatingAutoLoad) return;
    if (!song.attachments || !song.attachments.length) return;
    if (typeof isMobileView === 'function' && isMobileView()) return;

    // Μην ανοίγεις ποτέ αιωρούμενα ένθετα αυτόματα μέσα στον Επεξεργαστή
    const editorView = document.getElementById('view-editor');
    if (editorView && editorView.classList.contains('active-view')) return;

    // Ανοίγει τα attachments του συγκεκριμένου τραγουδιού (με cascade offset)
    song.attachments.forEach((doc, idx) => {
        const timerId = setTimeout(() => {
            if (typeof FloatingTools === 'undefined' || FloatingTools._isEditorOpen() || window.isVisualLayerOpen) return;
            if (typeof currentSongId !== 'undefined' && currentSongId !== song.id) return;

            const k = (typeof window.getAttachmentKind === 'function')
                ? window.getAttachmentKind(doc)
                : ((doc.url && doc.url.toLowerCase().endsWith('.abc')) ? 'abc' : 'unknown');
            const docFileType = (k === 'abc') ? 'score' : k;

            FloatingTools.loadContent(doc.url, docFileType, doc.name, doc, { cascadeIndex: idx });
        }, idx * 80);
        if (typeof FloatingTools !== 'undefined') {
            FloatingTools._autoLoadTimers.push(timerId);
        }
    });
}
