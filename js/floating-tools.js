/* ===========================================================
   FLOATING TOOLS & ATTACHMENTS v2.1 (Multi-Window, ABC/PDF/IMG)
   =========================================================== */

const FloatingTools = {
    instances: {}, // map of id -> { el, isMinimized, url, title, kind, attObj, abcSource, pdfObj, pdfPage, pdfRendering, resizeObserver }
    _autoLoadTimers: [],
    VIEW_PREFS_KEY: 'mnotes_fw_view_prefs',
    FLOATING_VIDEO_ID: 'fw-floating-video',
    FLOATING_VIDEO_KEY: '__mnotes_floating_video__',

    _readLayoutStore: function() {
        try {
            const raw = localStorage.getItem('mnotes_viewer_layouts');
            const parsed = raw ? JSON.parse(raw) : {};
            return (parsed && typeof parsed === 'object') ? parsed : {};
        } catch (_) {
            return {};
        }
    },

    _writeLayoutStore: function(store) {
        try {
            const s = JSON.stringify(store || {});
            if (typeof safeSetLocal === 'function') safeSetLocal('mnotes_viewer_layouts', s);
            else localStorage.setItem('mnotes_viewer_layouts', s);
        } catch (_) {}
    },

    _isDarkTheme: function() {
        return (typeof document !== 'undefined' && document.body)
            ? !document.body.classList.contains('theme-light')
            : true;
    },

    _getInvertForFile: function(url, kind, isTranslucent) {
        const isDark = this._isDarkTheme();
        const themeKey = isDark ? 'invertDark' : 'invertLight';
        if (url) {
            const store = this._readLayoutStore();
            const entry = store[url];
            if (entry && typeof entry[themeKey] === 'boolean') {
                return entry[themeKey];
            }
        }
        // 100% = κανονικό χαρτί. Όταν < 100% στο σκούρο θέμα: αυτόματα αντιστροφή μόνο για PDF και ABC, ΠΟΤΕ για εικόνες (449)
        return (isDark && isTranslucent) ? (kind === 'pdf' || kind === 'abc') : false;
    },

    getViewPrefs: function() {
        let parsed = null;
        try {
            const raw = localStorage.getItem(this.VIEW_PREFS_KEY);
            if (raw) parsed = JSON.parse(raw);
        } catch (_) {}
        let opacity = 1;
        const rawOp = parsed && Number(parsed.opacity);
        if (Number.isFinite(rawOp)) {
            if (parsed.v === 2) {
                opacity = Math.min(1, Math.max(0, Math.round(rawOp * 100) / 100));
            } else {
                // Μετατροπή παλιάς κλίμακας [0.30..1.00] -> νέα κλίμακα χαρτιού [0.00..1.00]
                opacity = Math.min(1, Math.max(0, Math.round(((rawOp - 0.3) / 0.7) * 100) / 100));
            }
        }
        const passThrough = !!(parsed && parsed.passThrough);
        return { v: 2, opacity, passThrough };
    },

    setViewPrefs: function(patch, opts) {
        const cur = this.getViewPrefs();
        const nextRawOp = (patch && patch.opacity !== undefined) ? Number(patch.opacity) : cur.opacity;
        const opacity = Number.isFinite(nextRawOp) ? Math.min(1, Math.max(0, Math.round(nextRawOp * 100) / 100)) : cur.opacity;
        const passThrough = (patch && patch.passThrough !== undefined) ? !!patch.passThrough : cur.passThrough;
        const next = { v: 2, opacity, passThrough };
        try {
            if (typeof safeSetLocal === 'function') safeSetLocal(this.VIEW_PREFS_KEY, JSON.stringify(next));
            else localStorage.setItem(this.VIEW_PREFS_KEY, JSON.stringify(next));
        } catch (_) {}
        Object.keys(this.instances || {}).forEach(id => this.applyViewPrefs(id, next));
        if (typeof window !== 'undefined' && typeof window.syncAttachmentOpacityUI === 'function') {
            window.syncAttachmentOpacityUI();
        }
        this.syncVisualLayerInvert();
        if (!(opts && (opts.fromSync || opts.deferCloudSync))
            && patch && patch.opacity !== undefined
            && Math.round(cur.opacity * 100) !== Math.round(next.opacity * 100)
            && typeof window.recordAndSyncAccountPrefs === 'function') {
            window.recordAndSyncAccountPrefs({ attachmentOpacity: Math.round(next.opacity * 100) }, { debounceMs: 500 });
        }
        return next;
    },

    syncVisualLayerInvert: function() {
        const layer = document.getElementById('stageVisualLayer');
        if (!layer || !window.isVisualLayerOpen) return;
        const activeMeta = (window.mNotes && window.mNotes.ui && window.mNotes.ui.visuals)
            ? window.mNotes.ui.visuals._activeDocMeta
            : null;
        const prefs = this.getViewPrefs();
        const isTranslucent = Math.round((prefs.opacity !== undefined ? prefs.opacity : 1) * 100) < 100;
        const stableUrl = (activeMeta && activeMeta.attObj && activeMeta.attObj.originalUrl)
            || (activeMeta && activeMeta.url)
            || window.activeVisualDocUrl
            || '';
        const kind = (activeMeta && activeMeta.kind) || 'abc';
        layer.classList.toggle('is-inverted', !!this._getInvertForFile(stableUrl, kind, isTranslucent));
    },

    applyViewPrefs: function(viewerId, prefsObj) {
        const inst = this.instances[viewerId];
        if (!inst || !inst.el) return;
        const el = inst.el;
        // 483: Floating YouTube video needs its native buttons clickable — never pass-through, never inverted, always opaque.
        if (inst.kind === 'video') {
            el.classList.remove('is-translucent', 'is-inverted', 'is-pass-through');
            el.style.removeProperty('--fw-paper-alpha');
            return;
        }
        const prefs = prefsObj || this.getViewPrefs();
        const paperAlpha = Number.isFinite(Number(prefs.opacity)) ? Math.min(1, Math.max(0, Number(prefs.opacity))) : 1;
        const pct = Math.round(paperAlpha * 100);
        const isTranslucent = !inst.isMinimized && pct < 100;
        const stableUrl = (inst.attObj && inst.attObj.originalUrl) || el.dataset.url || inst.url || '';
        const shouldInvert = this._getInvertForFile(stableUrl, inst.kind, isTranslucent);

        el.classList.toggle('is-translucent', isTranslucent);
        el.classList.toggle('is-inverted', !inst.isMinimized && shouldInvert);
        el.classList.toggle('is-pass-through', !inst.isMinimized && !!prefs.passThrough);
        if (!inst.isMinimized) {
            el.style.setProperty('--fw-paper-alpha', String(paperAlpha));
        } else {
            el.style.removeProperty('--fw-paper-alpha');
            this.closeMoreMenus();
        }
        const lockBtn = el.querySelector('.fw-btn-lock');
        if (lockBtn) {
            lockBtn.classList.toggle('is-active', !!prefs.passThrough);
            lockBtn.setAttribute('aria-checked', prefs.passThrough ? 'true' : 'false');
            const ico = lockBtn.querySelector('i');
            if (ico) ico.className = prefs.passThrough ? 'fas fa-lock' : 'fas fa-unlock';
            const st = lockBtn.querySelector('.fw-menu-state');
            if (st) st.textContent = prefs.passThrough ? 'ON' : '';
        }
        const invBtn = el.querySelector('.fw-btn-invert');
        if (invBtn) {
            invBtn.classList.toggle('is-active', !!shouldInvert);
            invBtn.setAttribute('aria-checked', shouldInvert ? 'true' : 'false');
            const st = invBtn.querySelector('.fw-menu-state');
            if (st) st.textContent = shouldInvert ? 'ON' : '';
        }
        const moreBtn = el.querySelector('.fw-btn-more');
        if (moreBtn) {
            moreBtn.classList.toggle('has-active', !!(prefs.passThrough || shouldInvert));
        }
    },

    closeMoreMenus: function(exceptViewerId) {
        document.querySelectorAll('.fw-more-menu:not([hidden])').forEach(menu => {
            const fw = menu.closest('.floating-window');
            if (exceptViewerId && fw && fw.id === exceptViewerId) return;
            menu.hidden = true;
            const btn = fw ? fw.querySelector('.fw-btn-more') : null;
            if (btn) btn.setAttribute('aria-expanded', 'false');
        });
    },

    toggleMoreMenu: function(viewerId, ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        const menu = document.getElementById(`${viewerId}-more-menu`);
        if (!menu) return;
        const willOpen = !!menu.hidden;
        this.closeMoreMenus(willOpen ? viewerId : null);
        menu.hidden = !willOpen;
        const fw = document.getElementById(viewerId);
        const btn = fw ? fw.querySelector('.fw-btn-more') : null;
        if (btn) btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
        this.bringToFront(viewerId);
    },

    togglePassThrough: function(viewerId) {
        const cur = this.getViewPrefs();
        return this.setViewPrefs({ passThrough: !cur.passThrough });
    },

    toggleInvert: function(viewerId) {
        const inst = this.instances[viewerId];
        if (!inst || !inst.el) return false;
        const prefs = this.getViewPrefs();
        const isTranslucent = !inst.isMinimized && Math.round((prefs.opacity !== undefined ? prefs.opacity : 1) * 100) < 100;
        const stableUrl = (inst.attObj && inst.attObj.originalUrl) || inst.el.dataset.url || inst.url || '';
        const cur = this._getInvertForFile(stableUrl, inst.kind, isTranslucent);
        const next = !cur;
        if (stableUrl) {
            const store = this._readLayoutStore();
            const entry = store[stableUrl] || {};
            const themeKey = this._isDarkTheme() ? 'invertDark' : 'invertLight';
            entry[themeKey] = next;
            store[stableUrl] = entry;
            this._writeLayoutStore(store);
        }
        this.applyViewPrefs(viewerId);
        this.syncVisualLayerInvert();
        return next;
    },

    setOpacityPercent: function(pct, opts) {
        const n = Number(pct);
        const val = Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : 100;
        return this.setViewPrefs({ opacity: val / 100 }, opts);
    },

    _isElVisible: function(el) {
        if (!el || !el.isConnected) return null;
        const st = window.getComputedStyle(el);
        if (!st || st.display === 'none' || st.visibility === 'hidden') return null;
        const r = el.getBoundingClientRect();
        return (r && r.width > 1 && r.height > 1) ? r : null;
    },

    _getStageContainerRect: function() {
        const winW = Math.max(240, window.innerWidth || document.documentElement?.clientWidth || 1024);
        const winH = Math.max(240, window.innerHeight || document.documentElement?.clientHeight || 720);
        const viewPlayer = document.getElementById('view-player');
        const mainZone = document.getElementById('mainZone');
        const vpRect = this._isElVisible(viewPlayer);
        if (vpRect && vpRect.width >= 120 && vpRect.height >= 120) return vpRect;
        const mzRect = this._isElVisible(mainZone);
        if (mzRect && mzRect.width >= 120 && mzRect.height >= 120) return mzRect;
        return { left: 0, top: 0, right: winW, bottom: winH, width: winW, height: winH };
    },

    getStageBounds: function() {
        const sRect = this._getStageContainerRect();
        const margin = 8;
        const left = Math.round(sRect.left + margin);
        const right = Math.round(Math.max(left + 180, sRect.right - margin));

        let bottom = Math.round(sRect.bottom - margin);
        const viewPlayer = document.getElementById('view-player');
        const ctrlBar = viewPlayer ? viewPlayer.querySelector('.desktop-controls-area') : document.querySelector('.desktop-controls-area');
        const ctrlRect = this._isElVisible(ctrlBar);
        if (ctrlRect) {
            bottom = Math.min(bottom, Math.round(ctrlRect.top - margin));
        }
        const mobNav = document.querySelector('.mobile-nav');
        const mobNavRect = this._isElVisible(mobNav);
        if (mobNavRect) {
            bottom = Math.min(bottom, Math.round(mobNavRect.top - margin));
        }

        let top = Math.round(sRect.top + margin);
        const compactBar = document.getElementById('compactStageBar');
        const compactRect = this._isElVisible(compactBar);
        if (compactRect) {
            top = Math.max(top, Math.round(compactRect.bottom + margin));
        }
        const dockSlot = document.getElementById('fwMinDockSlot');
        const dockRect = this._isElVisible(dockSlot);
        if (dockRect) {
            top = Math.max(top, Math.round(dockRect.bottom + 4));
        }
        const hdrContainer = viewPlayer ? viewPlayer.querySelector('.player-header-container') : document.querySelector('.player-header-container');
        const hdrRect = this._isElVisible(hdrContainer);
        if (hdrRect) {
            const belowHeader = Math.max(top, Math.round(hdrRect.bottom + 4));
            if (bottom - belowHeader >= 176) {
                top = belowHeader;
            }
        }
        bottom = Math.max(top + 140, bottom);
        return {
            left,
            top,
            right,
            bottom,
            width: Math.max(180, right - left),
            height: Math.max(140, bottom - top)
        };
    },

    _clearMinFadeTimer: function(inst) {
        if (inst && inst._minFadeTimer) {
            clearTimeout(inst._minFadeTimer);
            inst._minFadeTimer = null;
        }
    },

    _wakeMinimizedTab: function(viewerId) {
        const inst = this.instances[viewerId];
        if (!inst || !inst.el) return;
        this._clearMinFadeTimer(inst);
        if (!inst.isMinimized) {
            inst.el.classList.remove('is-min-dimmed');
            return;
        }
        const isPlay = !!(typeof document !== 'undefined' && document.body && document.body.classList.contains('play-mode'));
        if (isPlay) {
            inst.el.classList.add('is-min-dimmed');
            return;
        }
        inst.el.classList.remove('is-min-dimmed');
        const fadeMs = (typeof window !== 'undefined' && typeof window.__FW_MIN_FADE_MS === 'number')
            ? window.__FW_MIN_FADE_MS
            : 3000;
        inst._minFadeTimer = setTimeout(() => {
            inst._minFadeTimer = null;
            const cur = this.instances[viewerId];
            if (!cur || !cur.el || !cur.isMinimized) return;
            const canHover = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
                && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
            const hovered = canHover && typeof cur.el.matches === 'function' && cur.el.matches(':hover');
            if (!hovered) {
                cur.el.classList.add('is-min-dimmed');
            }
        }, Math.max(50, fadeMs));
    },

    _repositionMinimizedTabs: function() {
        if (this._updatingMinDock) return;
        this._updatingMinDock = true;
        try {
            const minIds = Object.keys(this.instances || {}).filter(id => {
                const inst = this.instances[id];
                return inst && inst.el && document.body.contains(inst.el) && inst.isMinimized && inst.el.style.display !== 'none';
            });
            const dockSlot = document.getElementById('fwMinDockSlot');
            const viewPlayer = document.getElementById('view-player');
            const vpVisible = !!this._isElVisible(viewPlayer);
            const isPlay = !!(document.body && document.body.classList.contains('play-mode'));

            if (!minIds.length || !vpVisible) {
                if (dockSlot && dockSlot.style.display !== 'none') {
                    dockSlot.style.display = 'none';
                }
                return;
            }

            const sRect = this._getStageContainerRect();
            const stageW = Math.max(200, Math.round(sRect.width));
            const tabW = Math.min(184, Math.max(120, Math.floor((stageW - 20) * 0.46)));
            const tabH = 44;

            const hdrContainer = viewPlayer.querySelector('.player-header-container');
            const hdrRect = this._isElVisible(hdrContainer);
            const metaRow = viewPlayer.querySelector('.stage-header-meta-row');
            const metaRect = this._isElVisible(metaRow);
            const keyCluster = viewPlayer.querySelector('.stage-key-cluster');
            const clusterRect = this._isElVisible(keyCluster);
            const stickyBtn = document.getElementById('btnStageStickyNote');
            const stickyRect = this._isElVisible(stickyBtn);

            const headerRightLimit = stickyRect ? Math.round(stickyRect.left - 8) : Math.round(sRect.right - 10);
            const headerLeftLimit = clusterRect ? Math.round(clusterRect.right + 8) : Math.round(sRect.left + 120);
            const fitsInHeader = !!(hdrRect && metaRect && !isPlay && (headerRightLimit - headerLeftLimit) >= tabW);

            const wantDockSlot = !isPlay && !fitsInHeader;
            if (dockSlot) {
                const curShown = dockSlot.style.display === 'block';
                if (wantDockSlot !== curShown) {
                    dockSlot.style.display = wantDockSlot ? 'block' : 'none';
                }
            }

            let targetTop = Math.round(sRect.top + 8);
            let rightEdge = Math.round(sRect.right - 8);
            if (fitsInHeader) {
                targetTop = Math.max(
                    Math.round(sRect.top + 4),
                    Math.min(Math.round(hdrRect.bottom - tabH), Math.round(metaRect.top + (metaRect.height - tabH) / 2))
                );
                rightEdge = headerRightLimit;
            } else if (wantDockSlot && dockSlot) {
                const dRect = dockSlot.getBoundingClientRect();
                if (dRect && dRect.height > 0) {
                    targetTop = Math.round(dRect.top + 2);
                }
            }

            let cursorRight = rightEdge;
            minIds.forEach(id => {
                const inst = this.instances[id];
                const el = inst.el;
                const w = Math.min(tabW, Math.max(108, stageW - 16));
                let left = cursorRight - w;
                if (left < sRect.left + 8) {
                    cursorRight = rightEdge;
                    targetTop += (tabH + 4);
                    left = Math.max(sRect.left + 8, cursorRight - w);
                }
                el.style.width = w + 'px';
                el.style.height = tabH + 'px';
                el.style.left = Math.round(left) + 'px';
                el.style.top = Math.round(targetTop) + 'px';
                cursorRight = left - 6;
            });
        } finally {
            this._updatingMinDock = false;
        }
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

    _getInstanceScrollTop: function(viewerId) {
        const body = document.getElementById(`${viewerId}-body`);
        if (!body) return 0;
        const scroller = body.querySelector('.fw-abc-paper, .fw-pdf-stage, .fw-img-wrap');
        return scroller ? Math.round(scroller.scrollTop || 0) : 0;
    },

    _persistAttachmentState: function(viewerId, patchOverride) {
        const inst = this.instances[viewerId];
        if (!inst || !window.mNotes?.ui?.visuals?.upsertAttachmentState) return;
        const songId = inst._targetSongId || (typeof currentSongId !== 'undefined' ? currentSongId : null);
        if (!songId) return;
        const stableUrl = (inst.attObj && (inst.attObj.originalUrl || inst.attObj.url)) || (inst.el && inst.el.dataset.url) || inst.url || '';
        const attProbe = inst.attObj
            ? Object.assign({}, inst.attObj, { url: stableUrl || inst.attObj.url })
            : { url: stableUrl, name: inst.title || '' };
        const bounds = this.getStageBounds();
        const page = inst.kind === 'pdf'
            ? (inst.pdfPage || 1)
            : (inst.kind === 'abc' ? (inst.abcPage || 1) : 1);
        const relW = Number.isFinite(inst.relW) ? Math.round(inst.relW * 10000) / 10000 : ((bounds.width > 0 && inst.desiredWidth) ? Math.round(Math.min(1, Math.max(0.05, inst.desiredWidth / bounds.width)) * 10000) / 10000 : undefined);
        const relH = Number.isFinite(inst.relH) ? Math.round(inst.relH * 10000) / 10000 : ((bounds.height > 0 && inst.desiredHeight) ? Math.round(Math.min(1, Math.max(0.05, inst.desiredHeight / bounds.height)) * 10000) / 10000 : undefined);
        const patch = Object.assign({
            kind: inst.kind && inst.kind !== 'unknown' ? inst.kind : undefined,
            state: inst.isMinimized ? 'minimized' : 'floating',
            relX: Number.isFinite(inst.relX) ? Math.round(inst.relX * 10000) / 10000 : undefined,
            relY: Number.isFinite(inst.relY) ? Math.round(inst.relY * 10000) / 10000 : undefined,
            relW,
            relH,
            page,
            scrollTop: this._getInstanceScrollTop(viewerId),
            zIndex: (inst.el && parseInt(inst.el.style.zIndex, 10)) || 500,
            wasHiddenByVisualLayer: !!(inst.el && inst.el.dataset.hiddenByVisualLayer === '1')
        }, patchOverride || {});
        window.mNotes.ui.visuals.upsertAttachmentState(songId, attProbe, patch);
    },

    _schedulePersistAttachmentState: function(viewerId, delayMs) {
        const inst = this.instances[viewerId];
        if (!inst) return;
        if (inst._statePersistTimer) clearTimeout(inst._statePersistTimer);
        inst._statePersistTimer = setTimeout(() => {
            const cur = this.instances[viewerId];
            if (!cur) return;
            cur._statePersistTimer = null;
            if (cur._applyingLayout) return;
            this._persistAttachmentState(viewerId);
        }, Number.isFinite(delayMs) ? delayMs : 250);
    },

    _bindScrollPersist: function(viewerId, scrollerEl) {
        if (!scrollerEl || scrollerEl._fwScrollPersistBound) return;
        scrollerEl._fwScrollPersistBound = true;
        scrollerEl.addEventListener('scroll', () => {
            const inst = this.instances[viewerId];
            if (!inst || inst.isMinimized || inst._applyingLayout || inst.el.style.display === 'none') return;
            this._schedulePersistAttachmentState(viewerId, 250);
        }, { passive: true });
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
            const bounds = this.getStageBounds();
            let width = null;
            let height = null;
            if (!inst.isMinimized) {
                const styleW = parseInt(el.style.width, 10);
                const styleH = parseInt(el.style.height, 10);
                width = inst.desiredWidth || ((rect && rect.width > 0) ? Math.round(rect.width) : (Number.isFinite(styleW) ? styleW : (parseInt(saved?.width, 10) || null)));
                height = inst.desiredHeight || ((rect && rect.height > 0) ? Math.round(rect.height) : (Number.isFinite(styleH) ? styleH : (parseInt(saved?.height, 10) || null)));
            } else if (saved) {
                width = parseInt(saved.width, 10) || null;
                height = parseInt(saved.height, 10) || null;
            }

            let left = Number.isFinite(inst._expandedLeft) ? inst._expandedLeft : (Number.isFinite(styleL) ? styleL : (rect && rect.width > 0 ? Math.round(rect.left) : parseInt(saved?.left, 10) || bounds.left));
            let top = Number.isFinite(inst._expandedTop) ? inst._expandedTop : (Number.isFinite(styleT) ? styleT : (rect && rect.height > 0 ? Math.round(rect.top) : parseInt(saved?.top, 10) || bounds.top));
            const relX = Number.isFinite(inst.relX) ? inst.relX : (Number.isFinite(saved?.relX) ? saved.relX : 0);
            const relY = Number.isFinite(inst.relY) ? inst.relY : (Number.isFinite(saved?.relY) ? saved.relY : 0);
            const relW = Number.isFinite(inst.relW) ? inst.relW : (Number.isFinite(saved?.relW) ? saved.relW : (bounds.width > 0 && width ? width / bounds.width : undefined));
            const relH = Number.isFinite(inst.relH) ? inst.relH : (Number.isFinite(saved?.relH) ? saved.relH : (bounds.height > 0 && height ? height / bounds.height : undefined));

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
                relX,
                relY,
                relW,
                relH,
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

    // Κλείνει ΟΛΑ τα παράθυρα (προεπιλογή: κλείνει ΚΑΙ το αιωρούμενο βίντεο).
    // Μόνο η αλλαγή τραγουδιού (autoLoadAttachmentsForSong) περνά { keepVideo: true }.
    closeAll: function(opts) {
        const keepVideo = !!(opts && opts.keepVideo);
        this._clearAutoLoadTimers();
        Object.keys(this.instances).forEach(id => {
            if (keepVideo && id === this.FLOATING_VIDEO_ID) return;
            this.close(id);
        });
        document.querySelectorAll('.floating-window').forEach(el => {
            if (keepVideo && el.id === this.FLOATING_VIDEO_ID) return;
            el.remove();
        });
    },

    close: function(viewerId, opts) {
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
        if (instance && instance._statePersistTimer) {
            clearTimeout(instance._statePersistTimer);
            instance._statePersistTimer = null;
        }
        this._clearMinFadeTimer(instance);

        const viewer = document.getElementById(viewerId);
        const closedUrl = (instance && ((instance.attObj && instance.attObj.originalUrl) || instance.url)) || (viewer && viewer.dataset.url) || '';
        const isVideoClose = !!(instance && instance.kind === 'video');
        if (isVideoClose && opts && opts.userClosed && !opts.skipDockCallback && window.mNotes?.ui?.player?.dockVideo) {
            if (viewer) viewer.remove();
            delete this.instances[viewerId];
            this._repositionMinimizedTabs();
            window.mNotes.ui.player.dockVideo({ autoplay: false, skipCountdown: true, fromWindowClose: true });
            return;
        }
        if (opts && opts.userClosed && !isVideoClose && window.mNotes?.ui?.visuals?.upsertAttachmentState) {
            const songId = (instance && instance._targetSongId) || (typeof currentSongId !== 'undefined' ? currentSongId : null);
            if (songId) {
                const attProbe = (instance && instance.attObj)
                    ? Object.assign({}, instance.attObj, { url: closedUrl || instance.attObj.url })
                    : { url: closedUrl, name: (instance && instance.title) || '' };
                window.mNotes.ui.visuals.upsertAttachmentState(songId, attProbe, {
                    kind: (instance && instance.kind) || 'unknown',
                    state: 'closed',
                    wasHiddenByVisualLayer: false
                });
            }
        }
        if (closedUrl && !isVideoClose) {
            try {
                const allLayouts = this._readLayoutStore();
                if (allLayouts && allLayouts[closedUrl]) {
                    allLayouts[closedUrl].isMinimized = false;
                    this._writeLayoutStore(allLayouts);
                }
            } catch (_) {}
        }
        if (viewer) {
            viewer.remove();
        }
        delete this.instances[viewerId];
        this._repositionMinimizedTabs();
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

    /**
     * 483: Floating YouTube video window reusing the existing FloatingTools system
     * (drag, resize, bringToFront, stage bounds, minimize without pausing iframe, layout memory).
     */
    openVideoWindow: function(titleText, opts) {
        const viewerId = this.FLOATING_VIDEO_ID;
        const layoutKey = this.FLOATING_VIDEO_KEY;
        const existing = this.instances[viewerId];
        if (existing && existing.el && document.body.contains(existing.el)) {
            const titleSpan = existing.el.querySelector('.fw-title-text');
            if (titleSpan && titleText) titleSpan.textContent = String(titleText);
            if (existing.isMinimized && !(opts && opts.keepMinimized)) {
                this.setMinimized(viewerId, false);
            }
            this.bringToFront(viewerId);
            return document.getElementById('fw-video-embed-box');
        }

        const viewer = document.createElement('div');
        viewer.id = viewerId;
        viewer.className = 'floating-window is-video';
        viewer.dataset.kind = 'video';
        viewer.dataset.url = layoutKey;

        const bounds = this.getStageBounds();
        const isMob = typeof window.isMobileView === 'function' && window.isMobileView();
        const minW = 280;
        const minH = 195;
        const defW = isMob
            ? Math.max(minW, Math.min(340, bounds.width))
            : Math.max(minW, Math.min(440, Math.floor(bounds.width * 0.56)));
        const defH = Math.max(minH, Math.min(bounds.height, Math.round((defW - 4) * 9 / 16) + 32));
        const baseLeft = Math.max(bounds.left, Math.min(bounds.right - defW, bounds.right - defW - 10));
        const baseTop = Math.max(bounds.top, Math.min(bounds.bottom - defH, bounds.top + 8));

        viewer.style.cssText = `position:fixed; top:${baseTop}px; left:${baseLeft}px; width:${defW}px; height:${defH}px; min-width:${minW}px; min-height:${minH}px; max-width:calc(100vw - 16px); max-height:calc(100dvh - 16px); z-index:501; display:flex; flex-direction:column; overflow:hidden; resize:none; box-sizing:border-box;`;

        const esc = (v) => this._esc(v);
        const safeTitle = esc(String(titleText || 'YouTube'));
        const dockLbl = esc(typeof t === 'function' ? t('btn_video_dock', 'Επιστροφή στα Βοηθήματα') : 'Επιστροφή στα Βοηθήματα');
        const minLbl = esc(typeof t === 'function' ? t('ttl_minimize', 'Ελαχιστοποίηση') : 'Ελαχιστοποίηση');
        const delayLbl = esc(typeof t === 'function' ? t('lbl_play_delay', 'Play delay') : 'Play delay');
        const closeLbl = esc(typeof t === 'function' ? t('btn_close', 'Κλείσιμο') : 'Κλείσιμο');

        viewer.innerHTML = `
            <div class="fw-header" id="${viewerId}-header">
                <span class="fw-title" title="${safeTitle}"><i class="fab fa-youtube" style="color:#ff0000;" aria-hidden="true"></i> <span class="fw-title-text">${safeTitle}</span></span>
                <div class="fw-controls">
                    <button type="button" class="btn-video-header-action fw-btn-play-delay btn-play-delay-toggle" onclick="if (typeof window.togglePlayDelayQuick === 'function') window.togglePlayDelayQuick();" title="${delayLbl}" aria-label="${delayLbl}" aria-pressed="false">⏱ 3"</button>
                    <button type="button" class="fw-btn-dock" onclick="if(window.mNotes?.ui?.player?.dockVideo) window.mNotes.ui.player.dockVideo();" title="${dockLbl}" aria-label="${dockLbl}"><i class="fas fa-arrow-down-left-and-arrow-up-right-to-center" aria-hidden="true"></i></button>
                    <button type="button" class="fw-btn-min" onclick="FloatingTools.toggleMinimize('${viewerId}')" title="${minLbl}" aria-label="${minLbl}"><i class="fas fa-minus" aria-hidden="true"></i></button>
                    <button type="button" class="fw-btn-close" onclick="FloatingTools.close('${viewerId}', { userClosed: true })" title="${closeLbl}" aria-label="${closeLbl}"><i class="fas fa-times" aria-hidden="true"></i></button>
                </div>
            </div>
            <div class="fw-body" id="${viewerId}-body">
                <div id="fw-video-embed-box" style="position:relative; width:100%; height:100%; background:#000;"></div>
            </div>
            <div class="fw-resizer" id="${viewerId}-resizer"></div>
        `;

        document.body.appendChild(viewer);
        const initTravelX = Math.max(0, bounds.width - defW);
        const initTravelY = Math.max(0, bounds.height - defH);
        this.instances[viewerId] = {
            el: viewer,
            isMinimized: false,
            url: layoutKey,
            title: String(titleText || 'YouTube'),
            kind: 'video',
            attObj: { url: layoutKey, originalUrl: layoutKey, name: String(titleText || 'YouTube') },
            abcSource: null,
            pdfObj: null,
            pdfPage: 1,
            pdfRendering: false,
            desiredWidth: defW,
            desiredHeight: defH,
            relX: initTravelX > 0 ? Math.min(1, Math.max(0, (baseLeft - bounds.left) / initTravelX)) : 1,
            relY: initTravelY > 0 ? Math.min(1, Math.max(0, (baseTop - bounds.top) / initTravelY)) : 0,
            relW: bounds.width > 0 ? Math.round((defW / bounds.width) * 10000) / 10000 : 0.45,
            relH: bounds.height > 0 ? Math.round((defH / bounds.height) * 10000) / 10000 : 0.35,
            _applyingLayout: true,
            lastWidth: defW
        };
        this.bringToFront(viewerId);
        this._ensureStageObservers();

        viewer.addEventListener('mousedown', () => this.bringToFront(viewerId));
        viewer.addEventListener('touchstart', () => {
            this.bringToFront(viewerId);
            const cur = this.instances[viewerId];
            if (cur && cur.isMinimized) this._wakeMinimizedTab(viewerId);
        }, { passive: true });

        this.makeDraggable(viewer, viewerId);
        this.makeResizable(viewer, viewerId);
        this.applySavedLayout(viewerId, layoutKey, { forceExpanded: true });
        this.clampToViewport(viewerId);
        this.applyViewPrefs(viewerId);
        this.instances[viewerId]._applyingLayout = false;
        if (typeof window.syncPlayDelayButtons === 'function') window.syncPlayDelayButtons();

        return document.getElementById('fw-video-embed-box');
    },

    closeVideoWindow: function(opts) {
        const viewerId = this.FLOATING_VIDEO_ID;
        if (!this.instances[viewerId] && !document.getElementById(viewerId)) return;
        this.close(viewerId, Object.assign({ userClosed: false, skipDockCallback: true }, opts || {}));
    },

    isVideoWindowOpen: function() {
        const viewerId = this.FLOATING_VIDEO_ID;
        return !!(this.instances[viewerId] && this.instances[viewerId].el && document.body.contains(this.instances[viewerId].el));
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
            body.innerHTML = `<div class="fw-img-wrap"><div class="fw-img-stage"><img alt="${safeTitleHtml}" class="fw-img-paper"><img alt="" aria-hidden="true" class="fw-img-ink"></div></div>`;
            const wrap = body.querySelector('.fw-img-wrap');
            const imgEl = body.querySelector('img.fw-img-paper');
            const imgInkEl = body.querySelector('img.fw-img-ink');
            if (wrap) this._bindScrollPersist(viewerId, wrap);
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
                        if (imgInkEl) imgInkEl.src = resolved.url;
                        bindImgScroll();
                    }
                });
            } else {
                if (imgEl) {
                    imgEl.src = inst.url;
                    if (imgInkEl) imgInkEl.src = inst.url;
                    bindImgScroll();
                }
            }
        } else {
            this._renderUnsupportedBody(viewerId);
        }
        this.applyViewPrefs(viewerId);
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
            if (!(opts && opts.silentRestore) && !hiddenByVisualLayer) {
                this._persistAttachmentState(viewerId);
            }
            return;
        }

        const viewer = document.createElement('div');
        viewer.id = viewerId;
        viewer.className = 'floating-window';
        viewer.dataset.url = String(url || '');

        const bounds = this.getStageBounds();
        const isMob = typeof window.isMobileView === 'function' && window.isMobileView();
        const cascade = Math.max(0, Number(opts && opts.cascadeIndex) || 0);
        const defW = isMob
            ? Math.min(340, bounds.width)
            : Math.min(460, Math.min(bounds.width, Math.floor(bounds.width * 0.62)));
        const defH = isMob
            ? Math.min(420, Math.min(bounds.height, Math.floor(bounds.height * 0.68)))
            : Math.min(540, Math.min(bounds.height, Math.floor(bounds.height * 0.72)));
        const baseLeft = Math.max(bounds.left, Math.min(bounds.right - defW, bounds.left + (isMob ? Math.floor((bounds.width - defW) / 2) : (12 + cascade * 24))));
        const baseTop = Math.max(bounds.top, Math.min(bounds.bottom - defH, bounds.top + 8 + cascade * 24));

        viewer.style.cssText = `position:fixed; top:${baseTop}px; left:${baseLeft}px; width:${defW}px; height:${defH}px; max-width:calc(100vw - 16px); max-height:calc(100dvh - 16px); z-index:501; display:flex; flex-direction:column; overflow:hidden; resize:none; box-sizing:border-box;`;

        // Έλεγχος Stage Visibility για κινητά (όχι αν άνοιξε ρητά ο χρήστης από Tools -> Stage/Tools)
        if (isMob && !(opts && opts.userInitiated)) {
            const mainZone = document.getElementById('mainZone');
            const isStageActive = mainZone ? mainZone.classList.contains('mobile-view-active') : true;
            if (!isStageActive) viewer.style.display = 'none';
        }

        const esc = (v) => this._esc(v);
        const titleText = String(customTitle || probe.name || type || 'Attachment');
        const cleanTitleText = titleText.replace(/\.abc$/i, '');
        const safeTitleHtml = esc(cleanTitleText);
        const safeFullTitleAttr = esc(titleText);
        const iconClass = kind === 'abc' ? 'fas fa-music' : (kind === 'image' ? 'fas fa-image' : 'fas fa-file-pdf');

        const expandBtnHtml = `<button type="button" class="fw-btn-expand" onclick="FloatingTools.expandToStage('${viewerId}')" title="${esc(typeof t === 'function' ? t('ttl_maximize_score', 'Μεγιστοποίηση στη Σκηνή') : 'Μεγιστοποίηση στη Σκηνή')}" aria-label="${esc(typeof t === 'function' ? t('ttl_maximize_score', 'Μεγιστοποίηση στη Σκηνή') : 'Μεγιστοποίηση στη Σκηνή')}"><i class="fas fa-expand" aria-hidden="true"></i></button>`;
        const moreTitle = esc(typeof t === 'function' ? t('ttl_fw_more', 'Περισσότερες επιλογές') : 'Περισσότερες επιλογές');
        const invertShort = esc(typeof t === 'function' ? t('ttl_fw_invert', 'Αντιστροφή χρωμάτων') : 'Αντιστροφή χρωμάτων');
        const lockShort = esc(typeof t === 'function' ? t('lbl_fw_passthrough_short', 'Διαπερατό') : 'Διαπερατό');
        const lockTitle = esc(typeof t === 'function' ? t('ttl_fw_passthrough', 'Διαπερατό (κλικ & κύλιση περνούν στους στίχους)') : 'Διαπερατό (κλικ & κύλιση περνούν στους στίχους)');
        const viewPrefs = this.getViewPrefs();
        const curPct = Math.round((viewPrefs.opacity !== undefined ? viewPrefs.opacity : 1) * 100);
        const stableUrlForInvert = (probe && probe.originalUrl) || String(url || '');
        const shouldInvert = this._getInvertForFile(stableUrlForInvert, kind, curPct < 100);

        viewer.innerHTML = `
            <div class="fw-header" id="${viewerId}-header">
                <span class="fw-title" title="${safeFullTitleAttr}"><i class="${iconClass}" aria-hidden="true"></i> ${safeTitleHtml}</span>
                <div class="fw-controls">
                    <button type="button" class="fw-btn-more${(viewPrefs.passThrough || shouldInvert) ? ' has-active' : ''}" onclick="FloatingTools.toggleMoreMenu('${viewerId}', event)" title="${moreTitle}" aria-label="${moreTitle}" aria-expanded="false" aria-haspopup="true"><i class="fas fa-ellipsis-h" aria-hidden="true"></i></button>
                    <button type="button" class="fw-btn-min" onclick="FloatingTools.toggleMinimize('${viewerId}')" title="${esc(typeof t === 'function' ? t('ttl_minimize', 'Ελαχιστοποίηση') : 'Ελαχιστοποίηση')}" aria-label="${esc(typeof t === 'function' ? t('ttl_minimize', 'Ελαχιστοποίηση') : 'Ελαχιστοποίηση')}"><i class="fas fa-minus" aria-hidden="true"></i></button>
                    ${expandBtnHtml}
                    <button type="button" class="fw-btn-close" onclick="FloatingTools.close('${viewerId}', { userClosed: true })" title="${esc(typeof t === 'function' ? t('btn_close', 'Κλείσιμο') : 'Κλείσιμο')}" aria-label="${esc(typeof t === 'function' ? t('btn_close', 'Κλείσιμο') : 'Κλείσιμο')}"><i class="fas fa-times" aria-hidden="true"></i></button>
                </div>
            </div>
            <div class="fw-more-menu" id="${viewerId}-more-menu" hidden role="menu">
                <button type="button" role="menuitemcheckbox" class="fw-menu-item fw-btn-lock${viewPrefs.passThrough ? ' is-active' : ''}" onclick="FloatingTools.togglePassThrough('${viewerId}'); FloatingTools.closeMoreMenus();" title="${lockTitle}" aria-checked="${viewPrefs.passThrough ? 'true' : 'false'}">
                    <i class="fas ${viewPrefs.passThrough ? 'fa-lock' : 'fa-unlock'}" aria-hidden="true"></i>
                    <span class="fw-menu-label">${lockShort}</span>
                    <span class="fw-menu-state">${viewPrefs.passThrough ? 'ON' : ''}</span>
                </button>
                <button type="button" role="menuitemcheckbox" class="fw-menu-item fw-btn-invert${shouldInvert ? ' is-active' : ''}" onclick="FloatingTools.toggleInvert('${viewerId}'); FloatingTools.closeMoreMenus();" title="${invertShort}" aria-checked="${shouldInvert ? 'true' : 'false'}">
                    <i class="fas fa-adjust" aria-hidden="true"></i>
                    <span class="fw-menu-label">${invertShort}</span>
                    <span class="fw-menu-state">${shouldInvert ? 'ON' : ''}</span>
                </button>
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
        const initTravelX = Math.max(0, bounds.width - defW);
        const initTravelY = Math.max(0, bounds.height - defH);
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
            desiredWidth: defW,
            desiredHeight: defH,
            relX: initTravelX > 0 ? Math.min(1, Math.max(0, (baseLeft - bounds.left) / initTravelX)) : 0,
            relY: initTravelY > 0 ? Math.min(1, Math.max(0, (baseTop - bounds.top) / initTravelY)) : 0,
            relW: bounds.width > 0 ? Math.round((defW / bounds.width) * 10000) / 10000 : 0.6,
            relH: bounds.height > 0 ? Math.round((defH / bounds.height) * 10000) / 10000 : 0.7,
            _applyingLayout: true,
            _restorePage: (opts && Number(opts.restorePage) > 0) ? Number(opts.restorePage) : 0,
            _restoreScrollTop: (opts && Number(opts.restoreScrollTop) > 0) ? Number(opts.restoreScrollTop) : 0,
            _silentRestore: !!(opts && opts.silentRestore),
            _targetSongId: (opts && opts.targetSongId) || null,
            lastWidth: Math.round(viewer.getBoundingClientRect().width || defW)
        };
        this.bringToFront(viewerId);
        this._ensureStageObservers();

        // Events για z-index & αυτόματο ξεθώριασμα ελαχιστοποιημένης καρτέλας
        viewer.addEventListener('mousedown', () => this.bringToFront(viewerId));
        viewer.addEventListener('touchstart', () => {
            this.bringToFront(viewerId);
            const cur = this.instances[viewerId];
            if (cur && cur.isMinimized) {
                this._wakeMinimizedTab(viewerId);
            }
        }, { passive: true });
        viewer.addEventListener('mouseenter', () => {
            const cur = this.instances[viewerId];
            if (cur && cur.isMinimized && !document.body.classList.contains('play-mode')) {
                this._clearMinFadeTimer(cur);
                cur.el.classList.remove('is-min-dimmed');
            }
        });
        viewer.addEventListener('mouseleave', () => {
            const cur = this.instances[viewerId];
            if (cur && cur.isMinimized) {
                this._wakeMinimizedTab(viewerId);
            }
        });

        this.makeDraggable(viewer, viewerId);
        this.makeResizable(viewer, viewerId);

        // Εφαρμογή σωσμένου layout ΠΡΙΝ τη φόρτωση περιεχομένου, ώστε να έχουμε τις σωστές διαστάσεις
        const layoutUrlKey = stableUrlForInvert || String(url || '');
        if (layoutUrlKey && !restoreRect) {
            this.applySavedLayout(viewerId, layoutUrlKey, { forceExpanded: forceExpanded || (userInitiated && !startMinimized), forceMinimized: startMinimized });
        }
        if (restoreRect) {
            const curInst = this.instances[viewerId];
            if (Number.isFinite(restoreRect.width) && restoreRect.width > 0) curInst.desiredWidth = Math.round(restoreRect.width);
            if (Number.isFinite(restoreRect.height) && restoreRect.height > 0) curInst.desiredHeight = Math.round(restoreRect.height);
            if (Number.isFinite(restoreRect.relX)) curInst.relX = Math.min(1, Math.max(0, restoreRect.relX));
            if (Number.isFinite(restoreRect.relY)) curInst.relY = Math.min(1, Math.max(0, restoreRect.relY));
            if (Number.isFinite(restoreRect.relW)) curInst.relW = Math.min(1, Math.max(0.05, restoreRect.relW));
            else if (curInst.desiredWidth > 0 && bounds.width > 0) curInst.relW = Math.min(1, Math.max(0.05, curInst.desiredWidth / bounds.width));
            if (Number.isFinite(restoreRect.relH)) curInst.relH = Math.min(1, Math.max(0.05, restoreRect.relH));
            else if (curInst.desiredHeight > 0 && bounds.height > 0) curInst.relH = Math.min(1, Math.max(0.05, curInst.desiredHeight / bounds.height));
            if (!startMinimized) {
                if (curInst.desiredWidth > 0) viewer.style.width = curInst.desiredWidth + 'px';
                if (curInst.desiredHeight > 0) viewer.style.height = curInst.desiredHeight + 'px';
            }
            if (Number.isFinite(restoreRect.left)) viewer.style.left = restoreRect.left + 'px';
            if (Number.isFinite(restoreRect.top)) viewer.style.top = restoreRect.top + 'px';
        }
        if (startMinimized && !this.instances[viewerId].isMinimized) {
            this.setMinimized(viewerId, true, { skipSave: true });
        } else if (this.instances[viewerId].isMinimized) {
            this._wakeMinimizedTab(viewerId);
        }
        this.clampToViewport(viewerId);
        this.applyViewPrefs(viewerId);
        this.instances[viewerId]._applyingLayout = false;
        if (hiddenByVisualLayer) {
            viewer.dataset.hiddenByVisualLayer = '1';
            viewer.style.display = 'none';
        }
        if (!(opts && opts.silentRestore) && !hiddenByVisualLayer) {
            this._persistAttachmentState(viewerId);
        }

        // ResizeObserver: επανασχεδίαση περιεχομένου όταν αλλάζει το πλάτος (όχι σιωπηλή επανεγγραφή αρχικού layout)
        const instance = this.instances[viewerId];
        const resizeObserver = new ResizeObserver(() => {
            const inst = this.instances[viewerId];
            if (!inst || inst.isMinimized || inst._applyingLayout || inst._isResizing || viewer.style.display === 'none') return;
            const curW = Math.round(viewer.getBoundingClientRect().width || 0);
            if (curW >= 140 && Math.abs(curW - (inst.lastWidth || 0)) > 10) {
                inst.lastWidth = curW;
                clearTimeout(inst._resizeTimer);
                inst._resizeTimer = setTimeout(() => this.refreshContent(viewerId), 200);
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
        const spec = (typeof window.buildAbcScoreRenderSpec === 'function')
            ? window.buildAbcScoreRenderSpec({ savedVt, songKey: curSong ? (curSong.key || '') : '' })
            : { totalVt: savedVt + ((typeof state !== 'undefined' && state) ? (parseInt(state.t, 10) || 0) : 0), songTr: (typeof state !== 'undefined' && state) ? (parseInt(state.t, 10) || 0) : 0, capo: Math.max(0, (typeof state !== 'undefined' && state) ? (parseInt(state.c, 10) || 0) : 0), songKey: curSong ? (curSong.key || '') : '' };
        const prep = (typeof window.prepareAbcRender === 'function')
            ? window.prepareAbcRender(inst.abcSource, spec.totalVt, spec.prepOpts || { songKey: spec.songKey, chordSemitones: spec.songTr })
            : { text: inst.abcSource, visualTranspose: spec.totalVt || 0 };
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

        const targetContainer = pagesEl || paper;
        const staging = document.createElement('div');
        staging.id = `${viewerId}-abc-staging`;
        staging.style.cssText = 'width:100%; visibility:hidden; position:relative;';
        targetContainer.innerHTML = '';
        targetContainer.appendChild(staging);

        if (typeof window.renderAbcWithTab === 'function') {
            window.renderAbcWithTab(staging.id, renderAbcText, renderOptions, { capo: spec.capo || 0 });
        } else {
            ABCJS.renderAbc(staging.id, renderAbcText, renderOptions);
        }
        inst.lastWidth = Math.round(inst.el.getBoundingClientRect().width || cw);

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
        this.renderAbcPageInInstance(viewerId, inst.abcPage, { skipStateSave: true });
        this._bindScrollPersist(viewerId, paper);
        if (inst._restoreScrollTop && Number(inst._restoreScrollTop) > 0) {
            const targetTop = Number(inst._restoreScrollTop);
            inst._restoreScrollTop = 0;
            paper.scrollTop = targetTop;
            requestAnimationFrame(() => {
                if (this.instances[viewerId] && paper) paper.scrollTop = targetTop;
            });
        }
    },

    renderAbcPageInInstance: function(viewerId, pageNum, opts) {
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
        if (!(opts && opts.skipStateSave) && !inst._applyingLayout) {
            this._schedulePersistAttachmentState(viewerId, 150);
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
                    <div class="fw-pdf-layer-box">
                        <canvas id="${viewerId}-pdf-canvas" class="fw-pdf-paper-canvas"></canvas>
                        <canvas id="${viewerId}-pdf-ink" class="fw-pdf-ink-canvas"></canvas>
                    </div>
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
        this._bindScrollPersist(viewerId, document.getElementById(`${viewerId}-pdf-stage`));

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
                const inkCanvas = document.getElementById(`${viewerId}-pdf-ink`);
                if (inkCanvas) {
                    inkCanvas.width = canvas.width;
                    inkCanvas.height = canvas.height;
                    inkCanvas.style.width = canvas.style.width;
                    inkCanvas.style.height = '100%';
                }
                const task = page.render({ canvasContext: ctx, viewport: vp });
                inst._pdfRenderTask = task;
                task.promise.then(() => {
                    if (!this.instances[viewerId] || inst._pdfRenderGen !== myGen) return;
                    const inkTarget = document.getElementById(`${viewerId}-pdf-ink`);
                    if (inkTarget && document.body.contains(canvas)) {
                        inkTarget.width = canvas.width;
                        inkTarget.height = canvas.height;
                        const inkCtx = inkTarget.getContext('2d');
                        if (inkCtx) {
                            inkCtx.clearRect(0, 0, inkTarget.width, inkTarget.height);
                            inkCtx.drawImage(canvas, 0, 0);
                        }
                    }
                }).catch(err => {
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
        this._schedulePersistAttachmentState(viewerId, 150);
    },

    nextPdfPage: function(viewerId) {
        const inst = this.instances[viewerId];
        if (!inst || !inst.pdfObj || inst.pdfPage >= inst.pdfObj.numPages) return;
        inst.pdfPage++;
        this._renderPdfPageInInstance(viewerId);
        this._schedulePersistAttachmentState(viewerId, 150);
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

        if (nextState && !instance.isMinimized) {
            // Κράτα την ανοιχτή θέση & επιθυμητό μέγεθος πριν γίνει ελαχιστοποιημένη καρτέλα
            const rect = viewer.getBoundingClientRect();
            const parsedL = parseInt(viewer.style.left, 10);
            const parsedT = parseInt(viewer.style.top, 10);
            instance._expandedLeft = Number.isFinite(parsedL) ? parsedL : Math.round(rect.left);
            instance._expandedTop = Number.isFinite(parsedT) ? parsedT : Math.round(rect.top);
            if (rect.width > 0) instance.desiredWidth = Math.round(rect.width);
            if (rect.height > 0) instance.desiredHeight = Math.round(rect.height);
            this._updateRelativePos(viewerId, instance._expandedLeft, instance._expandedTop, instance.desiredWidth, instance.desiredHeight);
        }

        instance.isMinimized = nextState;
        viewer.classList.toggle('is-minimized', nextState);

        if (nextState) {
            if (body) body.style.display = 'none';
            this._wakeMinimizedTab(viewerId);
        } else {
            this._clearMinFadeTimer(instance);
            viewer.classList.remove('is-min-dimmed');
            if (body) body.style.display = 'flex';
            const bounds = this.getStageBounds();
            const isMob = typeof window.isMobileView === 'function' && window.isMobileView();
            const stableUrl = (instance.attObj && instance.attObj.originalUrl) || viewer.dataset.url || instance.url || '';
            const store = stableUrl ? this._readLayoutStore() : {};
            const layout = stableUrl ? store[stableUrl] : null;
            const parsedW = parseInt(layout?.width, 10);
            const parsedH = parseInt(layout?.height, 10);
            const w = instance.desiredWidth || ((Number.isFinite(parsedW) && parsedW > 0) ? parsedW : (isMob ? Math.min(340, bounds.width) : Math.min(450, bounds.width)));
            const h = instance.desiredHeight || ((Number.isFinite(parsedH) && parsedH > 0) ? parsedH : (isMob ? Math.min(420, Math.floor(bounds.height * 0.68)) : Math.min(520, bounds.height)));
            instance.desiredWidth = w;
            instance.desiredHeight = h;
            viewer.style.width = w + 'px';
            viewer.style.height = h + 'px';
            if (Number.isFinite(instance._expandedLeft)) viewer.style.left = instance._expandedLeft + 'px';
            if (Number.isFinite(instance._expandedTop)) viewer.style.top = instance._expandedTop + 'px';
            if (layout && Number.isFinite(layout.relX)) instance.relX = Math.min(1, Math.max(0, layout.relX));
            if (layout && Number.isFinite(layout.relY)) instance.relY = Math.min(1, Math.max(0, layout.relY));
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

    _updateRelativePos: function(viewerId, left, top, width, height) {
        const inst = this.instances[viewerId];
        if (!inst) return;
        const bounds = this.getStageBounds();
        const curW = width || Math.round(inst.el.getBoundingClientRect().width) || 240;
        const curH = height || Math.round(inst.el.getBoundingClientRect().height) || 180;
        const travelX = Math.max(0, bounds.width - curW);
        const travelY = Math.max(0, bounds.height - curH);
        inst.relX = travelX > 0 ? Math.min(1, Math.max(0, (left - bounds.left) / travelX)) : 0;
        inst.relY = travelY > 0 ? Math.min(1, Math.max(0, (top - bounds.top) / travelY)) : 0;
    },

    makeDraggable: function(el, viewerId) {
        let pos1 = 0, pos2 = 0, pos3 = 0, pos4 = 0;
        let startX = 0, startY = 0, dragMoved = false, wasTouch = false, lastTouchEndAt = 0;
        const header = document.getElementById(`${viewerId}-header`);

        header.onmousedown = dragMouseDown;
        header.ontouchstart = dragMouseDown;

        function dragMouseDown(e) {
            e = e || window.event;
            if (e.target && e.target.closest && e.target.closest('button, input, .fw-more-menu')) return;
            FloatingTools.closeMoreMenus();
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
            const inst = FloatingTools.instances[viewerId];
            // Ελαχιστοποιημένη καρτέλα: ΔΕΝ μετακινείται ελεύθερα (449)
            if (inst && inst.isMinimized) return;
            if (!dragMoved) return;
            e.preventDefault();
            pos1 = pos3 - clientX;
            pos2 = pos4 - clientY;
            pos3 = clientX;
            pos4 = clientY;
            const bounds = FloatingTools.getStageBounds();
            const curW = el.offsetWidth || 240;
            const curH = el.offsetHeight || 160;
            const maxLeft = Math.max(bounds.left, bounds.right - curW);
            const maxTop = Math.max(bounds.top, bounds.bottom - curH);
            const nextTop = Math.max(bounds.top, Math.min(maxTop, el.offsetTop - pos2));
            const nextLeft = Math.max(bounds.left, Math.min(maxLeft, el.offsetLeft - pos1));
            el.style.top = nextTop + 'px';
            el.style.left = nextLeft + 'px';
            FloatingTools._updateRelativePos(viewerId, nextLeft, nextTop, curW, curH);
            FloatingTools._schedulePersistAttachmentState(viewerId, 250);
        }

        function closeDragElement(e) {
            document.onmouseup = null;
            document.onmousemove = null;
            document.ontouchend = null;
            document.ontouchmove = null;
            if (wasTouch) lastTouchEndAt = Date.now();
            const inst = FloatingTools.instances[viewerId];
            if (!dragMoved && inst && inst.isMinimized) {
                if (wasTouch && e && e.cancelable) {
                    e.preventDefault();
                }
                if (wasTouch) {
                    inst._blockGhostClickUntil = Date.now() + 250;
                }
                FloatingTools.setMinimized(viewerId, false);
                return;
            }
            if (dragMoved && inst && !inst.isMinimized) {
                const clamped = FloatingTools.clampToViewport(viewerId, { fromActualPos: true });
                if (clamped) {
                    FloatingTools._updateRelativePos(viewerId, clamped.left, clamped.top, clamped.width, clamped.height);
                }
                FloatingTools.saveLayout(viewerId);
            }
        }
        el.addEventListener('click', (ev) => {
            const inst = FloatingTools.instances[viewerId];
            if (inst && inst._blockGhostClickUntil && Date.now() < inst._blockGhostClickUntil) {
                inst._blockGhostClickUntil = 0;
                ev.preventDefault();
                ev.stopPropagation();
            }
        }, true);
        el.addEventListener('touchstart', () => {
            const inst = FloatingTools.instances[viewerId];
            if (inst) inst._blockGhostClickUntil = 0;
        }, { passive: true, capture: true });
    },

    _getMinSize: function(bounds) {
        const bw = (bounds && bounds.width) ? bounds.width : 240;
        const bh = (bounds && bounds.height) ? bounds.height : 160;
        return {
            minW: Math.min(bw, 210),
            minH: Math.min(bh, 120)
        };
    },

    makeResizable: function(el, viewerId) {
        const resizer = document.getElementById(`${viewerId}-resizer`);
        resizer.addEventListener('mousedown', initResize, false);
        resizer.addEventListener('touchstart', initResize, { passive: false });

        let startX = 0, startY = 0, startW = 0, startH = 0, startLeft = 0, startTop = 0;

        function initResize(e) {
            e.preventDefault();
            e.stopPropagation();
            FloatingTools.closeMoreMenus();
            const inst = FloatingTools.instances[viewerId];
            if (inst && inst.isMinimized) return;
            if (inst) inst._isResizing = true;
            const rect = el.getBoundingClientRect();
            const bounds = FloatingTools.getStageBounds();
            startLeft = Math.max(bounds.left, Math.round(rect.left));
            startTop = Math.max(bounds.top, Math.round(rect.top));
            startW = Math.round(rect.width || el.offsetWidth || 240);
            startH = Math.round(rect.height || el.offsetHeight || 160);
            startX = (e.clientX !== undefined) ? e.clientX : (e.touches && e.touches[0] ? e.touches[0].clientX : rect.right);
            startY = (e.clientY !== undefined) ? e.clientY : (e.touches && e.touches[0] ? e.touches[0].clientY : rect.bottom);

            window.addEventListener('mousemove', Resize, false);
            window.addEventListener('mouseup', stopResize, false);
            window.addEventListener('touchmove', Resize, { passive: false });
            window.addEventListener('touchend', stopResize, false);
            FloatingTools.bringToFront(viewerId);
        }
        function Resize(e) {
            const inst = FloatingTools.instances[viewerId];
            if (inst && inst.isMinimized) return;
            const clientX = (e.clientX !== undefined) ? e.clientX : (e.touches && e.touches[0] ? e.touches[0].clientX : startX);
            const clientY = (e.clientY !== undefined) ? e.clientY : (e.touches && e.touches[0] ? e.touches[0].clientY : startY);
            const bounds = FloatingTools.getStageBounds();
            const { minW, minH } = FloatingTools._getMinSize(bounds);
            const maxW = Math.max(minW, Math.round(bounds.right - startLeft));
            const maxH = Math.max(minH, Math.round(bounds.bottom - startTop));
            const rawW = Math.round(startW + (clientX - startX));
            const rawH = Math.round(startH + (clientY - startY));
            const newW = Math.min(maxW, Math.max(minW, rawW));
            const newH = Math.min(maxH, Math.max(minH, rawH));
            el.style.maxWidth = maxW + 'px';
            el.style.maxHeight = maxH + 'px';
            el.style.width = newW + 'px';
            el.style.height = newH + 'px';
            if (inst) {
                inst.desiredWidth = newW;
                inst.desiredHeight = newH;
                if (bounds.width > 0) inst.relW = Math.round(Math.min(1, Math.max(0.05, newW / bounds.width)) * 10000) / 10000;
                if (bounds.height > 0) inst.relH = Math.round(Math.min(1, Math.max(0.05, newH / bounds.height)) * 10000) / 10000;
                FloatingTools._updateRelativePos(viewerId, startLeft, startTop, newW, newH);
                FloatingTools._schedulePersistAttachmentState(viewerId, 250);
            }
        }
        function stopResize() {
            window.removeEventListener('mousemove', Resize, false);
            window.removeEventListener('mouseup', stopResize, false);
            window.removeEventListener('touchmove', Resize, false);
            window.removeEventListener('touchend', stopResize, false);
            const inst = FloatingTools.instances[viewerId];
            if (inst) inst._isResizing = false;
            const clamped = FloatingTools.clampToViewport(viewerId, { fromActualPos: true, fromActualSize: true, syncRel: true });
            if (clamped && inst) {
                inst.desiredWidth = clamped.width;
                inst.desiredHeight = clamped.height;
                const bounds = FloatingTools.getStageBounds();
                if (bounds.width > 0) inst.relW = Math.round(Math.min(1, Math.max(0.05, clamped.width / bounds.width)) * 10000) / 10000;
                if (bounds.height > 0) inst.relH = Math.round(Math.min(1, Math.max(0.05, clamped.height / bounds.height)) * 10000) / 10000;
                FloatingTools._updateRelativePos(viewerId, clamped.left, clamped.top, clamped.width, clamped.height);
            }
            FloatingTools.saveLayout(viewerId);
            FloatingTools.refreshContent(viewerId);
        }
    },

    // Αποθηκεύει το layout με βάση το URL (θέση & μέγεθος σχετικά με τη Σκηνή, 449/449γ)
    saveLayout: function(viewerId, opts) {
        const instance = this.instances[viewerId];
        if (!instance) return;
        const el = instance.el;
        const url = (instance.attObj && instance.attObj.originalUrl) || el.dataset.url || instance.url;
        if (!url) return;

        const allLayouts = this._readLayoutStore();
        const layoutToSave = allLayouts[url] || {};
        const bounds = this.getStageBounds();

        layoutToSave.isMinimized = !!instance.isMinimized;
        if (Number.isFinite(instance.relX)) layoutToSave.relX = Math.round(instance.relX * 10000) / 10000;
        if (Number.isFinite(instance.relY)) layoutToSave.relY = Math.round(instance.relY * 10000) / 10000;

        if (!instance.isMinimized) {
            const rect = el.getBoundingClientRect();
            const parsedL = parseInt(el.style.left, 10);
            const parsedT = parseInt(el.style.top, 10);
            layoutToSave.top = Number.isFinite(parsedT) ? `${parsedT}px` : el.style.top;
            layoutToSave.left = Number.isFinite(parsedL) ? `${parsedL}px` : el.style.left;
            const visibleW = (rect.width > 0 && el.style.display !== 'none') ? Math.round(rect.width) : 0;
            const visibleH = (rect.height > 0 && el.style.display !== 'none') ? Math.round(rect.height) : 0;
            const w = visibleW || instance.desiredWidth || 0;
            const h = visibleH || instance.desiredHeight || 0;
            if (w > 0 && h > 0) {
                instance.desiredWidth = w;
                instance.desiredHeight = h;
                layoutToSave.width = Math.round(w) + 'px';
                layoutToSave.height = Math.round(h) + 'px';
                if (bounds.width > 0) {
                    const rw = Math.round(Math.min(1, Math.max(0.05, w / bounds.width)) * 10000) / 10000;
                    instance.relW = rw;
                    layoutToSave.relW = rw;
                }
                if (bounds.height > 0) {
                    const rh = Math.round(Math.min(1, Math.max(0.05, h / bounds.height)) * 10000) / 10000;
                    instance.relH = rh;
                    layoutToSave.relH = rh;
                }
            }
        } else {
            if (Number.isFinite(instance._expandedTop)) layoutToSave.top = `${instance._expandedTop}px`;
            if (Number.isFinite(instance._expandedLeft)) layoutToSave.left = `${instance._expandedLeft}px`;
            if (instance.desiredWidth > 0) layoutToSave.width = Math.round(instance.desiredWidth) + 'px';
            if (instance.desiredHeight > 0) layoutToSave.height = Math.round(instance.desiredHeight) + 'px';
            if (Number.isFinite(instance.relW)) layoutToSave.relW = Math.round(instance.relW * 10000) / 10000;
            if (Number.isFinite(instance.relH)) layoutToSave.relH = Math.round(instance.relH * 10000) / 10000;
        }

        allLayouts[url] = layoutToSave;
        this._writeLayoutStore(allLayouts);
        if (!(opts && opts.skipStateSave) && !instance._applyingLayout) {
            if (instance._statePersistTimer) {
                clearTimeout(instance._statePersistTimer);
                instance._statePersistTimer = null;
            }
            this._persistAttachmentState(viewerId);
        }
    },

    clampToViewport: function(viewerId, opts) {
        const instance = this.instances[viewerId];
        if (!instance || !instance.el) return null;
        const el = instance.el;
        const prevApplying = !!instance._applyingLayout;
        instance._applyingLayout = true;
        try {
            el.classList.toggle('is-minimized', !!instance.isMinimized);

            if (instance.isMinimized) {
                this._repositionMinimizedTabs();
                const mr = el.getBoundingClientRect();
                return {
                    left: parseInt(el.style.left, 10) || Math.round(mr.left),
                    top: parseInt(el.style.top, 10) || Math.round(mr.top),
                    width: parseInt(el.style.width, 10) || Math.round(mr.width),
                    height: 44
                };
            }

            this._repositionMinimizedTabs();
            const bounds = this.getStageBounds();
            const { minW, minH } = this._getMinSize(bounds);

            const rect = el.getBoundingClientRect();
            const rawStyleW = parseInt(el.style.width, 10);
            const rawStyleH = parseInt(el.style.height, 10);
            let wantW, wantH;
            if (opts && opts.fromActualSize && rect.width > 0 && rect.height > 0) {
                wantW = Math.round(rect.width);
                wantH = Math.round(rect.height);
            } else if (!(opts && opts.fromActualSize) && Number.isFinite(instance.relW) && Number.isFinite(instance.relH) && bounds.width > 0 && bounds.height > 0) {
                wantW = Math.round(instance.relW * bounds.width);
                wantH = Math.round(instance.relH * bounds.height);
            } else {
                wantW = instance.desiredWidth || (Number.isFinite(rawStyleW) ? rawStyleW : Math.min(340, bounds.width));
                wantH = instance.desiredHeight || (Number.isFinite(rawStyleH) ? rawStyleH : Math.min(420, bounds.height));
            }
            const curW = Math.max(minW, Math.min(bounds.width, wantW));
            const curH = Math.max(minH, Math.min(bounds.height, wantH));

            el.style.maxWidth = bounds.width + 'px';
            el.style.maxHeight = bounds.height + 'px';
            el.style.width = curW + 'px';
            el.style.height = curH + 'px';
            instance.desiredWidth = curW;
            instance.desiredHeight = curH;

            const travelX = Math.max(0, bounds.width - curW);
            const travelY = Math.max(0, bounds.height - curH);
            let rawL, rawT;
            const useRel = !(opts && opts.fromActualPos) && Number.isFinite(instance.relX) && Number.isFinite(instance.relY);
            if (useRel) {
                rawL = Math.round(bounds.left + instance.relX * travelX);
                rawT = Math.round(bounds.top + instance.relY * travelY);
            } else {
                const parsedL = parseInt(el.style.left, 10);
                const parsedT = parseInt(el.style.top, 10);
                rawL = Number.isFinite(parsedL) ? parsedL : Math.round(rect.left || bounds.left);
                rawT = Number.isFinite(parsedT) ? parsedT : Math.round(rect.top || bounds.top);
            }

            const clampedL = Math.max(bounds.left, Math.min(bounds.left + travelX, rawL));
            const clampedT = Math.max(bounds.top, Math.min(bounds.top + travelY, rawT));
            el.style.left = clampedL + 'px';
            el.style.top = clampedT + 'px';
            instance._expandedLeft = clampedL;
            instance._expandedTop = clampedT;
            if (!useRel || (opts && opts.syncRel)) {
                instance.relX = travelX > 0 ? Math.min(1, Math.max(0, (clampedL - bounds.left) / travelX)) : 0;
                instance.relY = travelY > 0 ? Math.min(1, Math.max(0, (clampedT - bounds.top) / travelY)) : 0;
            }
            return { left: clampedL, top: clampedT, width: curW, height: curH };
        } finally {
            instance._applyingLayout = prevApplying;
        }
    },

    clampAllToViewport: function() {
        const ids = Object.keys(this.instances || {});
        ids.forEach(id => {
            const inst = this.instances[id];
            if (!inst || !inst.el || !document.body.contains(inst.el)) return;
            this.clampToViewport(id);
            if (!inst.isMinimized && inst.el.style.display !== 'none') {
                const curW = Math.round(inst.el.getBoundingClientRect().width || 0);
                if (curW >= 140 && Math.abs(curW - (inst.lastWidth || 0)) > 10) {
                    inst.lastWidth = curW;
                    clearTimeout(inst._resizeTimer);
                    inst._resizeTimer = setTimeout(() => this.refreshContent(id), 200);
                }
            }
        });
        this._repositionMinimizedTabs();
    },

    applySavedLayout: function(viewerId, url, opts) {
        const allLayouts = this._readLayoutStore();
        const layout = allLayouts[url];
        if (!layout) return;

        const instance = this.instances[viewerId];
        if (!instance) return;
        const el = instance.el;
        const bounds = this.getStageBounds();
        const { minW, minH } = this._getMinSize(bounds);

        const forceExpanded = !!(opts && opts.forceExpanded);
        const forceMinimized = !!(opts && opts.forceMinimized);
        instance.isMinimized = forceMinimized ? true : (forceExpanded ? false : !!layout.isMinimized);
        el.classList.toggle('is-minimized', instance.isMinimized);

        const parsedW = parseInt(layout.width, 10);
        const parsedH = parseInt(layout.height, 10);
        const hasRelSize = Number.isFinite(layout.relW) && Number.isFinite(layout.relH) && layout.relW > 0 && layout.relH > 0;
        let migratedStaleLayout = false;
        let wantW, wantH;
        if (hasRelSize) {
            instance.relW = Math.min(1, Math.max(0.05, Number(layout.relW)));
            instance.relH = Math.min(1, Math.max(0.05, Number(layout.relH)));
            wantW = Math.round(instance.relW * bounds.width);
            wantH = Math.round(instance.relH * bounds.height);
        } else {
            wantW = (Number.isFinite(parsedW) && parsedW > 0) ? parsedW : Math.min(450, bounds.width);
            wantH = (Number.isFinite(parsedH) && parsedH > 0) ? parsedH : Math.min(540, bounds.height);
            if (bounds.width > 0) instance.relW = Math.round(Math.min(1, Math.max(0.05, wantW / bounds.width)) * 10000) / 10000;
            if (bounds.height > 0) instance.relH = Math.round(Math.min(1, Math.max(0.05, wantH / bounds.height)) * 10000) / 10000;
            if (Number.isFinite(parsedW) && parsedW > 0) migratedStaleLayout = true;
        }

        const curW = Math.max(minW, Math.min(bounds.width, wantW));
        const curH = Math.max(minH, Math.min(bounds.height, wantH));
        instance.desiredWidth = curW;
        instance.desiredHeight = curH;

        if (!instance.isMinimized) {
            document.getElementById(`${viewerId}-body`).style.display = 'flex';
            el.style.width = curW + 'px';
            el.style.height = curH + 'px';
        } else {
            document.getElementById(`${viewerId}-body`).style.display = 'none';
        }

        const hasRel = Number.isFinite(layout.relX) && Number.isFinite(layout.relY);
        if (hasRel) {
            instance.relX = Math.min(1, Math.max(0, Number(layout.relX)));
            instance.relY = Math.min(1, Math.max(0, Number(layout.relY)));
            const travelX = Math.max(0, bounds.width - curW);
            const travelY = Math.max(0, bounds.height - curH);
            const targetL = Math.round(bounds.left + instance.relX * travelX);
            const targetT = Math.round(bounds.top + instance.relY * travelY);
            el.style.left = targetL + 'px';
            el.style.top = targetT + 'px';
            instance._expandedLeft = targetL;
            instance._expandedTop = targetT;
        } else {
            // Παλιά αποθηκευμένη θέση σε pixels: περιορισμός εντός Σκηνής & αποθήκευση σχετικής θέσης (449)
            const parsedL = parseInt(layout.left, 10);
            const parsedT = parseInt(layout.top, 10);
            const travelX = Math.max(0, bounds.width - curW);
            const travelY = Math.max(0, bounds.height - curH);
            const rawL = Number.isFinite(parsedL) ? parsedL : bounds.left;
            const rawT = Number.isFinite(parsedT) ? parsedT : bounds.top;
            const clampedL = Math.max(bounds.left, Math.min(bounds.left + travelX, rawL));
            const clampedT = Math.max(bounds.top, Math.min(bounds.top + travelY, rawT));
            el.style.left = clampedL + 'px';
            el.style.top = clampedT + 'px';
            instance._expandedLeft = clampedL;
            instance._expandedTop = clampedT;
            instance.relX = travelX > 0 ? Math.min(1, Math.max(0, (clampedL - bounds.left) / travelX)) : 0;
            instance.relY = travelY > 0 ? Math.min(1, Math.max(0, (clampedT - bounds.top) / travelY)) : 0;
            migratedStaleLayout = true;
        }

        this.clampToViewport(viewerId);
        if (migratedStaleLayout) {
            this.saveLayout(viewerId, { skipStateSave: true });
        }
    },

    _ensureStageObservers: function() {
        if (typeof ResizeObserver !== 'undefined' && !this._stageResizeObserver) {
            const mz = document.getElementById('mainZone');
            const vp = document.getElementById('view-player');
            this._stageResizeObserver = new ResizeObserver(() => {
                if (this._updatingMinDock) return;
                this.clampAllToViewport();
            });
            if (mz) this._stageResizeObserver.observe(mz);
            if (vp) this._stageResizeObserver.observe(vp);
        }
        if (typeof MutationObserver !== 'undefined' && !this._bodyClassObserver && document.body) {
            let prevPlay = document.body.classList.contains('play-mode');
            let prevDark = this._isDarkTheme();
            let prevLayoutSig = [
                document.body.classList.contains('stage-tools-open'),
                document.body.classList.contains('mobile-layout-active')
            ].join('|');
            this._bodyClassObserver = new MutationObserver(() => {
                const nowPlay = document.body.classList.contains('play-mode');
                const nowDark = this._isDarkTheme();
                const nowLayoutSig = [
                    document.body.classList.contains('stage-tools-open'),
                    document.body.classList.contains('mobile-layout-active')
                ].join('|');

                if (nowDark !== prevDark) {
                    prevDark = nowDark;
                    Object.keys(this.instances || {}).forEach(id => this.applyViewPrefs(id));
                    this.syncVisualLayerInvert();
                }
                if (nowPlay !== prevPlay) {
                    prevPlay = nowPlay;
                    Object.keys(this.instances || {}).forEach(id => {
                        const inst = this.instances[id];
                        if (inst && inst.isMinimized) {
                            this._wakeMinimizedTab(id);
                        }
                    });
                    this.clampAllToViewport();
                } else if (nowLayoutSig !== prevLayoutSig) {
                    prevLayoutSig = nowLayoutSig;
                    this.clampAllToViewport();
                }
            });
            this._bodyClassObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
        }
    }
};

if (typeof window !== 'undefined' && !window._floatingToolsResizeBound) {
    window._floatingToolsResizeBound = true;
    window.addEventListener('resize', () => {
        if (typeof FloatingTools !== 'undefined' && typeof FloatingTools.clampAllToViewport === 'function') {
            FloatingTools.clampAllToViewport();
        }
    });
    document.addEventListener('pointerdown', (e) => {
        if (e.target && e.target.closest && (e.target.closest('.fw-more-menu') || e.target.closest('.fw-btn-more'))) return;
        if (typeof FloatingTools !== 'undefined' && typeof FloatingTools.closeMoreMenus === 'function') {
            FloatingTools.closeMoreMenus();
        }
    });
}

// Συλλογή συνημμένων .abc που εμφανίζονται ήδη inline στο σώμα μέσω !score ... !/ (449/inline flow)
function collectInlineAbcAttachments(song) {
    const matched = new Set();
    if (!song || !song.body || !Array.isArray(song.attachments) || !song.attachments.length) {
        return matched;
    }
    const atts = song.attachments;
    const rx = /!score\s+([^\n]*?)\s*!\//gi;
    let m;
    while ((m = rx.exec(song.body)) !== null) {
        const raw = (m[1] || '').trim();
        if (!raw) continue;
        const atMatch = raw.match(/^(.*?)\s+@([^\s@]+)$/);
        const scoreName = (atMatch ? atMatch[1] : raw).trim();
        const scoreId = atMatch ? atMatch[2].trim() : '';

        let hit = null;
        if (scoreId) {
            hit = atts.find(a => a && a.asset_id !== undefined && a.asset_id !== null && String(a.asset_id) === scoreId)
                || atts.find(a => a && a.id !== undefined && a.id !== null && String(a.id) === scoreId);
        }
        if (!hit && scoreName) {
            const targetLower = scoreName.toLowerCase();
            const matchByName = (a) => {
                if (!a || !a.name) return false;
                const n = String(a.name).trim().toLowerCase();
                return n === targetLower || n.replace(/\.abc$/i, '') === targetLower;
            };
            hit = atts.find(a => a && (typeof isAbcAttachment !== 'function' || isAbcAttachment(a)) && matchByName(a))
                || atts.find(matchByName);
        }
        if (hit) matched.add(hit);
    }
    return matched;
}

// 7. Γέφυρα Αυτόματης Φόρτωσης (Ανοίγει τα attachments ενός τραγουδιού στη Σκηνή Desktop)
async function autoLoadAttachmentsForSong(song, opts) {
    if (typeof FloatingTools !== 'undefined') {
        FloatingTools.closeAll({ keepVideo: true }); // Κλείνει τα προηγούμενα & ακυρώνει τυχόν εκκρεμή timers· κρατά το αιωρούμενο βίντεο στην αλλαγή τραγουδιού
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

    const onlyNew = !!(opts && opts.onlyNew);
    const inlineAbcSet = collectInlineAbcAttachments(song);
    const baseCascade = (onlyNew && window.mNotes?.ui?.visuals?.countOpenFloatingEntries)
        ? window.mNotes.ui.visuals.countOpenFloatingEntries(song.id)
        : 0;
    let newIdx = 0;

    // Ανοίγει τα μη-inline attachments του συγκεκριμένου τραγουδιού (με cascade offset)
    song.attachments.forEach((doc) => {
        const k = (typeof window.getAttachmentKind === 'function')
            ? window.getAttachmentKind(doc)
            : ((doc && doc.url && doc.url.toLowerCase().endsWith('.abc')) ? 'abc' : 'unknown');
        // Όσες παρτιτούρες ABC προβάλλονται ήδη inline (!score) ΔΕΝ ανοίγουν αυτόματα ως αιωρούμενες
        if (k === 'abc' && inlineAbcSet.has(doc)) return;
        // Σε τραγούδι με αποθηκευμένη κατάσταση, ανοίγουν μόνο τα ΝΕΑ συνημμένα (455)
        if (onlyNew && window.mNotes?.ui?.visuals?.hasAttachmentMemoryEntry && window.mNotes.ui.visuals.hasAttachmentMemoryEntry(song.id, doc)) return;

        const delayIdx = newIdx++;
        const docCascade = baseCascade + delayIdx;
        const timerId = setTimeout(() => {
            if (typeof FloatingTools === 'undefined' || FloatingTools._isEditorOpen() || window.isVisualLayerOpen) return;
            if (typeof currentSongId !== 'undefined' && currentSongId !== song.id) return;
            if (onlyNew && window.mNotes?.ui?.visuals?.hasAttachmentMemoryEntry && window.mNotes.ui.visuals.hasAttachmentMemoryEntry(song.id, doc)) return;

            const docFileType = (k === 'abc') ? 'score' : k;

            FloatingTools.loadContent(doc.url, docFileType, doc.name, doc, { cascadeIndex: docCascade, targetSongId: song.id });
        }, delayIdx * 80);
        if (typeof FloatingTools !== 'undefined') {
            FloatingTools._autoLoadTimers.push(timerId);
        }
    });
}
