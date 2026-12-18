/**
 * mNotes Visuals & Stage Layer Module
 */

window.mNotes = window.mNotes || {};
window.mNotes.ui = window.mNotes.ui || {};
window.mNotes.ui.visuals = window.mNotes.ui.visuals || {};

(function(visualsMod) {

    const ZOOM_STEPS = [100, 125, 150];
    let zoomStep = 0;
    let lastTouchTs = 0;

    visualsMod._savedScrollTop = 0;
    visualsMod._activeDocName = '';
    visualsMod._activeDocMeta = null;
    visualsMod.currentAbcPage = 1;
    visualsMod.abcTotalPages = 0;
    visualsMod._abcSource = null;

    const songVisualMemory = Object.create(null);

    function cloneAttObj(att) {
        if (!att || typeof att !== 'object') return null;
        return Object.assign({}, att);
    }

    function findMatchingAttachment(song, snap) {
        const atts = (song && Array.isArray(song.attachments)) ? song.attachments : [];
        if (!atts.length || !snap) return null;
        const attObj = snap.attObj && typeof snap.attObj === 'object' ? snap.attObj : null;
        const targetId = attObj && (attObj.id || attObj.asset_id || null);
        const targetUrl = snap.url || (attObj && (attObj.originalUrl || attObj.url)) || '';
        return atts.find(a => {
            if (!a || !a.url) return false;
            if (targetId && (a.id === targetId || a.asset_id === targetId)) return true;
            return !!(targetUrl && a.url === targetUrl);
        }) || null;
    }

    visualsMod.hasSongMemory = function(songId) {
        return !!(songId && Object.prototype.hasOwnProperty.call(songVisualMemory, songId));
    };

    visualsMod.clearSongMemory = function(songId) {
        if (songId) {
            delete songVisualMemory[songId];
        } else {
            Object.keys(songVisualMemory).forEach(k => delete songVisualMemory[k]);
        }
    };

    visualsMod.captureSongMemory = function(songId) {
        if (!songId) return;
        const layer = document.getElementById('stageVisualLayer');
        const isStageOpen = !!(window.isVisualLayerOpen || (layer && layer.style.display === 'flex'));
        let stageLayer = null;

        if (isStageOpen && visualsMod._activeDocMeta && visualsMod._activeDocMeta.kind && visualsMod._activeDocMeta.kind !== 'unknown') {
            const meta = visualsMod._activeDocMeta;
            const vc = document.getElementById('visualLayerContent');
            const abcPaper = document.getElementById('stage-abc-paper');
            const isHalf = !!(
                (layer && layer.classList.contains('half-screen')) ||
                (typeof userSettings !== 'undefined' && userSettings && userSettings.scoreOpenMode === 'half')
            );
            const page = (meta.kind === 'pdf')
                ? (visualsMod.currentPdfPage || 1)
                : (meta.kind === 'abc' ? (visualsMod.currentAbcPage || 1) : 1);
            const scrollTop = Math.max(
                vc ? Math.round(vc.scrollTop || 0) : 0,
                abcPaper ? Math.round(abcPaper.scrollTop || 0) : 0
            );
            stageLayer = {
                mode: isHalf ? 'half' : 'full',
                kind: meta.kind,
                url: meta.url || (meta.attObj && meta.attObj.url) || '',
                name: meta.name || '',
                attObj: cloneAttObj(meta.attObj),
                page,
                scrollTop,
                zoomStep: zoomStep || 0
            };
        }

        const floatingWindows = (typeof FloatingTools !== 'undefined' && typeof FloatingTools.captureAllState === 'function')
            ? FloatingTools.captureAllState()
            : [];

        // Αν ο χρήστης έφυγε από desktop τραγούδι <80ms πριν τρέξουν τα auto-load timers και δεν έχει προηγούμενη μνήμη,
        // μην το μαρκάρεις ως «κλεισμένο με ✕».
        const hasPendingAutoTimers = (typeof FloatingTools !== 'undefined' && Array.isArray(FloatingTools._autoLoadTimers) && FloatingTools._autoLoadTimers.length > 0);
        if (!stageLayer && floatingWindows.length === 0 && hasPendingAutoTimers && !visualsMod.hasSongMemory(songId)) {
            return;
        }

        songVisualMemory[songId] = {
            stageLayer,
            floatingWindows
        };
    };

    visualsMod.restoreSongMemory = function(song) {
        if (!song || !song.id || !visualsMod.hasSongMemory(song.id)) return false;
        const mem = songVisualMemory[song.id];
        if (!mem) return false;

        const validStageAtt = mem.stageLayer ? findMatchingAttachment(song, mem.stageLayer) : null;

        if (Array.isArray(mem.floatingWindows) && mem.floatingWindows.length > 0 &&
            typeof FloatingTools !== 'undefined' && typeof FloatingTools.loadContent === 'function') {
            const ordered = mem.floatingWindows.slice().sort((a, b) => (a.zIndex || 500) - (b.zIndex || 500));
            ordered.forEach(fwSnap => {
                const liveAtt = findMatchingAttachment(song, fwSnap);
                if (!liveAtt) return;
                const liveKind = (typeof window.getAttachmentKind === 'function')
                    ? window.getAttachmentKind(liveAtt)
                    : (fwSnap.kind || 'unknown');
                const typeArg = (liveKind === 'abc') ? 'score' : (liveKind || fwSnap.kind);
                FloatingTools.loadContent(liveAtt.url, typeArg, liveAtt.name || fwSnap.title, liveAtt, {
                    userInitiated: true,
                    startMinimized: !!fwSnap.isMinimized,
                    forceExpanded: !fwSnap.isMinimized,
                    hiddenByVisualLayer: !!(fwSnap.wasHiddenByVisualLayer && validStageAtt),
                    restoreRect: {
                        left: fwSnap.left,
                        top: fwSnap.top,
                        relX: fwSnap.relX,
                        relY: fwSnap.relY,
                        width: fwSnap.width,
                        height: fwSnap.height
                    },
                    restorePage: fwSnap.page || 1,
                    restoreScrollTop: fwSnap.scrollTop || 0,
                    silentRestore: true,
                    targetSongId: song.id
                });
            });
        }

        if (mem.stageLayer && validStageAtt) {
            const targetMode = (mem.stageLayer.mode === 'half') ? 'half' : 'full';
            if (typeof window.setScoreOpenMode === 'function') {
                window.setScoreOpenMode(targetMode);
            } else if (typeof userSettings !== 'undefined' && userSettings) {
                userSettings.scoreOpenMode = targetMode;
            }

            const restoreOpts = {
                silentRestore: true,
                targetSongId: song.id,
                restorePage: mem.stageLayer.page || 1,
                restoreScrollTop: mem.stageLayer.scrollTop || 0,
                restoreZoomStep: mem.stageLayer.zoomStep || 0
            };
            const liveKind = (typeof window.getAttachmentKind === 'function')
                ? window.getAttachmentKind(validStageAtt)
                : mem.stageLayer.kind;
            const liveName = validStageAtt.name || mem.stageLayer.name || '';
            if (liveKind === 'abc') {
                visualsMod.showScore(validStageAtt.url, liveName || 'ABC', validStageAtt, restoreOpts);
            } else if (liveKind === 'image') {
                visualsMod.showImage(validStageAtt.url, liveName || 'Image', validStageAtt, restoreOpts);
            } else if (liveKind === 'pdf') {
                visualsMod._openPdfWithResolve(validStageAtt.url, liveName || 'PDF', validStageAtt, restoreOpts);
            }
        }
        return true;
    };

    visualsMod._clearBodyOverlays = function() {
        const body = document.getElementById('visualLayerBody');
        if (body) {
            body.querySelectorAll('.stage-visual-overlay-ctl').forEach(el => el.remove());
        }
    };

    visualsMod.syncHalfModeUI = function(skipRelayout) {
        const layer = document.getElementById('stageVisualLayer');
        const viewPlayer = document.getElementById('view-player');
        const btnHalf = document.getElementById('btnVisualHalfToggle');
        const lblHalf = document.getElementById('btnVisualHalfLabel');
        const isHalf = (typeof userSettings !== 'undefined' && userSettings && userSettings.scoreOpenMode === 'half');

        if (layer && window.isVisualLayerOpen) {
            layer.classList.toggle('half-screen', isHalf);
        }
        if (viewPlayer && window.isVisualLayerOpen) {
            viewPlayer.classList.toggle('score-half-open', isHalf);
        }
        if (btnHalf) {
            btnHalf.setAttribute('aria-pressed', isHalf ? 'true' : 'false');
            const fullLbl = typeof t === 'function' ? t('opt_score_full', 'Πλήρης οθόνη') : 'Πλήρης οθόνη';
            const halfLbl = typeof t === 'function' ? t('opt_score_half', 'Μισή οθόνη') : 'Μισή οθόνη';
            const nextTitle = isHalf ? fullLbl : halfLbl;
            btnHalf.setAttribute('title', nextTitle);
            if (lblHalf) lblHalf.textContent = nextTitle;
        }
        if (!skipRelayout && window.isVisualLayerOpen) {
            requestAnimationFrame(() => visualsMod.relayoutActiveVisual());
        }
    };

    visualsMod.toggleHalfMode = function() {
        const curHalf = (typeof userSettings !== 'undefined' && userSettings && userSettings.scoreOpenMode === 'half');
        const nextMode = curHalf ? 'full' : 'half';
        if (typeof window.setScoreOpenMode === 'function') {
            window.setScoreOpenMode(nextMode);
        } else if (typeof userSettings !== 'undefined' && userSettings) {
            userSettings.scoreOpenMode = nextMode;
            visualsMod.syncHalfModeUI();
        }
    };

    visualsMod.relayoutActiveVisual = function() {
        if (!window.isVisualLayerOpen) return;
        if (visualsMod._abcSource && document.getElementById('stage-abc-pages')) {
            const keepPage = visualsMod.currentAbcPage || 1;
            visualsMod._layoutAndRenderAbc(visualsMod._abcSource, 0);
            if (keepPage > 1) {
                visualsMod.renderAbcPage(Math.min(keepPage, visualsMod.abcTotalPages || 1));
            }
        } else if (visualsMod.currentPdfObj && document.getElementById('stage-pdf-canvas')) {
            visualsMod.renderPdfPage();
        }
    };

    visualsMod.openLayer = function(contentHtml, titleText, docMeta) {
        const sc = document.getElementById('scroll-container');
        if (sc && !window.isVisualLayerOpen) {
            visualsMod._savedScrollTop = sc.scrollTop || 0;
        }
        visualsMod._activeDocMeta = (docMeta && typeof docMeta === 'object') ? docMeta : null;

        if (typeof isMobileView === 'function' && isMobileView() && typeof window.switchMobileTab === 'function') {
            window.switchMobileTab('stage');
        } else if (typeof window.switchView === 'function') {
            window.switchView('stage');
        }

        const layer = document.getElementById('stageVisualLayer');
        const content = document.getElementById('visualLayerContent');
        const viewPlayer = document.getElementById('view-player');
        if (!layer || !content) return;

        visualsMod._clearBodyOverlays();
        if (typeof titleText === 'string') visualsMod._activeDocName = titleText;
        const titleEl = document.getElementById('stageVisualTitle');
        if (titleEl) {
            titleEl.textContent = String(titleText || visualsMod._activeDocName || '').replace(/\.abc$/i, '');
        }

        const isHalf = (typeof userSettings !== 'undefined' && userSettings && userSettings.scoreOpenMode === 'half');
        layer.classList.toggle('half-screen', isHalf);
        if (viewPlayer) viewPlayer.classList.toggle('score-half-open', isHalf);

        let shouldInvert = false;
        if (typeof FloatingTools !== 'undefined' && typeof FloatingTools._getInvertForFile === 'function') {
            const viewPrefs = typeof FloatingTools.getViewPrefs === 'function' ? FloatingTools.getViewPrefs() : { opacity: 1 };
            const isTranslucent = Math.round((viewPrefs.opacity !== undefined ? viewPrefs.opacity : 1) * 100) < 100;
            const stableUrl = (docMeta && docMeta.attObj && docMeta.attObj.originalUrl) || (docMeta && docMeta.url) || '';
            const docKind = (docMeta && docMeta.kind) || 'unknown';
            shouldInvert = FloatingTools._getInvertForFile(stableUrl, docKind, isTranslucent);
        }
        layer.classList.toggle('is-inverted', !!shouldInvert);

        content.innerHTML = contentHtml;

        if (typeof isMobileView === 'function' && isMobileView()) {
            const mainZone = document.getElementById('mainZone');
            const isStageActive = mainZone ? mainZone.classList.contains('mobile-view-active') : true;
            layer.style.display = isStageActive ? 'flex' : 'none';
        } else {
            layer.style.display = 'flex';
        }
        // Κρύψε προσωρινά τυχόν ανοιχτά .floating-window (ανήκουν στο body και θα κάλυπταν τη μεγιστοποιημένη παρτιτούρα)
        if (typeof FloatingTools !== 'undefined' && typeof FloatingTools._clearAutoLoadTimers === 'function') {
            FloatingTools._clearAutoLoadTimers();
        }
        document.querySelectorAll('.floating-window').forEach(fw => {
            if (fw.style.display !== 'none') {
                fw.dataset.hiddenByVisualLayer = '1';
                fw.style.display = 'none';
            }
        });
        window.isVisualLayerOpen = true;
        visualsMod.syncHalfModeUI(true);
    };

    visualsMod.activeDocUrl = null;
    visualsMod.setActiveDocUrl = function(url) {
        visualsMod.activeDocUrl = url || null;
        if (typeof window !== 'undefined') window.activeVisualDocUrl = visualsMod.activeDocUrl;
        const listEl = document.getElementById('list-visuals');
        if (!listEl) return;
        listEl.querySelectorAll('.track-item').forEach(row => {
            const match = !!visualsMod.activeDocUrl && row.getAttribute('data-url') === visualsMod.activeDocUrl;
            row.classList.toggle('is-viewing', match);
        });
    };

    visualsMod.closeLayer = function(opts) {
        const wasOpen = !!window.isVisualLayerOpen;
        const activeMeta = visualsMod._activeDocMeta;
        visualsMod._activeDocMeta = null;
        const skipAutoMin = !!window._fwSkipMinimizeOnVisualClose || !!(opts && opts.skipFloatingMinimize);
        const skipScrollRestore = !!(opts && opts.skipScrollRestore);

        zoomStep = 0;   // επόμενη εικόνα ξεκάζει πάντα στο 100%
        visualsMod._clearBodyOverlays();
        visualsMod.setActiveDocUrl(null);
        visualsMod._activeDocName = '';
        visualsMod.currentAbcPage = 1;
        visualsMod.abcTotalPages = 0;
        visualsMod._abcSource = null;
        visualsMod.currentPdfObj = null;
        if (visualsMod._pdfRenderTask && typeof visualsMod._pdfRenderTask.cancel === 'function') {
            try { visualsMod._pdfRenderTask.cancel(); } catch (_) {}
            visualsMod._pdfRenderTask = null;
        }
        visualsMod._pdfRenderGen = (visualsMod._pdfRenderGen || 0) + 1;
        const layer = document.getElementById('stageVisualLayer');
        const content = document.getElementById('visualLayerContent');
        const viewPlayer = document.getElementById('view-player');
        if (layer) {
            layer.style.display = 'none';
            layer.classList.remove('half-screen');
            layer.classList.remove('is-inverted');
        }
        if (content) content.innerHTML = '';
        if (viewPlayer) viewPlayer.classList.remove('score-half-open');
        window.isVisualLayerOpen = false;
        const savedTop = visualsMod._savedScrollTop;
        const sc = document.getElementById('scroll-container');
        if (!skipScrollRestore && sc && typeof savedTop === 'number') {
            sc.scrollTop = savedTop;
            requestAnimationFrame(() => {
                if (!window.isVisualLayerOpen && sc) sc.scrollTop = savedTop;
            });
        }
        // Επανέφερε όσα .floating-window είχαν κρυφτεί προσωρινά κατά τη μεγιστοποίηση (αν είμαστε ακόμα στη Σκηνή)
        // και κράτησε το αρχείο που έκλεισε από ολόκληρη/μισή οθόνη σε ελαχιστοποιημένη γραμμή (432)
        const ed = document.getElementById('view-editor');
        const isEd = !!(ed && ed.classList.contains('active-view'));
        const activeKey = activeMeta ? (activeMeta.url || activeMeta.attObj?.id || activeMeta.attObj?.asset_id || activeMeta.name || '') : '';
        const activeViewerId = (activeKey && typeof FloatingTools !== 'undefined' && typeof FloatingTools.getIdFromUrl === 'function')
            ? FloatingTools.getIdFromUrl(activeKey)
            : null;
        let activeRestored = false;
        const isInlineOrigin = !!(activeMeta && activeMeta.openedFrom === 'inline');
        const isPedalExit = !!(opts && (opts.reason === 'pedal' || opts.reason === 'pager'));

        document.querySelectorAll('.floating-window[data-hidden-by-visual-layer="1"]').forEach(fw => {
            delete fw.dataset.hiddenByVisualLayer;
            if (!isEd) {
                fw.style.display = 'flex';
                if (fw.id === activeViewerId) activeRestored = true;
                if (typeof FloatingTools !== 'undefined') {
                    if (fw.id === activeViewerId && wasOpen && !skipAutoMin && !isPedalExit && typeof FloatingTools.setMinimized === 'function') {
                        FloatingTools.setMinimized(fw.id, !isInlineOrigin, { skipSave: true });
                    } else if (typeof FloatingTools.refreshContent === 'function') {
                        FloatingTools.refreshContent(fw.id);
                    }
                    if (typeof FloatingTools.bringToFront === 'function') FloatingTools.bringToFront(fw.id);
                }
            }
        });

        if (wasOpen && !isEd && !skipAutoMin && !(isInlineOrigin && isPedalExit) && !activeRestored && activeMeta && activeMeta.kind && activeMeta.kind !== 'unknown' &&
            typeof FloatingTools !== 'undefined' && typeof FloatingTools.loadContent === 'function') {
            const typeArg = activeMeta.kind === 'abc' ? 'score' : activeMeta.kind;
            FloatingTools.loadContent(activeMeta.url, typeArg, activeMeta.name, activeMeta.attObj, {
                userInitiated: true,
                startMinimized: !isInlineOrigin,
                forceExpanded: isInlineOrigin
            });
        }
    };

    /* Ανάγνωση παρτιτούρας στη σκηνή.
       Προεπιλογή: πλήρες πλάτος, ελεύθερο ύψος, κάθετη κύλιση — ίδια κίνηση
       με τους στίχους. Το προηγούμενο max-height:100% + object-fit:contain
       σμίκρυνε μια A4 σε ~600px ύψος σε tablet landscape, δηλαδή
       δυσανάγνωστη.
       Double-tap: κύκλος 100→125→150→100. Κύκλος και όχι ρύθμιση, ώστε να
       μην μπαίνει τίποτα στο UI: ο μουσικός δοκιμάζει επί τόπου.
       Χρησιμοποιείται width (layout) και ΟΧΙ transform: scale — το transform
       δεν επεκτείνει την περιοχή κύλισης, οπότε η ζουμαρισμένη εικόνα δεν θα
       μπορούσε να διαβαστεί ολόκληρη. (07/09/2026) */
    function attachScorePinchZoom(el) {
        if (!el || el._pinchBound) return;
        el._pinchBound = true;
        let pStartDist = 0;
        let pStartPct = 100;
        el.addEventListener('touchstart', function (e) {
            if (e.touches && e.touches.length === 2) {
                e.stopPropagation();
                pStartDist = Math.hypot(
                    e.touches[0].pageX - e.touches[1].pageX,
                    e.touches[0].pageY - e.touches[1].pageY
                );
                pStartPct = parseFloat(el.style.width) || 100;
            }
        }, { passive: true });
        el.addEventListener('touchmove', function (e) {
            if (e.touches && e.touches.length === 2 && pStartDist > 0) {
                e.preventDefault();
                e.stopPropagation();
                const dist = Math.hypot(
                    e.touches[0].pageX - e.touches[1].pageX,
                    e.touches[0].pageY - e.touches[1].pageY
                );
                const nextPct = Math.min(250, Math.max(100, Math.round(pStartPct * (dist / pStartDist))));
                el.style.maxWidth = (nextPct === 100) ? '100%' : 'none';
                el.style.width = nextPct + '%';
            }
        }, { passive: false });
        el.addEventListener('touchend', function (e) {
            if (!e.touches || e.touches.length < 2) pStartDist = 0;
        }, { passive: true });
    }

    function applyZoomPct(el, step) {
        if (!el) return;
        const safeStep = Math.max(0, Math.min(ZOOM_STEPS.length - 1, step || 0));
        zoomStep = safeStep;
        const z = ZOOM_STEPS[safeStep];
        el.style.maxWidth = (z === 100) ? '100%' : 'none';
        el.style.width = z + '%';
    }

    function renderImageInLayer(resolvedUrl, name, activeUrl, attObj, restoreOpts) {
        if (restoreOpts && restoreOpts.targetSongId && typeof currentSongId !== 'undefined' && currentSongId !== restoreOpts.targetSongId) {
            return;
        }
        const origUrl = activeUrl || resolvedUrl;
        const initStep = (restoreOpts && Number(restoreOpts.restoreZoomStep) > 0) ? Number(restoreOpts.restoreZoomStep) : 0;
        zoomStep = initStep;
        const zPct = ZOOM_STEPS[Math.max(0, Math.min(ZOOM_STEPS.length - 1, initStep))];
        const maxW = (zPct === 100) ? '100%' : 'none';
        visualsMod.openLayer(`<img id="stageSheetImage" src="${resolvedUrl}" style="width:${zPct}%; max-width:${maxW}; height:auto; display:block; border-radius:4px; box-shadow:0 0 30px rgba(0,0,0,0.5);" alt="${name}">`, name, {
            url: origUrl,
            kind: 'image',
            name: name || 'Image',
            attObj: (attObj && typeof attObj === 'object') ? attObj : { url: origUrl, name: name || 'Image', file_type: 'image' }
        });
        visualsMod.setActiveDocUrl(origUrl);
        setupStageImageZoom(restoreOpts);
    }

    visualsMod.showImage = function(url, name, attObj, restoreOpts) {
        const launchImage = (resolvedUrl) => {
            if (restoreOpts && restoreOpts.silentRestore) {
                const preImg = new Image();
                preImg.onload = () => renderImageInLayer(resolvedUrl, name, url, attObj, restoreOpts);
                preImg.onerror = () => console.warn('[VisualMemory] Silent image restore skipped:', url);
                preImg.src = resolvedUrl;
                return;
            }
            renderImageInLayer(resolvedUrl, name, url, attObj, restoreOpts);
        };
        if (typeof window.resolveAttachmentUrl === 'function') {
            Promise.resolve(window.resolveAttachmentUrl(url, name, { silent: !!(restoreOpts && restoreOpts.silentRestore) })).then(resolved => {
                if (!resolved || !resolved.url) return;
                if (restoreOpts && restoreOpts.targetSongId && typeof currentSongId !== 'undefined' && currentSongId !== restoreOpts.targetSongId) return;
                launchImage(resolved.url);
            });
            return;
        }
        launchImage(url);
    };

    function setupStageImageZoom(restoreOpts) {
        const img = document.getElementById('stageSheetImage');
        if (!img) return;
        attachScorePinchZoom(img);

            const applyRestoredScroll = () => {
                if (restoreOpts && Number(restoreOpts.restoreScrollTop) > 0) {
                    const vc = document.getElementById('visualLayerContent');
                    if (vc) {
                        vc.scrollTop = restoreOpts.restoreScrollTop;
                        requestAnimationFrame(() => {
                            if (window.isVisualLayerOpen && vc) vc.scrollTop = restoreOpts.restoreScrollTop;
                        });
                    }
                }
            };
            if (img.complete && img.naturalWidth > 0) {
                applyRestoredScroll();
            } else {
                img.addEventListener('load', applyRestoredScroll, { once: true });
            }

            function cycleZoom() {
                applyZoomPct(img, (zoomStep + 1) % ZOOM_STEPS.length);
            }

            /* Ποντίκι. Πολλά tablets στέλνουν ΚΑΙ συνθετικό dblclick μετά από
               double-tap· χωρίς αυτό το φράγμα το zoom άνοιγε κι έκλεινε αμέσως
               και ο χρήστης έβλεπε μόνο ένα τρέμουλο. */
            img.addEventListener('dblclick', function (e) {
                if (Date.now() - lastTouchTs < 700) return;
                e.preventDefault();
                cycleZoom();
            });

            let lastTap = 0, lastX = 0, lastY = 0, startX = 0, startY = 0;

            img.addEventListener('touchstart', function (e) {
                if (e.touches.length !== 1) return;
                startX = e.touches[0].clientX;
                startY = e.touches[0].clientY;
            }, { passive: true });

            img.addEventListener('touchend', function (e) {
                lastTouchTs = Date.now();
                if (e.changedTouches.length !== 1) return;
                const t = e.changedTouches[0];

                // (α) Το δάχτυλο δεν μετακινήθηκε μέσα στο tap ⇒ δεν ήταν κύλιση.
                if (Math.hypot(t.clientX - startX, t.clientY - startY) > 12) { lastTap = 0; return; }

                const dt = lastTouchTs - lastTap;
                // (β) Τα ΔΥΟ taps πρέπει να είναι και στο ίδιο σημείο. Χωρίς αυτό,
                //     ένα flick για κύλιση κι ένα tap για να σταματήσει η αδράνεια
                //     μετρούσαν ως double-tap — ακούσιο zoom στη σκηνή.
                const near = Math.hypot(t.clientX - lastX, t.clientY - lastY) < 40;

                if (dt > 40 && dt < 320 && near) {
                    e.preventDefault();
                    cycleZoom();
                    lastTap = 0;
                } else {
                    lastTap = lastTouchTs;
                    lastX = t.clientX;
                    lastY = t.clientY;
                }
            });
    }

    visualsMod._layoutAndRenderAbc = function(abcText, attempt = 0, restoreOpts = null) {
        const paper = document.getElementById('stage-abc-paper');
        const pagesEl = document.getElementById('stage-abc-pages');
        const vc = document.getElementById('visualLayerContent');
        if (!paper || !pagesEl || !vc || !window.isVisualLayerOpen) return;

        const paperW = Math.floor(paper.clientWidth || vc.clientWidth || 0);
        if (paperW < 80 && attempt < 8) {
            requestAnimationFrame(() => visualsMod._layoutAndRenderAbc(abcText, attempt + 1, restoreOpts));
            return;
        }

        const curSong = (typeof currentSongId !== 'undefined' && currentSongId && typeof library !== 'undefined' && Array.isArray(library))
            ? library.find(x => x && x.id === currentSongId)
            : null;
        const metaAtt = visualsMod._activeDocMeta && visualsMod._activeDocMeta.attObj;
        let savedVt = (metaAtt && metaAtt.transpose !== undefined) ? (parseInt(metaAtt.transpose, 10) || 0) : 0;
        if ((!metaAtt || metaAtt.transpose === undefined) && curSong && Array.isArray(curSong.attachments)) {
            const mId = metaAtt && (metaAtt.asset_id || metaAtt.id);
            const mUrl = (visualsMod._activeDocMeta && visualsMod._activeDocMeta.url) || (metaAtt && metaAtt.url) || '';
            const liveAtt = curSong.attachments.find(a => a && ((mId && (String(a.asset_id || '') === String(mId) || String(a.id || '') === String(mId))) || (mUrl && a.url === mUrl)));
            if (liveAtt && liveAtt.transpose !== undefined) savedVt = parseInt(liveAtt.transpose, 10) || 0;
        }
        const stageVt = (typeof state !== 'undefined' && state) ? ((state.t || 0) - (state.c || 0)) : 0;
        const totalVt = savedVt + stageVt;
        const prep = (typeof window.prepareAbcRender === 'function')
            ? window.prepareAbcRender(abcText, totalVt, { songKey: curSong ? (curSong.key || '') : '', chordSemitones: stageVt })
            : { text: abcText, visualTranspose: totalVt || 0 };
        const renderAbcText = prep.text;

        if (typeof ABCJS === 'undefined') {
            pagesEl.innerHTML = `<div class="stage-abc-page" data-page="1"><pre style="white-space:pre-wrap; font-family:monospace;">${renderAbcText}</pre></div>`;
            visualsMod.abcTotalPages = 1;
            visualsMod.renderAbcPage(1);
            if (restoreOpts && Number(restoreOpts.restoreScrollTop) > 0) {
                vc.scrollTop = restoreOpts.restoreScrollTop;
                paper.scrollTop = restoreOpts.restoreScrollTop;
            }
            return;
        }

        const staffW = Math.max(220, paperW - 40);
        const renderOptions = {
            responsive: 'resize',
            paddingleft: 0,
            paddingright: 0,
            add_classes: true,
            oneSvgPerLine: true,
            staffwidth: staffW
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

        // Προσωρινό render με oneSvgPerLine για ακριβή μέτρηση κάθε συστήματος & χωρισμό σε σελίδες ύψους οθόνης
        const staging = document.createElement('div');
        staging.id = 'stage-abc-staging';
        staging.style.cssText = 'width:100%; visibility:hidden; position:relative;';
        pagesEl.innerHTML = '';
        pagesEl.appendChild(staging);

        ABCJS.renderAbc(staging.id, renderAbcText, renderOptions);
        staging.querySelectorAll('.abcjs-tab-staff .abcjs-clef').forEach(clef => {
            clef.style.display = 'none';
        });

        const children = Array.from(staging.children);
        const viewH = vc.clientHeight || window.innerHeight || 680;
        const pageMaxH = Math.max(240, viewH - 96);

        const buckets = [];
        let currentBucket = [];
        let accH = 0;

        children.forEach(node => {
            const rectH = Math.ceil(node.getBoundingClientRect().height || 0);
            const itemH = rectH > 0 ? rectH : 90;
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

        pagesEl.innerHTML = '';
        buckets.forEach((items, i) => {
            const pageDiv = document.createElement('div');
            pageDiv.className = 'stage-abc-page';
            pageDiv.dataset.page = String(i + 1);
            items.forEach(node => pageDiv.appendChild(node));
            pagesEl.appendChild(pageDiv);
        });

        visualsMod.abcTotalPages = buckets.length;
        const targetPage = (restoreOpts && Number(restoreOpts.restorePage) > 0)
            ? Math.max(1, Math.min(buckets.length, Number(restoreOpts.restorePage)))
            : 1;
        visualsMod.renderAbcPage(targetPage);
        if (restoreOpts && Number(restoreOpts.restoreScrollTop) > 0) {
            const top = Number(restoreOpts.restoreScrollTop);
            vc.scrollTop = top;
            paper.scrollTop = top;
            requestAnimationFrame(() => {
                if (!window.isVisualLayerOpen) return;
                if (vc) vc.scrollTop = top;
                if (paper) paper.scrollTop = top;
            });
        }
    };

    visualsMod.renderAbcPage = function(pageNum) {
        const total = visualsMod.abcTotalPages || 1;
        const cur = Math.max(1, Math.min(total, pageNum || 1));
        visualsMod.currentAbcPage = cur;
        document.querySelectorAll('#stage-abc-pages .stage-abc-page').forEach(pg => {
            pg.style.display = (Number(pg.dataset.page) === cur) ? 'block' : 'none';
        });
        const vc = document.getElementById('visualLayerContent');
        const paper = document.getElementById('stage-abc-paper');
        if (vc) vc.scrollTop = 0;
        if (paper) paper.scrollTop = 0;
        const info = document.getElementById('abc-page-info');
        if (info) {
            const isLast = cur >= total;
            info.classList.toggle('at-exit', isLast);
            info.innerText = isLast
                ? `${cur} / ${total} · ${typeof t === 'function' ? t('lbl_pdf_exit_hint', 'Επόμενο ↵ Στίχοι') : 'Επόμενο ↵ Στίχοι'}`
                : `${cur} / ${total}`;
        }
    };

    visualsMod.nextScorePage = function() {
        if (!visualsMod.abcTotalPages || visualsMod.currentAbcPage >= visualsMod.abcTotalPages) {
            visualsMod.closeLayer({ reason: 'pedal' });
            return;
        }
        visualsMod.renderAbcPage(visualsMod.currentAbcPage + 1);
    };

    visualsMod.prevScorePage = function() {
        if (!visualsMod.abcTotalPages || visualsMod.currentAbcPage <= 1) {
            visualsMod.closeLayer({ reason: 'pedal' });
            return;
        }
        visualsMod.renderAbcPage(visualsMod.currentAbcPage - 1);
    };

    visualsMod._mountBodyPager = function(prefix, prevFnName, nextFnName) {
        const body = document.getElementById('visualLayerBody');
        if (!body) return;
        const left = document.createElement('div');
        const right = document.createElement('div');
        const btn = document.createElement('button');
        if (prefix === 'abc') {
            left.id = 'abc-tap-left';
            right.id = 'abc-tap-right';
            btn.id = 'abc-page-info';
        } else {
            left.id = 'pdf-tap-left';
            right.id = 'pdf-tap-right';
            btn.id = 'pdf-page-info';
        }
        left.className = 'stage-visual-tap-zone left stage-visual-overlay-ctl';
        left.setAttribute('onclick', `${prevFnName}()`);

        right.className = 'stage-visual-tap-zone right stage-visual-overlay-ctl';
        right.setAttribute('onclick', `${nextFnName}()`);

        btn.type = 'button';
        btn.className = 'stage-score-page-info stage-visual-overlay-ctl';
        btn.setAttribute('onclick', `${nextFnName}()`);
        btn.textContent = '1 / 1';

        body.appendChild(left);
        body.appendChild(right);
        body.appendChild(btn);
    };

    visualsMod.showScore = function(url, name, attObj, restoreOpts) {
        if (typeof window.beforeOpenAttachmentUrl === 'function' && !window.beforeOpenAttachmentUrl(url, name)) {
            return;
        }
        const probe = (attObj && typeof attObj === 'object') ? attObj : { url, name };
        const isABC = (typeof isAbcAttachment === 'function')
            ? isAbcAttachment(probe)
            : (String(url || '').toLowerCase().includes('.abc?') || String(url || '').toLowerCase().endsWith('.abc'));

        if (isABC) {
            const loadAbc = (probe.content)
                ? Promise.resolve(probe.content)
                : (url && String(url).startsWith('local://') && typeof window.soloGetLocalAssetText === 'function')
                    ? window.soloGetLocalAssetText(url)
                    : fetch(url, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); });

            const mountScoreLayer = (abcText) => {
                visualsMod.openLayer(`
                    <div id="stage-abc-paper">
                        <div id="stage-abc-pages"></div>
                    </div>
                `, name || 'ABC', {
                    url: url || '',
                    kind: 'abc',
                    name: name || 'ABC',
                    attObj: probe,
                    openedFrom: (restoreOpts && restoreOpts.openedFrom) ? restoreOpts.openedFrom : undefined
                });
                visualsMod._mountBodyPager('abc', 'window.prevScorePage', 'window.nextScorePage');
                visualsMod.setActiveDocUrl(url);
                visualsMod._abcSource = abcText;
                visualsMod._layoutAndRenderAbc(abcText, 0, restoreOpts);
            };

            if (restoreOpts && restoreOpts.silentRestore) {
                loadAbc.then(abcText => {
                    if (restoreOpts.targetSongId && typeof currentSongId !== 'undefined' && currentSongId !== restoreOpts.targetSongId) return;
                    if (!abcText || !String(abcText).trim()) return;
                    mountScoreLayer(abcText);
                }).catch(err => {
                    console.warn('[VisualMemory] Silent ABC restore skipped:', err);
                });
                return;
            }

            visualsMod.openLayer(`
                <div id="stage-abc-paper">
                    <div id="stage-abc-pages"></div>
                </div>
            `, name || 'ABC', {
                url: url || '',
                kind: 'abc',
                name: name || 'ABC',
                attObj: probe,
                openedFrom: (restoreOpts && restoreOpts.openedFrom) ? restoreOpts.openedFrom : undefined
            });
            visualsMod._mountBodyPager('abc', 'window.prevScorePage', 'window.nextScorePage');
            visualsMod.setActiveDocUrl(url);

            loadAbc.then(abcText => {
                visualsMod._abcSource = abcText;
                visualsMod._layoutAndRenderAbc(abcText, 0, restoreOpts);
            }).catch(err => {
                console.error(err);
                showToast(t('msg_err_generic_retry'), 'error');
            });
        } else {
            visualsMod.showImage(url, name, probe, restoreOpts);
        }
    };

    visualsMod.currentPdfObj = null;
    visualsMod.currentPdfPage = 1;

    visualsMod.showUnsupported = function(url, name) {
        const msg = (typeof t === 'function') ? t('msg_file_cannot_display', 'Δεν μπορεί να εμφανιστεί αυτό το αρχείο') : 'Δεν μπορεί να εμφανιστεί αυτό το αρχείο';
        const dlLabel = (typeof t === 'function') ? t('btn_download_file', 'Λήψη αρχείου') : 'Λήψη αρχείου';
        const safeName = String(name || 'Αρχείο').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        const safeMsg = String(msg).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        const safeDl = String(dlLabel).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        visualsMod.openLayer(`
            <div class="stage-unsupported">
                <i class="fas fa-file-circle-question fa-3x" aria-hidden="true"></i>
                <h3>${safeName}</h3>
                <p>${safeMsg}</p>
                <button type="button" id="btnStageUnsupportedDl" class="btn-secondary">
                    <i class="fas fa-download" aria-hidden="true"></i> <span>${safeDl}</span>
                </button>
            </div>
        `, name || 'File');
        visualsMod.setActiveDocUrl(url);
        const btn = document.getElementById('btnStageUnsupportedDl');
        if (btn) {
            btn.addEventListener('click', () => {
                if (typeof window.downloadAssetLocal === 'function') {
                    window.downloadAssetLocal(url, name);
                } else if (url) {
                    window.open(url, '_blank', 'noopener');
                }
            });
        }
    };

    visualsMod._openPdfWithResolve = function(url, name, attObj, restoreOpts) {
        if (typeof window.beforeOpenAttachmentUrl === 'function' && !window.beforeOpenAttachmentUrl(url, name)) {
            return;
        }
        if (String(url || '').startsWith('local://') && typeof window.soloGetLocalAssetArrayBuffer === 'function') {
            visualsMod._openPdfDocument(url, name, url, attObj, restoreOpts);
            return;
        }
        if (typeof window.resolveAttachmentUrl === 'function') {
            if (typeof FloatingTools !== 'undefined' && typeof FloatingTools._clearAutoLoadTimers === 'function') {
                FloatingTools._clearAutoLoadTimers();
            }
            Promise.resolve(window.resolveAttachmentUrl(url, name, { silent: !!(restoreOpts && restoreOpts.silentRestore) })).then(resolved => {
                if (!resolved) return;
                if (restoreOpts && restoreOpts.targetSongId && typeof currentSongId !== 'undefined' && currentSongId !== restoreOpts.targetSongId) return;
                visualsMod._openPdfDocument(resolved.url, name, url, attObj, restoreOpts);
            });
            return;
        }
        visualsMod._openPdfDocument(url, name, url, attObj, restoreOpts);
    };

    visualsMod.openAttachment = async function(url, name, attObj) {
        const probe = (attObj && typeof attObj === 'object') ? Object.assign({ url, name }, attObj) : { url, name };
        const kind = (typeof window.detectAttachmentKind === 'function')
            ? await window.detectAttachmentKind(probe)
            : ((typeof window.getAttachmentKind === 'function') ? window.getAttachmentKind(probe) : 'unknown');
        if (kind === 'abc') {
            visualsMod.showScore(url, name, probe);
        } else if (kind === 'image') {
            visualsMod.showImage(url, name, probe);
        } else if (kind === 'pdf') {
            visualsMod._openPdfWithResolve(url, name, probe);
        } else {
            visualsMod.showUnsupported(url, name);
        }
    };

    visualsMod.showPdf = function(url, name, attObj) {
        const probe = (attObj && typeof attObj === 'object') ? Object.assign({ url, name }, attObj) : { url, name };
        const syncKind = (typeof window.getAttachmentKind === 'function') ? window.getAttachmentKind(probe) : 'unknown';
        if (syncKind === 'image') { visualsMod.showImage(url, name, probe); return; }
        if (syncKind === 'abc') { visualsMod.showScore(url, name, probe); return; }
        if (syncKind === 'pdf' || typeof window.detectAttachmentKind !== 'function') {
            visualsMod._openPdfWithResolve(url, name, probe);
            return;
        }
        visualsMod.openLayer('<div class="stage-unsupported"><i class="fas fa-spinner fa-spin fa-2x"></i></div>');
        window.detectAttachmentKind(probe).then(resolved => {
            if (resolved === 'image') visualsMod.showImage(url, name, probe);
            else if (resolved === 'abc') visualsMod.showScore(url, name, probe);
            else if (resolved === 'pdf') visualsMod._openPdfWithResolve(url, name, probe);
            else visualsMod.showUnsupported(url, name);
        }).catch(() => visualsMod.showUnsupported(url, name));
    };

    visualsMod._openPdfDocument = function(url, name, activeUrl, attObj, restoreOpts) {
        if (typeof pdfjsLib === 'undefined') {
            if (!(restoreOpts && restoreOpts.silentRestore) && typeof showToast !== 'undefined') {
                showToast(t('msg_pdfjs_not_loaded', 'Η βιβλιοθήκη PDF.js δεν φορτώθηκε.'), 'error');
            }
            return;
        }

        /* Τοπικός worker. Με το CDN, κανένα PDF δεν άνοιγε χωρίς δίκτυο —
           ούτε όταν το cdnjs ήταν απρόσιτο από το δίκτυο του χώρου.
           Η έκδοση ΠΡΕΠΕΙ να ταιριάζει με το libs/pdf.min.js (3.11.174):
           αναντιστοιχία ρίχνει το pdf.js με ασαφές σφάλμα. (07/09/2026) */
        pdfjsLib.GlobalWorkerOptions.workerSrc = 'libs/pdf.worker.min.js';

        const origUrl = activeUrl || url || '';
        const mountPdfLayer = () => {
            const initStep = (restoreOpts && Number(restoreOpts.restoreZoomStep) > 0) ? Number(restoreOpts.restoreZoomStep) : 0;
            zoomStep = initStep;
            const zPct = ZOOM_STEPS[Math.max(0, Math.min(ZOOM_STEPS.length - 1, initStep))];
            const maxW = (zPct === 100) ? '100%' : 'none';
            visualsMod.openLayer(`
                <div id="stage-pdf-container" style="position:relative; width:100%; min-height:100%; display:flex; justify-content:center; align-items:flex-start;">
                    <canvas id="stage-pdf-canvas" style="width:${zPct}%; max-width:${maxW}; height:auto; display:block; border-radius:4px; box-shadow:0 0 30px rgba(0,0,0,0.5);"></canvas>
                </div>
            `, name || 'PDF', {
                url: origUrl,
                kind: 'pdf',
                name: name || 'PDF',
                attObj: (attObj && typeof attObj === 'object') ? attObj : { url: origUrl, name: name || 'PDF', file_type: 'pdf' }
            });
            visualsMod._mountBodyPager('pdf', 'window.prevPdfPage', 'window.nextPdfPage');
            visualsMod.setActiveDocUrl(origUrl);

            const pdfCanvas = document.getElementById('stage-pdf-canvas');
            if (pdfCanvas) {
                attachScorePinchZoom(pdfCanvas);
                function cyclePdfZoom() {
                    applyZoomPct(pdfCanvas, (zoomStep + 1) % ZOOM_STEPS.length);
                }
                pdfCanvas.addEventListener('dblclick', function (e) {
                    if (Date.now() - lastTouchTs < 700) return;
                    e.preventDefault();
                    cyclePdfZoom();
                });
                let pLastTap = 0, pLastX = 0, pLastY = 0, pStartX = 0, pStartY = 0;
                pdfCanvas.addEventListener('touchstart', function (e) {
                    if (e.touches.length !== 1) return;
                    pStartX = e.touches[0].clientX;
                    pStartY = e.touches[0].clientY;
                }, { passive: true });
                pdfCanvas.addEventListener('touchend', function (e) {
                    lastTouchTs = Date.now();
                    if (e.changedTouches.length !== 1) return;
                    const t = e.changedTouches[0];
                    if (Math.hypot(t.clientX - pStartX, t.clientY - pStartY) > 12) { pLastTap = 0; return; }
                    const dt = lastTouchTs - pLastTap;
                    const near = Math.hypot(t.clientX - pLastX, t.clientY - pLastY) < 40;
                    if (dt > 40 && dt < 320 && near) {
                        e.preventDefault();
                        cyclePdfZoom();
                        pLastTap = 0;
                    } else {
                        pLastTap = lastTouchTs;
                        pLastX = t.clientX;
                        pLastY = t.clientY;
                    }
                });
            }
        };

        const pdfPromise = (url && String(url).startsWith('local://') && typeof window.soloGetLocalAssetArrayBuffer === 'function')
            ? window.soloGetLocalAssetArrayBuffer(url).then(buf => pdfjsLib.getDocument({ data: buf }).promise)
            : (url && String(url).startsWith('local://') && typeof window.resolveAttachmentUrl === 'function')
                ? Promise.resolve(window.resolveAttachmentUrl(url, name || 'PDF')).then(r => pdfjsLib.getDocument(r && r.url ? r.url : url).promise)
                : pdfjsLib.getDocument(url).promise;

        if (restoreOpts && restoreOpts.silentRestore) {
            pdfPromise.then(function(pdf) {
                if (restoreOpts.targetSongId && typeof currentSongId !== 'undefined' && currentSongId !== restoreOpts.targetSongId) return;
                mountPdfLayer();
                visualsMod.currentPdfObj = pdf;
                visualsMod.currentPdfPage = Math.max(1, Math.min(pdf.numPages, Number(restoreOpts.restorePage) || 1));
                visualsMod.renderPdfPage(restoreOpts);
            }).catch(function(reason) {
                console.warn('[VisualMemory] Silent PDF restore skipped:', reason);
            });
            return;
        }

        mountPdfLayer();
        pdfPromise.then(function(pdf) {
            visualsMod.currentPdfObj = pdf;
            visualsMod.currentPdfPage = Math.max(1, Math.min(pdf.numPages, (restoreOpts && Number(restoreOpts.restorePage)) || 1));
            visualsMod.renderPdfPage(restoreOpts);
        }).catch(function(reason) {
            console.error(reason);
            if (typeof showToast !== 'undefined') showToast(t('msg_err_pdf_load', 'Σφάλμα φόρτωσης PDF'), 'error');
        });
    };

    visualsMod.renderPdfPage = function(restoreOpts) {
        if (!visualsMod.currentPdfObj) return;
        visualsMod._pdfRenderGen = (visualsMod._pdfRenderGen || 0) + 1;
        const myGen = visualsMod._pdfRenderGen;

        visualsMod.currentPdfObj.getPage(visualsMod.currentPdfPage).then(function(page) {
            if (!visualsMod.currentPdfObj || visualsMod._pdfRenderGen !== myGen) return;
            const dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2);
            const baseScale = (typeof isMobileView === 'function' && isMobileView()) ? 1.5 : 1.8;
            const viewport = page.getViewport({ scale: baseScale * dpr });
            const canvas = document.getElementById('stage-pdf-canvas');
            if (!canvas) return;
            const context = canvas.getContext('2d');

            const runRender = function() {
                if (!visualsMod.currentPdfObj || visualsMod._pdfRenderGen !== myGen) return;
                if (!document.body.contains(canvas)) return;
                canvas.height = viewport.height;
                canvas.width = viewport.width;

                const task = page.render({
                    canvasContext: context,
                    viewport: viewport
                });
                visualsMod._pdfRenderTask = task;
                task.promise.catch(function(err) {
                    if (err && err.name === 'RenderingCancelledException') return;
                    console.warn('[StagePDF] render error:', err);
                }).finally(function() {
                    if (visualsMod._pdfRenderTask === task) visualsMod._pdfRenderTask = null;
                    if (restoreOpts && Number(restoreOpts.restoreScrollTop) > 0 && visualsMod._pdfRenderGen === myGen) {
                        const vc = document.getElementById('visualLayerContent');
                        if (vc) vc.scrollTop = Number(restoreOpts.restoreScrollTop);
                    }
                });

                const info = document.getElementById('pdf-page-info');
                if (info && visualsMod.currentPdfObj) {
                    const cur = visualsMod.currentPdfPage;
                    const total = visualsMod.currentPdfObj.numPages;
                    const isLast = cur >= total;
                    info.classList.toggle('at-exit', isLast);
                    info.innerText = isLast
                        ? `${cur} / ${total} · ${typeof t === 'function' ? t('lbl_pdf_exit_hint', 'Επόμενο ↵ Στίχοι') : 'Επόμενο ↵ Στίχοι'}`
                        : `${cur} / ${total}`;
                }
            };

            if (visualsMod._pdfRenderTask) {
                const prev = visualsMod._pdfRenderTask;
                try { prev.cancel(); } catch (_) {}
                Promise.resolve(prev.promise).catch(function() {}).then(runRender);
            } else {
                runRender();
            }
        });
    };

    visualsMod.nextPdfPage = function() {
        if (!visualsMod.currentPdfObj) return;
        if (visualsMod.currentPdfPage >= visualsMod.currentPdfObj.numPages) {
            visualsMod.closeLayer({ reason: 'pedal' });
            return;
        }
        visualsMod.currentPdfPage++;
        visualsMod.renderPdfPage();
    };

    visualsMod.prevPdfPage = function() {
        if (!visualsMod.currentPdfObj) return;
        if (visualsMod.currentPdfPage <= 1) {
            visualsMod.closeLayer({ reason: 'pedal' });
            return;
        }
        visualsMod.currentPdfPage--;
        visualsMod.renderPdfPage();
    };
    visualsMod.toggleViewMode = function() {
        const s = library.find(x => x.id === currentSongId);
        if (!s) return;
        
        const parentExists = s.parent_id && window.library.find(x => x.id === s.parent_id);
        const isCloneObj = (s.is_clone && parentExists) || !!parentExists;
        const isBandMaster = !!s.group_id && !isCloneObj;

        if (isCloneObj && parentExists) {
            if (typeof window.loadSong === 'function') {
                window.loadSong(s.parent_id, true);
            }
            return;
        }

        if (isBandMaster) {
            const myClone = window.library.find(c => c.parent_id === s.id && c.is_clone && (window.currentUser && c.user_id === window.currentUser.id));
            if (myClone && !showingOriginal) {
                if (typeof window.loadSong === 'function') {
                    window.loadSong(myClone.id);
                }
                return;
            }
        }

        showingOriginal = !showingOriginal;
        visualsMod.renderPlayerWithOverrides(s);
        
        if (showingOriginal) {
            showToast(t('msg_view_band_original', "View: Band Original"), "info");
            document.body.classList.add('viewing-original');
        } else {
            showToast(t('msg_view_my_settings', "View: My Settings"), "info");
            document.body.classList.remove('viewing-original');
        }
    };

    visualsMod.renderPlayerWithOverrides = function(s) {
        if (!s) return;

        if (showingOriginal) {
            if (typeof state !== 'undefined') {
                state.t = 0; 
                state.c = 0;
            }
        } 
        else {
            if (typeof state !== 'undefined') {
                state.t = parseInt(s.personal_transpose, 10) || 0;
                state.c = parseInt(s.personal_capo, 10) || 0;
            }
        }

        if (typeof renderPlayer === 'function') renderPlayer(s);
        
        visualsMod.updateToggleButton(s);
    };

    visualsMod.updateToggleButton = function(s) {
        const btn = document.getElementById('btnToggleView');
        if (!btn) return;

        btn.style.display = 'none'; 

        const parentExists = s.parent_id && window.library.find(x => x.id === s.parent_id);
        const isCloneObj = (s.is_clone && parentExists) || !!parentExists;
        const isBandMaster = !!s.group_id && !isCloneObj;

        const showBadge = () => {
            btn.style.display = 'inline-flex';
            btn.style.cssText = [
                'display:inline-flex',
                'align-items:center',
                'gap:5px',
                'padding:3px 10px',
                'border-radius:12px',
                'font-size:0.78rem',
                'font-weight:600',
                'letter-spacing:0.4px',
                'border:1px solid var(--border-color, rgba(255,255,255,0.15))',
                'background:rgba(255,255,255,0.07)',
                'color:var(--text-muted, rgba(255,255,255,0.5))',
                'cursor:pointer',
                'pointer-events:auto',
                'user-select:none',
            ].join(';');

            const isPersonal = (typeof currentGroupId === 'undefined' || currentGroupId === 'personal');

            if (isCloneObj) {
                if (isPersonal) {
                    btn.innerHTML = `<i class="fas fa-star" style="font-size:0.7rem"></i> ${t('lbl_master_version', 'Master')}`;
                } else {
                    btn.innerHTML = `<i class="fas fa-users" style="font-size:0.7rem"></i> ${t('lbl_band_version', 'Band Version')}`;
                }
            } else {
                const myClone = window.library.find(c => c.parent_id === s.id && c.is_clone && (window.currentUser && c.user_id === window.currentUser.id));
                if (myClone) {
                    btn.innerHTML = `<i class="fas fa-user" style="font-size:0.7rem"></i> ${t('lbl_my_version', 'My Version')}`;
                } else {
                    btn.innerHTML = `<i class="fas fa-user" style="font-size:0.7rem"></i> ${t('lbl_my_settings', 'My Settings')}`;
                }
            }
        };

        if (isBandMaster) {
            const hasOverrides = s.has_override || (s.personal_notes && s.personal_notes.trim() !== "") || (s.personal_transpose && s.personal_transpose !== 0) || (s.personal_capo && s.personal_capo !== 0);
            const myClone = window.library.find(c => c.parent_id === s.id && c.is_clone && (window.currentUser && c.user_id === window.currentUser.id));
            if (hasOverrides || showingOriginal || myClone) {
                showBadge();
            }
            return;
        }

        if (isCloneObj && parentExists) {
            showBadge();
            return;
        }
    };

    visualsMod.renderStickyNotes = function(s) {
        const stickyArea = document.getElementById('stickyNotesArea'); 
        if (!stickyArea) return;

        const condText = document.getElementById('conductorNoteText'); 
        const persText = document.getElementById('personalNoteText');
        const personalNotesMap = JSON.parse(localStorage.getItem('mnotes_personal_notes') || '{}'); 
        const myNote = personalNotesMap[s.id] || "";
        
        stickyArea.style.cssText = "display:none; position:absolute; top:70px; left:15px; right:15px; background:#fff9c4; color:#000; border:1px solid #fbc02d; padding:15px; border-radius:4px; z-index:100; box-shadow:0 10px 25px rgba(0,0,0,0.5); cursor:pointer;";
        stickyArea.title = t('title_click_close_note', "Πατήστε πάνω στη σημείωση για να κλείσει");
        stickyArea.onclick = visualsMod.toggleStickyNotes; 
        
        if (s.conductorNotes) { 
            if (condText) {
                condText.style.display = 'block'; 
                condText.innerHTML = `<b style="color:#c62828;"><i class="fas fa-bullhorn"></i> ${t('lbl_maestro', 'Band Notes:')}</b><br><span style="color:#111; white-space:pre-wrap; font-size:0.95rem;">${s.conductorNotes}</span>`; 
            }
        } else { 
            if (condText) condText.style.display = 'none'; 
        }
        
        if (myNote) { 
            if (persText) {
                persText.style.display = 'block'; 
                persText.style.marginTop = s.conductorNotes ? "12px" : "0"; 
                persText.innerHTML = `<b style="color:#1565c0;"><i class="fas fa-user-edit"></i> ${t('lbl_me', 'My Notes:')}</b><br><span style="color:#111; white-space:pre-wrap; font-size:0.95rem;">${myNote}</span>`; 
            }
        } else { 
            if (persText) persText.style.display = 'none'; 
        }
    };

    visualsMod.toggleStickyNotes = function() { 
        const area = document.getElementById('stickyNotesArea'); 
        if (area) { 
            area.style.display = (area.style.display === 'none' || area.style.display === '') ? 'block' : 'none'; 
        } 
    };

    visualsMod.cycleIntroSize = function() {
        window.introSizeLevel = (window.introSizeLevel + 1) % 3;
        localStorage.setItem('mnotes_intro_size', window.introSizeLevel);
        if (typeof currentSongId !== 'undefined' && currentSongId) {
            var s = library.find(x => x.id === currentSongId);
            if (s && typeof renderPlayer === 'function') {
                renderPlayer(s);
            }
        }
    };

    // --- Aliases ---
    window.openVisualLayer = visualsMod.openLayer;
    window.closeVisualLayer = visualsMod.closeLayer;
    window.toggleScoreHalfMode = visualsMod.toggleHalfMode;
    window.showImageInLayer = visualsMod.showImage;
    window.showScoreInLayer = visualsMod.showScore;
    window.nextScorePage = visualsMod.nextScorePage;
    window.prevScorePage = visualsMod.prevScorePage;
    window.showPdfInLayer = visualsMod.showPdf;
    window.showUnsupportedInLayer = visualsMod.showUnsupported;
    window.openVisualAttachment = visualsMod.openAttachment;
    window.nextPdfPage = visualsMod.nextPdfPage;
    window.prevPdfPage = visualsMod.prevPdfPage;
    window.toggleViewMode = visualsMod.toggleViewMode;
    window.renderPlayerWithOverrides = visualsMod.renderPlayerWithOverrides;
    window.updateToggleButton = visualsMod.updateToggleButton;
    window.renderStickyNotes = visualsMod.renderStickyNotes;
    window.toggleStickyNotes = visualsMod.toggleStickyNotes;
    window.cycleIntroSize = visualsMod.cycleIntroSize;

})(window.mNotes.ui.visuals);
