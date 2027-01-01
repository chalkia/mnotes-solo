/**
 * mNotes UI Utilities & Gestures Module
 */

window.mNotes = window.mNotes || {};
window.mNotes.ui = window.mNotes.ui || {};
window.mNotes.ui.utils = window.mNotes.ui.utils || {};

(function(utilsMod) {

    // --- Wake Lock ---
    utilsMod.requestWakeLock = async function() {
        if (!('wakeLock' in navigator)) return;
        
        // Αν ο χρήστης δεν θέλει wake lock, το απελευθερώνουμε αν υπάρχει
        if (typeof userSettings !== 'undefined' && !userSettings.wakeLock) {
            if (wakeLock !== null) utilsMod.releaseWakeLock();
            return;
        }

        // Αν υπάρχει ήδη, δεν κάνουμε τίποτα
        if (wakeLock !== null) return;

        try {
            wakeLock = await navigator.wakeLock.request('screen');
            console.log('💡 [Wake Lock] Active.');
            
            wakeLock.addEventListener('release', () => {
                console.log('💡 [Wake Lock] Released.');
            });
        } catch (err) {
            console.error(`💡 [Wake Lock] Failed: ${err.name}, ${err.message}`);
        }
    };

    utilsMod.releaseWakeLock = function() {
        if (wakeLock !== null) {
            wakeLock.release().then(() => { 
                wakeLock = null; 
                console.log('💡 [Wake Lock] Released manually.');
            });
        }
    };

    // --- Resizers & Persistent Desktop Column Widths ---
    const LAYOUT_WIDTHS_KEY = 'mnotes_layout_widths_v1';
    const LAYOUT_NAV_MIN = 260;
    const LAYOUT_NAV_MAX = 560;
    const LAYOUT_TOOLS_MIN = 280;
    const LAYOUT_TOOLS_MAX = 520;
    const LAYOUT_STAGE_MIN = 480;
    const LAYOUT_RESIZER_TOTAL = 14;
    const LAYOUT_KB_STEP = 16;

    function getDefaultNavWidth() {
        const isSolo = (typeof window.currentEdition === 'function' ? window.currentEdition() === 'solo' : window.MNOTES_EDITION === 'solo');
        const hasBands = (!isSolo && typeof myGroups !== 'undefined' && Array.isArray(myGroups) && myGroups.length >= 1);
        return hasBands ? 404 : 300;
    }

    function readStoredLayoutWidths() {
        try {
            const raw = localStorage.getItem(LAYOUT_WIDTHS_KEY);
            if (!raw) return {};
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== 'object') return {};
            const out = {};
            if (typeof parsed.nav === 'number' && Number.isFinite(parsed.nav)) out.nav = Math.round(parsed.nav);
            if (typeof parsed.tools === 'number' && Number.isFinite(parsed.tools)) out.tools = Math.round(parsed.tools);
            return out;
        } catch (e) {
            return {};
        }
    }

    function writeStoredLayoutWidths(obj) {
        try {
            const clean = {};
            if (obj && typeof obj.nav === 'number' && Number.isFinite(obj.nav)) clean.nav = Math.round(obj.nav);
            if (obj && typeof obj.tools === 'number' && Number.isFinite(obj.tools)) clean.tools = Math.round(obj.tools);
            if (typeof clean.nav !== 'number' && typeof clean.tools !== 'number') {
                localStorage.removeItem(LAYOUT_WIDTHS_KEY);
            } else if (typeof safeSetLocal === 'function') {
                safeSetLocal(LAYOUT_WIDTHS_KEY, JSON.stringify(clean));
            } else {
                localStorage.setItem(LAYOUT_WIDTHS_KEY, JSON.stringify(clean));
            }
        } catch (e) {}
    }

    utilsMod.computeClampedLayoutWidths = function(rawNav, rawTools, viewportWidth, priorityCol) {
        const vw = (typeof viewportWidth === 'number' && viewportWidth > 0) ? viewportWidth : window.innerWidth;
        let nav = Math.max(LAYOUT_NAV_MIN, Math.min(LAYOUT_NAV_MAX, Math.round(rawNav)));
        let tools = Math.max(LAYOUT_TOOLS_MIN, Math.min(LAYOUT_TOOLS_MAX, Math.round(rawTools)));
        const budget = Math.max(0, Math.floor(vw - LAYOUT_RESIZER_TOTAL - LAYOUT_STAGE_MIN));

        if (nav + tools > budget) {
            if (priorityCol === 'nav') {
                tools = Math.max(LAYOUT_TOOLS_MIN, Math.min(tools, budget - nav));
                if (nav + tools > budget) {
                    nav = Math.max(LAYOUT_NAV_MIN, Math.min(nav, budget - tools));
                }
            } else if (priorityCol === 'tools') {
                nav = Math.max(LAYOUT_NAV_MIN, Math.min(nav, budget - tools));
                if (nav + tools > budget) {
                    tools = Math.max(LAYOUT_TOOLS_MIN, Math.min(tools, budget - nav));
                }
            } else {
                const excess = (nav + tools) - budget;
                const slackNav = Math.max(0, nav - LAYOUT_NAV_MIN);
                const slackTools = Math.max(0, tools - LAYOUT_TOOLS_MIN);
                const totalSlack = slackNav + slackTools;
                if (totalSlack >= excess && totalSlack > 0) {
                    const dropNav = Math.round(excess * (slackNav / totalSlack));
                    nav -= dropNav;
                    tools -= (excess - dropNav);
                } else {
                    nav = LAYOUT_NAV_MIN;
                    tools = LAYOUT_TOOLS_MIN;
                }
            }
            if (nav + tools > budget && (nav + tools) > 0) {
                const ratio = budget / (nav + tools);
                nav = Math.floor(nav * ratio);
                tools = Math.max(0, budget - nav);
            }
        }
        return { nav, tools };
    };

    function syncResizerAria(nav, tools) {
        const left = document.getElementById('dragMeLeft');
        const right = document.getElementById('dragMeRight');
        if (left) {
            left.setAttribute('aria-valuemin', String(LAYOUT_NAV_MIN));
            left.setAttribute('aria-valuemax', String(LAYOUT_NAV_MAX));
            left.setAttribute('aria-valuenow', String(nav));
        }
        if (right) {
            right.setAttribute('aria-valuemin', String(LAYOUT_TOOLS_MIN));
            right.setAttribute('aria-valuemax', String(LAYOUT_TOOLS_MAX));
            right.setAttribute('aria-valuenow', String(tools));
        }
    }

    utilsMod.applySavedLayoutWidths = function(overrideNav, overrideTools, priorityCol) {
        const stored = readStoredLayoutWidths();
        const defNav = getDefaultNavWidth();
        const rawNav = (typeof overrideNav === 'number' && Number.isFinite(overrideNav))
            ? overrideNav
            : (typeof stored.nav === 'number' ? stored.nav : defNav);
        const rawTools = (typeof overrideTools === 'number' && Number.isFinite(overrideTools))
            ? overrideTools
            : (typeof stored.tools === 'number' ? stored.tools : 300);

        const clamped = utilsMod.computeClampedLayoutWidths(rawNav, rawTools, window.innerWidth, priorityCol || null);
        document.documentElement.style.setProperty('--nav-width', clamped.nav + 'px');
        document.documentElement.style.setProperty('--tools-width', clamped.tools + 'px');
        syncResizerAria(clamped.nav, clamped.tools);
        if (typeof FloatingTools !== 'undefined' && typeof FloatingTools.clampAllToViewport === 'function') {
            FloatingTools.clampAllToViewport();
        }
        return clamped;
    };

    utilsMod.resetLayoutWidths = function() {
        writeStoredLayoutWidths({});
        const res = utilsMod.applySavedLayoutWidths(getDefaultNavWidth(), 300, null);
        if (typeof showToast === 'function' && typeof t === 'function') {
            showToast(t('msg_column_widths_reset', 'Το πλάτος των στηλών επανήλθε στην προεπιλογή.'), 'info');
        }
        return res;
    };

    utilsMod.initResizers = function() {
        const d = document;
        const leftResizer = d.getElementById('dragMeLeft');
        const rightResizer = d.getElementById('dragMeRight');

        utilsMod.applySavedLayoutWidths();

        let lastAppliedNav = null;
        let lastAppliedTools = null;
        let dragStartX = 0;
        let dragStartW = 0;

        function finishDrag(saveCol, activeEl) {
            if (activeEl) activeEl.classList.remove('is-resizing');
            d.body.style.userSelect = '';
            d.body.style.cursor = '';
            const stored = readStoredLayoutWidths();
            if (saveCol === 'nav' && typeof lastAppliedNav === 'number') {
                stored.nav = lastAppliedNav;
                writeStoredLayoutWidths(stored);
            } else if (saveCol === 'tools' && typeof lastAppliedTools === 'number') {
                stored.tools = lastAppliedTools;
                writeStoredLayoutWidths(stored);
            }
            lastAppliedNav = null;
            lastAppliedTools = null;
        }

        function onMouseMoveLeft(e) {
            const res = utilsMod.applySavedLayoutWidths(dragStartW + (e.clientX - dragStartX), undefined, 'nav');
            lastAppliedNav = res.nav;
        }

        function onMouseMoveRight(e) {
            const res = utilsMod.applySavedLayoutWidths(undefined, dragStartW + (dragStartX - e.clientX), 'tools');
            lastAppliedTools = res.tools;
        }

        function onMouseUpLeft() {
            d.removeEventListener('mousemove', onMouseMoveLeft);
            d.removeEventListener('mouseup', onMouseUpLeft);
            finishDrag('nav', leftResizer);
        }

        function onMouseUpRight() {
            d.removeEventListener('mousemove', onMouseMoveRight);
            d.removeEventListener('mouseup', onMouseUpRight);
            finishDrag('tools', rightResizer);
        }

        if (leftResizer && !leftResizer._resizerBound) {
            leftResizer._resizerBound = true;
            leftResizer.addEventListener('mousedown', (e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                dragStartX = e.clientX;
                dragStartW = parseInt(getComputedStyle(d.documentElement).getPropertyValue('--nav-width'), 10) || getDefaultNavWidth();
                leftResizer.classList.add('is-resizing');
                d.body.style.userSelect = 'none';
                d.body.style.cursor = 'col-resize';
                d.addEventListener('mousemove', onMouseMoveLeft);
                d.addEventListener('mouseup', onMouseUpLeft);
            });
            leftResizer.addEventListener('dblclick', (e) => {
                e.preventDefault();
                const stored = readStoredLayoutWidths();
                delete stored.nav;
                writeStoredLayoutWidths(stored);
                utilsMod.applySavedLayoutWidths(getDefaultNavWidth(), undefined, null);
            });
            leftResizer.addEventListener('keydown', (e) => {
                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                e.preventDefault();
                const cur = parseInt(getComputedStyle(d.documentElement).getPropertyValue('--nav-width'), 10) || getDefaultNavWidth();
                const delta = e.key === 'ArrowRight' ? LAYOUT_KB_STEP : -LAYOUT_KB_STEP;
                const res = utilsMod.applySavedLayoutWidths(cur + delta, undefined, 'nav');
                const stored = readStoredLayoutWidths();
                stored.nav = res.nav;
                writeStoredLayoutWidths(stored);
            });
        }

        if (rightResizer && !rightResizer._resizerBound) {
            rightResizer._resizerBound = true;
            rightResizer.addEventListener('mousedown', (e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                dragStartX = e.clientX;
                dragStartW = parseInt(getComputedStyle(d.documentElement).getPropertyValue('--tools-width'), 10) || 300;
                rightResizer.classList.add('is-resizing');
                d.body.style.userSelect = 'none';
                d.body.style.cursor = 'col-resize';
                d.addEventListener('mousemove', onMouseMoveRight);
                d.addEventListener('mouseup', onMouseUpRight);
            });
            rightResizer.addEventListener('dblclick', (e) => {
                e.preventDefault();
                const stored = readStoredLayoutWidths();
                delete stored.tools;
                writeStoredLayoutWidths(stored);
                utilsMod.applySavedLayoutWidths(undefined, 300, null);
            });
            rightResizer.addEventListener('keydown', (e) => {
                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                e.preventDefault();
                const cur = parseInt(getComputedStyle(d.documentElement).getPropertyValue('--tools-width'), 10) || 300;
                const delta = e.key === 'ArrowLeft' ? LAYOUT_KB_STEP : -LAYOUT_KB_STEP;
                const res = utilsMod.applySavedLayoutWidths(undefined, cur + delta, 'tools');
                const stored = readStoredLayoutWidths();
                stored.tools = res.tools;
                writeStoredLayoutWidths(stored);
            });
        }

        if (!window._layoutResizeBound) {
            window._layoutResizeBound = true;
            window.addEventListener('resize', () => {
                utilsMod.applySavedLayoutWidths();
            });
        }
    };

    // --- Gestures ---
    utilsMod.setupGestures = function() { 
        var startDist = 0; 
        var startSize = 1.3; 
        
        document.addEventListener('touchstart', function(e) { 
            if(e.touches.length === 2 && e.target.closest('.col-stage')) { 
                startDist = Math.hypot(e.touches[0].pageX - e.touches[1].pageX, e.touches[0].pageY - e.touches[1].pageY); 
                var val = getComputedStyle(document.documentElement).getPropertyValue('--lyric-size').trim(); 
                startSize = parseFloat(val) || 1.3; 
            }
        }, {passive: false}); 
        
        document.addEventListener('touchmove', function(e) { 
            if(e.touches.length === 2 && e.target.closest('.col-stage')) { 
                e.preventDefault(); 
                var dist = Math.hypot(e.touches[0].pageX - e.touches[1].pageX, e.touches[0].pageY - e.touches[1].pageY); 
                if(startDist > 0) { 
                    var scale = dist / startDist; 
                    var newSize = startSize * scale; 
                    if(newSize < 0.8) newSize = 0.8; 
                    if(newSize > 3.0) newSize = 3.0; 
                    document.documentElement.style.setProperty('--lyric-size', newSize + "rem"); 
                }
            }
        }, {passive: false});

        document.addEventListener('touchend', function(e) {
            if(e.touches.length < 2) {
                startDist = 0;
                if (typeof applyScrollBtnVisibility === 'function') applyScrollBtnVisibility();
            }
        });
    };

    // --- Navigation & Drawer ---
    utilsMod.switchMobileTab = function(tabName) {
        const viewMap = {
            'library': 'sidebar',        
            'stage': 'mainZone',         
            'tools': 'rhythmTools'       
        };

        ['sidebar', 'mainZone', 'rhythmTools'].forEach(id => { 
            const el = document.getElementById(id); 
            if (el) el.classList.remove('mobile-view-active'); 
        });
        
        const targetId = viewMap[tabName]; 
        const targetEl = document.getElementById(targetId);
        
        if (targetEl) targetEl.classList.add('mobile-view-active');
        if (tabName === 'tools' && typeof window.fitToolsSections === 'function') {
            window.fitToolsSections();
        }
        
        const btns = document.querySelectorAll('.tab-btn-mob'); 
        btns.forEach(b => b.classList.remove('active'));
        if (tabName === 'library' && btns[0]) btns[0].classList.add('active');
        if (tabName === 'stage' && btns[1]) btns[1].classList.add('active');
        if (tabName === 'tools' && btns[2]) btns[2].classList.add('active');

        document.querySelectorAll('#rightDrawer .acc-group').forEach(grp => {
            grp.classList.toggle('is-current-view', grp.dataset.sec === tabName);
        });

        const editorViewEl = document.getElementById('view-editor');
        const isEditorOpen = !!(editorViewEl && editorViewEl.classList.contains('active-view'));
        document.querySelectorAll('.floating-window').forEach(fw => {
            const hiddenByLayer = !!window.isVisualLayerOpen || fw.dataset.hiddenByVisualLayer === '1';
            const shouldShow = (tabName === 'stage') && !isEditorOpen && !hiddenByLayer;
            fw.style.display = shouldShow ? 'flex' : 'none';
            if (shouldShow && !fw.classList.contains('is-minimized') && typeof FloatingTools !== 'undefined' && typeof FloatingTools.refreshContent === 'function') {
                FloatingTools.refreshContent(fw.id);
            }
        });

        const svl = document.getElementById('stageVisualLayer');
        if (svl && window.isVisualLayerOpen) { 
            svl.style.display = (tabName === 'stage') ? 'flex' : 'none';
        }
    };

    // --- Draggable Drawer Handle & Navigation Drawer ---
    utilsMod.justDraggedHandle = false;
    utilsMod.isDraggingHandle = false;

    function clampHandleTopAbovePlay(targetTop, handleH, edge, winH) {
        const minTop = 48;
        let maxTop = Math.max(minTop, winH - handleH - 65);
        if (edge === 'right') {
            const playBtn = document.getElementById('stagePlayBtn');
            const playR = playBtn ? playBtn.getBoundingClientRect() : null;
            if (playR && playR.height > 0 && playR.top > minTop) {
                maxTop = Math.min(maxTop, Math.max(minTop, Math.floor(playR.top - handleH - 8)));
            } else {
                maxTop = Math.min(maxTop, Math.max(minTop, winH - handleH - 72));
            }
        }
        return Math.min(maxTop, Math.max(minTop, targetTop));
    }

    utilsMod.applyDrawerHandlePos = function(pos) {
        const handle = document.getElementById('drawerHandle');
        if (!handle) return;
        const winH = window.innerHeight || 600;
        const handleH = handle.offsetHeight || 44;
        if (!pos || typeof pos !== 'object') {
            const defaultTop = clampHandleTopAbovePlay(winH - 130 - handleH, handleH, 'right', winH);
            document.body.classList.remove('drawer-left');
            handle.style.top = defaultTop + 'px';
            handle.style.bottom = 'auto';
            handle.style.transform = 'none';
            return;
        }
        const edge = pos.edge === 'left' ? 'left' : 'right';
        const yRatio = (typeof pos.y === 'number' && !isNaN(pos.y)) ? pos.y : 0.72;

        if (edge === 'left') {
            document.body.classList.add('drawer-left');
        } else {
            document.body.classList.remove('drawer-left');
        }

        const rawTop = Math.round(yRatio * winH - handleH / 2);
        const targetTop = clampHandleTopAbovePlay(rawTop, handleH, edge, winH);

        handle.style.top = targetTop + 'px';
        handle.style.bottom = 'auto';
        handle.style.transform = 'none';
    };

    utilsMod.setupDraggableHandle = function() {
        const handle = document.getElementById('drawerHandle');
        if (!handle) return;

        let isDragging = false;
        let startX = 0;
        let startY = 0;
        let startTop = 0;
        let currentYRatio = 0.5;
        let currentEdge = 'right';
        let activePointerId = null;
        let holdTimer = null;

        function clearHold() {
            if (holdTimer) {
                clearTimeout(holdTimer);
                holdTimer = null;
            }
        }

        handle.addEventListener('pointerdown', function(e) {
            if (e.button !== 0 && e.pointerType === 'mouse') return;

            activePointerId = e.pointerId;
            try {
                handle.setPointerCapture(e.pointerId);
            } catch(err) { /* ignore */ }

            isDragging = false;
            utilsMod.isDraggingHandle = false;
            startX = e.clientX;
            startY = e.clientY;
            startTop = handle.getBoundingClientRect().top;

            clearHold();
            holdTimer = setTimeout(function() {
                if (activePointerId !== null && !isDragging) {
                    isDragging = true;
                    utilsMod.isDraggingHandle = true;
                    handle.classList.add('dragging');
                    if (typeof navigator.vibrate === 'function') {
                        try { navigator.vibrate(20); } catch(err) { /* ignore */ }
                    }
                }
            }, 300);
        });

        handle.addEventListener('pointermove', function(e) {
            if (activePointerId === null || e.pointerId !== activePointerId) return;

            const dx = e.clientX - startX;
            const dy = e.clientY - startY;
            const dist = Math.hypot(dx, dy);

            if (!isDragging) {
                if (dist > 6) {
                    clearHold();
                    isDragging = true;
                    utilsMod.isDraggingHandle = true;
                    handle.classList.add('dragging');
                    if (typeof navigator.vibrate === 'function') {
                        try { navigator.vibrate(20); } catch(err) { /* ignore */ }
                    }
                } else {
                    return;
                }
            }

            e.preventDefault();

            const winW = window.innerWidth || 360;
            const winH = window.innerHeight || 600;
            const handleH = handle.offsetHeight || 44;
            currentEdge = (e.clientX < winW / 2) ? 'left' : 'right';
            const newTop = clampHandleTopAbovePlay(startTop + dy, handleH, currentEdge, winH);

            handle.style.top = newTop + 'px';
            handle.style.bottom = 'auto';
            handle.style.transform = 'none';
            currentYRatio = (newTop + handleH / 2) / winH;

            if (currentEdge === 'left') {
                document.body.classList.add('drawer-left');
            } else {
                document.body.classList.remove('drawer-left');
            }
        });

        function endDrag(e) {
            clearHold();

            if (activePointerId !== null && e.pointerId === activePointerId) {
                try {
                    handle.releasePointerCapture(activePointerId);
                } catch(err) { /* ignore */ }
                activePointerId = null;
            }

            if (isDragging) {
                isDragging = false;
                utilsMod.justDraggedHandle = true;
                setTimeout(function() {
                    utilsMod.justDraggedHandle = false;
                    utilsMod.isDraggingHandle = false;
                }, 150);

                handle.classList.remove('dragging');

                if (typeof userSettings !== 'undefined') {
                    userSettings.drawerHandlePos = { edge: currentEdge, y: currentYRatio };
                    safeSetLocal('mnotes_settings', JSON.stringify(userSettings));
                }
                utilsMod.applyDrawerHandlePos({ edge: currentEdge, y: currentYRatio });
            }
        }

        handle.addEventListener('pointerup', endDrag);
        handle.addEventListener('pointercancel', endDrag);
    };

    utilsMod.getCurrentMobileSection = function() {
        if (document.getElementById('rhythmTools')?.classList.contains('mobile-view-active')) return 'tools';
        if (document.getElementById('sidebar')?.classList.contains('mobile-view-active')) return 'library';
        return 'stage';
    };

    utilsMod.setDrawerAccordionOpen = function(secName, expand) {
        const groups = Array.from(document.querySelectorAll('#rightDrawer .acc-group'));
        groups.forEach(grp => {
            const isTarget = grp.dataset.sec === secName;
            const shouldOpen = isTarget ? !!expand : false;
            grp.classList.toggle('is-expanded', shouldOpen);
            const tBtn = grp.querySelector('.acc-toggle-btn');
            if (tBtn) tBtn.setAttribute('aria-expanded', shouldOpen ? 'true' : 'false');
        });
    };

    utilsMod.syncDrawerAccordionToCurrentView = function(explicitSec) {
        const cur = explicitSec || utilsMod.getCurrentMobileSection();
        document.querySelectorAll('#rightDrawer .acc-group').forEach(grp => {
            grp.classList.toggle('is-current-view', grp.dataset.sec === cur);
        });
        utilsMod.setDrawerAccordionOpen(cur, true);
    };

    utilsMod.toggleDrawerAccordion = function(secName) {
        const grp = document.querySelector(`#rightDrawer .acc-group[data-sec="${secName}"]`);
        if (!grp) return;
        const willOpen = !grp.classList.contains('is-expanded');
        utilsMod.setDrawerAccordionOpen(secName, willOpen);
    };

    utilsMod.switchDrawerSectionNav = function(secName) {
        if (!isMobileView()) return;
        if (secName === 'stage' && typeof window.ensureStageNotEmpty === 'function') {
            window.ensureStageNotEmpty();
        }
        utilsMod.switchMobileTab(secName);
        utilsMod.syncDrawerAccordionToCurrentView(secName);
        if (typeof window.syncDrawerControlsState === 'function') window.syncDrawerControlsState();
    };

    utilsMod.closeRightDrawer = function() {
        const d = document.getElementById('rightDrawer');
        const bd = document.getElementById('drawerBackdrop');
        const wasOpen = !!(d && d.classList.contains('open'));
        if (d) d.classList.remove('open');
        if (bd) bd.classList.remove('is-open');
        document.removeEventListener('click', utilsMod.closeDrawerOutside);
        if (wasOpen && window.mNotes?.ui?.assets?.stopActiveRecordingAndTeardown) {
            window.mNotes.ui.assets.stopActiveRecordingAndTeardown(false);
        }
    };

    utilsMod.closeRightDrawerIfOpen = function() {
        utilsMod.closeRightDrawer();
    };

    utilsMod.openTunerBigFromDrawer = function() {
        utilsMod.closeRightDrawerIfOpen();
        if (window.ChromaticTuner && typeof window.ChromaticTuner.openBigViewAndStart === 'function') {
            window.ChromaticTuner.openBigViewAndStart();
        }
    };

    utilsMod.toggleRightDrawer = function(forceState) {
        if (typeof forceState !== 'boolean' && (utilsMod.isDraggingHandle || utilsMod.justDraggedHandle)) return;
        const d = document.getElementById('rightDrawer'); if(!d) return;
        const bd = document.getElementById('drawerBackdrop');
        if (forceState === false) {
            utilsMod.closeRightDrawer();
            return;
        }
        const isOpen = d.classList.contains('open');
        const targetOpen = (typeof forceState === 'boolean') ? forceState : !isOpen;
        if (targetOpen === isOpen) return;

        if (!targetOpen) {
            utilsMod.closeRightDrawer();
        } else {
            utilsMod.syncDrawerAccordionToCurrentView();
            if (typeof window.syncDrawerControlsState === 'function') window.syncDrawerControlsState();
            d.classList.add('open');
            if (bd) bd.classList.add('is-open');
            setTimeout(() => { document.addEventListener('click', utilsMod.closeDrawerOutside); }, 100);
            utilsMod.setupDrawerListeners(d);
        }
    };

    utilsMod.closeDrawerOutside = function(e) {
        const d = document.getElementById('rightDrawer'); const h = document.getElementById('drawerHandle');
        if (d && d.classList.contains('open') && !d.contains(e.target) && (!h || !h.contains(e.target))) { utilsMod.toggleRightDrawer(false); }
    };

    utilsMod.setupDrawerListeners = function(drawer) {
        let touchStartX = 0; let touchStartY = 0;
        drawer.ontouchstart = (e) => {  touchStartX = e.changedTouches[0].screenX; touchStartY = e.changedTouches[0].screenY; };
        drawer.ontouchend = (e) => {
            let touchEndX = e.changedTouches[0].screenX; let touchEndY = e.changedTouches[0].screenY;
            const diffX = touchEndX - touchStartX; const diffY = touchEndY - touchStartY;
            const isLeft = document.body.classList.contains('drawer-left');
            if (Math.abs(diffX) > Math.abs(diffY)) {
                if (isLeft && diffX < -50) {
                    utilsMod.toggleRightDrawer(false);
                } else if (!isLeft && diffX > 50) {
                    utilsMod.toggleRightDrawer(false);
                }
            }
        };
    };

    utilsMod.switchDrawerTab = function(tabName) {
        if (!isMobileView()) return;
        if (tabName === 'stage' && typeof window.ensureStageNotEmpty === 'function') {
            window.ensureStageNotEmpty();
        }
        utilsMod.switchMobileTab(tabName);
        utilsMod.syncDrawerAccordionToCurrentView(tabName);
        utilsMod.toggleRightDrawer(false);
    };

    // --- AutoScroll & Bluetooth ---
    utilsMod.scrollTimer = null;
    utilsMod.scrollBtnTimeout = null;
    utilsMod.scrollStartTimeout = null;
    utilsMod.scrollCountdownTimer = null;
    utilsMod.scrollPaused = false;
    utilsMod.scrollAccumulator = 0;
    utilsMod.scrollLastFrame = 0;
    utilsMod.playStartTime = null;
    utilsMod.playStartSongId = null;

    function clearPlayStartTiming() {
        utilsMod.playStartTime = null;
        utilsMod.playStartSongId = null;
    }

    function setPlayStartTiming(songId) {
        utilsMod.playStartTime = performance.now();
        utilsMod.playStartSongId = (songId !== undefined && songId !== null && songId !== '')
            ? String(songId)
            : null;
    }

    function getCurrentSongObj() {
        if (typeof currentSongId === 'undefined' || !currentSongId || typeof library === 'undefined') return null;
        return library.find(x => x.id === currentSongId) || null;
    }

    function updateCountdownBadge(secRemaining) {
        let badge = document.getElementById('scrollCountdownBadge');
        const inPlay = document.body.classList.contains('play-mode') || window.isPlayModeActive;
        if (secRemaining === null || secRemaining <= 0 || inPlay) {
            if (badge) badge.remove();
            return;
        }
        if (!badge) {
            const titleEl = document.getElementById('mainAppTitle');
            if (!titleEl) return;
            badge = document.createElement('span');
            badge.id = 'scrollCountdownBadge';
            badge.className = 'scroll-countdown-badge';
            titleEl.appendChild(badge);
        }
        badge.textContent = `⏳ ${Math.ceil(secRemaining)}s`;
    }

    const TIMING_STORAGE_KEY = 'mnotes_song_timing';

    function loadAllSongTimings() {
        try {
            return JSON.parse(localStorage.getItem(TIMING_STORAGE_KEY) || '{}') || {};
        } catch (_) {
            return {};
        }
    }

    function saveAllSongTimings(map) {
        try {
            const out = (map && typeof map === 'object') ? { ...map } : {};
            const validIds = (typeof window.getKnownValidSongIds === 'function') ? window.getKnownValidSongIds() : null;
            if (validIds instanceof Set && validIds.size > 0) {
                Object.keys(out).forEach(id => {
                    if (!validIds.has(String(id))) delete out[id];
                });
            }
            safeSetLocal(TIMING_STORAGE_KEY, JSON.stringify(out));
            return out;
        } catch (_) {}
        return map || {};
    }

    function syncLearnedTimingToAccount(allTimings) {
        if (typeof window.recordAndSyncAccountPrefs !== 'function' || typeof AccountPrefs === 'undefined') return;
        const validIds = (typeof window.getKnownValidSongIds === 'function') ? window.getKnownValidSongIds() : null;
        const accountMap = AccountPrefs.normalizeSongTimingMap(allTimings, validIds);
        window.recordAndSyncAccountPrefs({ songTiming: accountMap });
    }

    utilsMod.getSongTiming = function(songId) {
        if (!songId) return null;
        const all = loadAllSongTimings();
        return all[songId] || null;
    };

    utilsMod.saveSongTiming = function(songId, patch) {
        if (!songId) return null;
        const all = loadAllSongTimings();
        const prev = all[songId] || {};
        const next = Object.assign({}, prev, patch);
        all[songId] = next;
        const savedAll = saveAllSongTimings(all);
        if (patch && Object.prototype.hasOwnProperty.call(patch, 'learnedStartSec')) {
            syncLearnedTimingToAccount(savedAll);
        }
        return next;
    };

    utilsMod.forgetCurrentSongTiming = function() {
        const song = getCurrentSongObj();
        if (!song) return;
        const all = loadAllSongTimings();
        delete all[song.id];
        const savedAll = saveAllSongTimings(all);
        syncLearnedTimingToAccount(savedAll);
        delete song.scroll_speed;
        if (typeof window.persistContextLibrary === 'function' && typeof window.library !== 'undefined') {
            window.persistContextLibrary(window.library);
        }
        if (typeof showToast === 'function') {
            const msg = typeof t === 'function'
                ? t('msg_timing_reset', 'Ο χρόνος κύλισης επαναφέρθηκε για επανυπολογισμό')
                : 'Ο χρόνος κύλισης επαναφέρθηκε για επανυπολογισμό';
            showToast(msg, 'info');
        }
    };

    function countSyllables(text) {
        const matches = String(text || '').match(/[αεηιουωάέήίόύώΐΰaeiouy]+/gi);
        return matches ? matches.length : 0;
    }

    utilsMod.computeSmartStartDelaySec = function(song, fixedEl, scrollEl) {
        // (α) Μαθημένος χρόνος του τραγουδιού (αν υπάρχει)
        const timing = song ? utilsMod.getSongTiming(song.id) : null;
        if (timing && Number(timing.learnedStartSec) > 0) {
            return Math.round(Number(timing.learnedStartSec));
        }

        const hasIntro = !!(song && song.intro && String(song.intro).trim());
        const baseDelay = (typeof userSettings !== 'undefined' && typeof userSettings.scrollDelay !== 'undefined')
            ? parseInt(userSettings.scrollDelay, 10)
            : 10;
        const introSec = hasIntro ? (isNaN(baseDelay) ? 5 : baseDelay) : 0;

        const fixedLines = fixedEl ? fixedEl.querySelectorAll('.line-row').length : 0;
        const scrollLines = scrollEl ? scrollEl.querySelectorAll('.line-row').length : 0;
        const totalLines = fixedLines + scrollLines;
        if (fixedLines === 0 || scrollLines === 0 || totalLines === 0) {
            return introSec;
        }

        // (β) BPM και μέτρα (αν υπάρχει συνδεδεμένος ρυθμός)
        if (song && Number(song.bpm) > 0 && (Number(song.measures) > 0 || Number(song.bars) > 0)) {
            const bars = Number(song.measures || song.bars);
            const durationSec = (bars * 4 * 60) / Number(song.bpm);
            return Math.round(introSec + (fixedLines / totalLines) * durationSec);
        }

        // (γ) Συλλαβές του σταθερού κομματιού × ρυθμιζόμενη ταχύτητα τραγουδίσματος (~2.5 συλλ./sec)
        const fixedText = fixedEl ? Array.from(fixedEl.querySelectorAll('.lyric')).map(n => n.textContent).join(' ') : '';
        const fixedSyllables = countSyllables(fixedText);
        const singingRate = 2.5;
        const fixedSec = fixedSyllables > 0 ? (fixedSyllables / singingRate) : (fixedLines * 3.5);
        return Math.round(introSec + fixedSec);
    };

    function computeBasePxPerSec(song, fixedEl, scrollEl) {
        const baseSpeed = (typeof userSettings !== 'undefined' && userSettings.scrollSpeed) ? parseInt(userSettings.scrollSpeed, 10) : 50;
        const timing = song ? utilsMod.getSongTiming(song.id) : null;
        const learnedStart = timing && Number(timing.learnedStartSec) > 0 ? Number(timing.learnedStartSec) : 0;

        // Αν υπάρχει μαθημένος χρόνος σταθερού, υπολογίζουμε ρυθμό τραγουδίσματος & ταχύτητα από συλλαβές
        if (learnedStart > 0 && fixedEl && scrollEl && scrollEl.scrollHeight > scrollEl.clientHeight + 2) {
            const fixedText = Array.from(fixedEl.querySelectorAll('.lyric')).map(n => n.textContent).join(' ');
            const scrollText = Array.from(scrollEl.querySelectorAll('.lyric')).map(n => n.textContent).join(' ');
            const fixedSyl = countSyllables(fixedText);
            const scrollSyl = countSyllables(scrollText);
            if (fixedSyl > 0 && scrollSyl > 0) {
                const singingRate = fixedSyl / learnedStart;
                const estScrollSec = Math.max(5, scrollSyl / singingRate);
                const scrollablePx = Math.max(10, scrollEl.scrollHeight - scrollEl.clientHeight);
                return Math.min(120, Math.max(4, scrollablePx / estScrollSec));
            }
        }
        return Math.max(4, baseSpeed * 0.45);
    }

    function getActiveScrollTargets() {
        const fixedEl = document.getElementById('fixed-container');
        const scrollEl = document.getElementById('scroll-container');
        const mainZone = document.getElementById('mainZone');
        const viewPlayer = document.getElementById('view-player');
        const stageHeight = viewPlayer ? viewPlayer.clientHeight : (window.innerHeight || 740);

        const targets = [];
        if (fixedEl && fixedEl.innerText.trim() && fixedEl.scrollHeight > stageHeight * 0.60 && fixedEl.scrollHeight > fixedEl.clientHeight + 2) {
            targets.push(fixedEl);
        }
        if (scrollEl && scrollEl.scrollHeight > scrollEl.clientHeight + 2) {
            targets.push(scrollEl);
        } else if (mainZone && mainZone.scrollHeight > mainZone.clientHeight + 2) {
            targets.push(mainZone);
        }
        return targets;
    }

    function updateScrollBtnUI(state) {
        const btn = document.getElementById('floatingScrollBtn');
        const btnIcon = document.getElementById('scrollBtnIcon');
        const btnLabel = document.getElementById('scrollBtnLabel');
        if (state === 'scrolling') {
            if (btn) btn.style.opacity = '0.8';
            if (btnIcon) btnIcon.className = 'fas fa-pause';
            if (btnLabel) btnLabel.textContent = typeof t === 'function' ? t('btn_pause', 'Παύση') : 'Παύση';
        } else if (state === 'waiting') {
            if (btn) btn.style.opacity = '0.9';
            if (btnIcon) btnIcon.className = 'fas fa-hourglass-half';
            if (btnLabel) btnLabel.textContent = typeof t === 'function' ? t('btn_scroll_waiting', 'Αναμονή') : 'Αναμονή';
        } else {
            if (btn) {
                btn.classList.remove('hidden');
                btn.style.opacity = '1';
            }
            if (btnIcon) btnIcon.className = 'fas fa-angles-down';
            if (btnLabel) btnLabel.textContent = typeof t === 'function' ? t('btn_auto_scroll', 'Κύλιση') : 'Κύλιση';
        }
    }

    utilsMod.stopAutoScroll = function() {
        if (utilsMod.scrollTimer) {
            cancelAnimationFrame(utilsMod.scrollTimer);
            utilsMod.scrollTimer = null;
        }
        if (utilsMod.scrollStartTimeout) {
            clearTimeout(utilsMod.scrollStartTimeout);
            utilsMod.scrollStartTimeout = null;
        }
        if (utilsMod.scrollCountdownTimer) {
            clearInterval(utilsMod.scrollCountdownTimer);
            utilsMod.scrollCountdownTimer = null;
        }
        clearPlayStartTiming();
        utilsMod.scrollPaused = false;
        utilsMod.scrollAccumulator = 0;
        utilsMod.scrollLastFrame = 0;
        updateCountdownBadge(null);
        updateScrollBtnUI('idle');
    };

    function learnStartDelay(measuredSec, expectedSongId) {
        const song = getCurrentSongObj();
        if (!song || measuredSec <= 0) return;
        if (expectedSongId !== undefined && expectedSongId !== null && String(song.id) !== String(expectedSongId)) {
            return;
        }
        const prev = utilsMod.getSongTiming(song.id);
        const oldVal = (prev && Number(prev.learnedStartSec) > 0) ? Number(prev.learnedStartSec) : null;
        const normalized = oldVal ? ((oldVal + measuredSec) / 2) : measuredSec;
        utilsMod.saveSongTiming(song.id, { learnedStartSec: Math.round(normalized * 10) / 10 });
    }

    function learnScrollSpeedFactor(factor) {
        const song = getCurrentSongObj();
        if (!song) return;
        const prev = utilsMod.getSongTiming(song.id);
        const cur = (song && Number(song.scroll_speed) > 0)
            ? Number(song.scroll_speed)
            : ((prev && Number(prev.scrollSpeed) > 0) ? Number(prev.scrollSpeed) : 1.0);
        const target = Math.min(2.0, Math.max(0.5, cur * factor));
        const normalized = Math.min(2.0, Math.max(0.5, Math.round(((cur + target) / 2) * 100) / 100));
        song.scroll_speed = normalized;
        utilsMod.saveSongTiming(song.id, { scrollSpeed: normalized });
        if (typeof window.persistContextLibrary === 'function' && typeof window.library !== 'undefined') {
            window.persistContextLibrary(window.library);
        }
    }

    function bindLearningTouchHandlers(scrollEl) {
        if (!scrollEl || scrollEl._learningBound) return;
        scrollEl._learningBound = true;
        let touchStartTop = 0;
        let touchStartY = 0;
        let movedEnough = false;

        scrollEl.addEventListener('touchstart', function(e) {
            if (!e.touches || e.touches.length !== 1) return;
            touchStartTop = scrollEl.scrollTop;
            touchStartY = e.touches[0].clientY;
            movedEnough = false;
        }, { passive: true });

        scrollEl.addEventListener('touchmove', function(e) {
            if (!e.touches || e.touches.length !== 1) return;
            if (Math.abs(e.touches[0].clientY - touchStartY) > 12) {
                movedEnough = true;
                // Σε Play: σύρσιμο πριν την αυτόματη έναρξη = «άργησε» -> «ξεκίνα τώρα»
                if ((document.body.classList.contains('play-mode') || window.isPlayModeActive) && utilsMod.scrollStartTimeout) {
                    utilsMod.startScrollNow();
                }
            }
        }, { passive: true });

        scrollEl.addEventListener('touchend', function(e) {
            if (!movedEnough) return;
            const deltaTop = scrollEl.scrollTop - touchStartTop;
            const deltaY = (e.changedTouches && e.changedTouches[0]) ? (e.changedTouches[0].clientY - touchStartY) : 0;
            if (!utilsMod.scrollTimer) return;

            const sinceAutoStart = utilsMod.autoScrollLoopStartTime ? (performance.now() - utilsMod.autoScrollLoopStartTime) : 99999;
            // Σύρσιμο ΠΡΟΣ ΤΑ ΠΑΝΩ (δάχτυλο κάτω: deltaY > 20 ή scrollTop μειώθηκε) μέσα στα πρώτα 5s = «βιάστηκε»
            if (sinceAutoStart < 5000 && (deltaTop < -10 || deltaY > 20)) {
                const song = getCurrentSongObj();
                const prev = song ? utilsMod.getSongTiming(song.id) : null;
                const base = (prev && Number(prev.learnedStartSec) > 0) ? Number(prev.learnedStartSec) : (utilsMod.lastComputedDelaySec || 5);
                if (song) learnStartDelay(base + 3, song.id);
                return;
            }
            // Κατά την κύλιση: σύρσιμο ΜΠΡΟΣΤΑ -> +5%, ΠΙΣΩ -> -5%
            if (deltaTop > 15 || deltaY < -20) {
                learnScrollSpeedFactor(1.05);
            } else if (deltaTop < -15 || deltaY > 20) {
                learnScrollSpeedFactor(0.95);
            }
        }, { passive: true });
    }

    function beginScrollLoop(targets) {
        updateScrollBtnUI('scrolling');
        utilsMod.autoScrollLoopStartTime = performance.now();

        let targetIdx = 0;
        utilsMod.scrollPaused = false;
        utilsMod.scrollAccumulator = 0;
        utilsMod.scrollLastFrame = performance.now();

        function step(now) {
            if (!utilsMod.scrollTimer) return;
            const dt = Math.min(0.1, Math.max(0, (now - utilsMod.scrollLastFrame) / 1000));
            utilsMod.scrollLastFrame = now;

            if (!utilsMod.scrollPaused && targets[targetIdx]) {
                const container = targets[targetIdx];
                const song = getCurrentSongObj();
                const fixedEl = document.getElementById('fixed-container');
                const scrollEl = document.getElementById('scroll-container');
                const basePx = computeBasePxPerSec(song, fixedEl, scrollEl);
                const timing = song ? utilsMod.getSongTiming(song.id) : null;
                const mult = (song && Number(song.scroll_speed) > 0)
                    ? Number(song.scroll_speed)
                    : ((timing && Number(timing.scrollSpeed) > 0) ? Number(timing.scrollSpeed) : 1.0);
                const pxPerSec = Math.max(4, basePx * mult);

                utilsMod.scrollAccumulator += pxPerSec * dt;
                if (utilsMod.scrollAccumulator >= 1) {
                    const delta = Math.floor(utilsMod.scrollAccumulator);
                    utilsMod.scrollAccumulator -= delta;
                    container.scrollTop += delta;
                }

                if (container.scrollTop + container.clientHeight >= container.scrollHeight - 2) {
                    if (targetIdx < targets.length - 1) {
                        targetIdx++;
                        utilsMod.scrollAccumulator = 0;
                    } else {
                        utilsMod.stopAutoScroll();
                        return;
                    }
                }
            }
            utilsMod.scrollTimer = requestAnimationFrame(step);
        }

        utilsMod.scrollTimer = requestAnimationFrame(step);
    }

    utilsMod.startScrollNow = function() {
        if (!utilsMod.scrollStartTimeout) return false;
        clearTimeout(utilsMod.scrollStartTimeout);
        utilsMod.scrollStartTimeout = null;
        if (utilsMod.scrollCountdownTimer) {
            clearInterval(utilsMod.scrollCountdownTimer);
            utilsMod.scrollCountdownTimer = null;
        }
        updateCountdownBadge(null);

        // Μάθηση έναρξης από t = 0 (στιγμή πατήματος Play / toggleAutoScroll) — μόνο για το ίδιο τραγούδι
        const song = getCurrentSongObj();
        const curId = (song && song.id !== undefined && song.id !== null) ? String(song.id) : null;
        if (utilsMod.playStartTime && curId && utilsMod.playStartSongId === curId) {
            const measuredSec = Math.max(0.5, (performance.now() - utilsMod.playStartTime) / 1000);
            learnStartDelay(measuredSec, curId);
        }
        clearPlayStartTiming();

        const targets = getActiveScrollTargets();
        if (targets.length > 0) beginScrollLoop(targets);
        return true;
    };

    utilsMod.toggleAutoScrollPause = function() {
        if (!utilsMod.scrollTimer) return;
        utilsMod.scrollPaused = !utilsMod.scrollPaused;
        updateScrollBtnUI(utilsMod.scrollPaused ? 'idle' : 'scrolling');
    };

    utilsMod.toggleAutoScroll = function(e) {
        if (e) e.stopPropagation();

        if (utilsMod.scrollTimer) {
            utilsMod.stopAutoScroll();
            return;
        }
        if (utilsMod.scrollStartTimeout) {
            utilsMod.stopAutoScroll();
            return;
        }

        const targets = getActiveScrollTargets();
        if (targets.length === 0) return;

        const curId = (typeof currentSongId !== 'undefined' && currentSongId !== null && currentSongId !== '')
            ? String(currentSongId)
            : null;
        if (!utilsMod.playStartTime || utilsMod.playStartSongId !== curId) {
            setPlayStartTiming(curId);
        }

        const song = getCurrentSongObj();
        const fixedEl = document.getElementById('fixed-container');
        const scrollEl = document.getElementById('scroll-container');
        bindLearningTouchHandlers(scrollEl);
        const delaySec = utilsMod.computeSmartStartDelaySec(song, fixedEl, scrollEl);
        utilsMod.lastComputedDelaySec = delaySec;

        if (delaySec <= 0) {
            beginScrollLoop(targets);
            return;
        }

        updateScrollBtnUI('waiting');

        let remaining = delaySec;
        updateCountdownBadge(remaining);
        utilsMod.scrollCountdownTimer = setInterval(() => {
            remaining--;
            if (remaining <= 0) {
                clearInterval(utilsMod.scrollCountdownTimer);
                utilsMod.scrollCountdownTimer = null;
                updateCountdownBadge(null);
            } else {
                updateCountdownBadge(remaining);
            }
        }, 1000);

        // Εκτός Play: πάτημα στην κάτω περιοχή (#scroll-container) = «ξεκίνα τώρα»
        if (scrollEl && !scrollEl._smartStartBound) {
            scrollEl._smartStartBound = true;
            scrollEl.addEventListener('click', function() {
                if (document.body.classList.contains('play-mode') || window.isPlayModeActive) return;
                if (utilsMod.scrollStartTimeout) utilsMod.startScrollNow();
            });
        }

        utilsMod.scrollStartTimeout = setTimeout(function() {
            utilsMod.scrollStartTimeout = null;
            if (utilsMod.scrollCountdownTimer) {
                clearInterval(utilsMod.scrollCountdownTimer);
                utilsMod.scrollCountdownTimer = null;
            }
            updateCountdownBadge(null);
            beginScrollLoop(targets);
        }, delaySec * 1000);
    };

    utilsMod.setupBluetoothPedals = function() {
        const LEFT_KEYS = new Set(['PageUp', 'ArrowUp', 'ArrowLeft']);
        const RIGHT_KEYS = new Set(['PageDown', 'ArrowDown', 'ArrowRight', ' ', 'Enter']);

        let holdTimer = null;
        let holdFired = false;
        let activeKey = null;

        function handleVisualLayerPedal(dir) {
            if (document.getElementById('stage-pdf-canvas')) {
                if (dir > 0 && typeof window.nextPdfPage === 'function') window.nextPdfPage();
                else if (dir < 0 && typeof window.prevPdfPage === 'function') window.prevPdfPage();
                return;
            }
            if (document.getElementById('stage-abc-pages')) {
                if (dir > 0 && typeof window.nextScorePage === 'function') window.nextScorePage();
                else if (dir < 0 && typeof window.prevScorePage === 'function') window.prevScorePage();
                return;
            }
            const vc = document.getElementById('visualLayerContent');
            if (!vc) {
                if (typeof window.closeVisualLayer === 'function') window.closeVisualLayer({ reason: 'pedal' });
                return;
            }
            const atBottom = (vc.scrollTop + vc.clientHeight) >= (vc.scrollHeight - 4);
            const atTop = vc.scrollTop <= 4;
            if ((dir > 0 && atBottom) || (dir < 0 && atTop)) {
                if (typeof window.closeVisualLayer === 'function') window.closeVisualLayer({ reason: 'pedal' });
            } else {
                vc.scrollBy({ top: vc.clientHeight * 0.80 * dir, behavior: 'smooth' });
            }
        }

        function runPedalAction(action, dir) {
            if (window.isVisualLayerOpen) {
                handleVisualLayerPedal(dir);
                return;
            }
            if (action === 'score') {
                const song = (typeof library !== 'undefined' && typeof currentSongId !== 'undefined')
                    ? library.find(s => s && s.id === currentSongId)
                    : null;
                const atts = (song && Array.isArray(song.attachments)) ? song.attachments : [];
                const scoreAtt = atts.find(a => a && a.url && (a.category === 'score' || a.file_type === 'score' || a.category === 'visual' || /\.(pdf|png|jpg|jpeg|webp|abc)(\?|$)/i.test(a.url)));
                if (scoreAtt) {
                    if (typeof window.openVisualAttachment === 'function') {
                        window.openVisualAttachment(scoreAtt.url, scoreAtt.name || 'Score', scoreAtt);
                    } else {
                        const k = (typeof getAttachmentKind === 'function') ? getAttachmentKind(scoreAtt) : 'unknown';
                        if (k === 'pdf' && typeof window.showPdfInLayer === 'function') {
                            window.showPdfInLayer(scoreAtt.url, scoreAtt.name || 'PDF', scoreAtt);
                        } else if (k === 'image' && typeof window.showImageInLayer === 'function') {
                            window.showImageInLayer(scoreAtt.url, scoreAtt.name || 'Image');
                        } else if (k === 'abc' && typeof window.showScoreInLayer === 'function') {
                            window.showScoreInLayer(scoreAtt.url, scoreAtt.name || 'Score', scoreAtt);
                        } else if (typeof window.showUnsupportedInLayer === 'function') {
                            window.showUnsupportedInLayer(scoreAtt.url, scoreAtt.name || 'File');
                        }
                    }
                }
                return;
            }
            if (action === 'song') {
                if (typeof navVisiblePlaylist === 'function') navVisiblePlaylist(dir);
                return;
            }
            if (action === 'autoscroll') {
                if (utilsMod.scrollStartTimeout) {
                    utilsMod.startScrollNow();
                } else if (utilsMod.scrollTimer) {
                    utilsMod.toggleAutoScrollPause();
                } else {
                    utilsMod.toggleAutoScroll();
                }
                return;
            }
            // Default: 'scroll' (80% screen)
            utilsMod.scrollStagePage(dir);
        }

        document.addEventListener('keydown', function(e) {
            if (e.key === 'Escape' && window.isVisualLayerOpen && typeof window.closeVisualLayer === 'function') {
                const topDialog = document.querySelector('#mDialogOverlay.is-open, .modal-overlay[style*="flex"]');
                if (!topDialog) {
                    e.preventDefault();
                    window.closeVisualLayer();
                    return;
                }
            }

            // Settings modal pedal tester
            const settingsModal = document.getElementById('settingsModal');
            if (settingsModal && settingsModal.style.display === 'flex') {
                const out = document.getElementById('pedalTestOutput');
                if (out && (LEFT_KEYS.has(e.key) || RIGHT_KEYS.has(e.key))) {
                    e.preventDefault();
                    const lbl = typeof t === 'function' ? t('lbl_pedal_received', 'Έφτασε:') : 'Έφτασε:';
                    out.textContent = `${lbl} ${e.key === ' ' ? 'Space' : e.key} (${e.code || e.key})`;
                }
                return;
            }

            var editorView = document.getElementById('view-editor');
            if (editorView && editorView.classList.contains('active-view')) return;

            const isTyping = ['INPUT', 'TEXTAREA'].includes(e.target.tagName) || e.target.isContentEditable;
            if (isTyping) return;

            const isLeft = LEFT_KEYS.has(e.key);
            const isRight = RIGHT_KEYS.has(e.key);
            if (!isLeft && !isRight) return;

            e.preventDefault();
            const dir = isLeft ? -1 : 1;

            const holdEnabled = (typeof userSettings !== 'undefined' && !!userSettings.pedalHoldForSong);
            const action = isLeft
                ? ((typeof userSettings !== 'undefined' && userSettings.pedalLeftAction) || 'scroll')
                : ((typeof userSettings !== 'undefined' && userSettings.pedalRightAction) || 'scroll');

            if (!holdEnabled) {
                if (e.repeat) return;
                runPedalAction(action, dir);
                return;
            }

            if (e.repeat || activeKey) return;
            activeKey = e.key;
            holdFired = false;
            const holdMs = (typeof window.__PEDAL_HOLD_MS === 'number') ? window.__PEDAL_HOLD_MS : 600;
            holdTimer = setTimeout(() => {
                holdTimer = null;
                holdFired = true;
                if (typeof navVisiblePlaylist === 'function') navVisiblePlaylist(dir);
            }, holdMs);
        });

        document.addEventListener('keyup', function(e) {
            if (!activeKey || e.key !== activeKey) return;
            const isLeft = LEFT_KEYS.has(e.key);
            const dir = isLeft ? -1 : 1;
            const action = isLeft
                ? ((typeof userSettings !== 'undefined' && userSettings.pedalLeftAction) || 'scroll')
                : ((typeof userSettings !== 'undefined' && userSettings.pedalRightAction) || 'scroll');

            if (holdTimer) {
                clearTimeout(holdTimer);
                holdTimer = null;
            }
            const didHold = holdFired;
            activeKey = null;
            holdFired = false;
            if (!didHold) {
                runPedalAction(action, dir);
            }
        });
    };

    utilsMod.scrollStagePage = function(direction) {
        var container = document.getElementById('scroll-container');
        if (!container || container.scrollHeight <= container.clientHeight + 5) container = document.getElementById('mainZone');
        if (!container) return;

        var amount = container.clientHeight * 0.80 * direction;
        container.scrollBy({ top: amount, behavior: 'smooth' });
    };

    utilsMod.setupStageTapZones = function() {
        var viewPlayer = document.getElementById('view-player');
        if (!viewPlayer) return;
        
        viewPlayer.addEventListener('click', function(e) {
            // Ignore if clicking on buttons or inputs
            var target = e.target;
            if (target.tagName === 'BUTTON' || target.closest('button') || target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'A') return;
            
            // Ignore if Play mode or auto-scroll is active
            if (document.body.classList.contains('play-mode') || window.isPlayModeActive) return;
            if (utilsMod.scrollTimer || utilsMod.scrollStartTimeout) return;
            
            // Ignore if we are in PDF view (it has its own tap zones)
            if (window.isVisualLayerOpen && document.getElementById('stage-pdf-canvas')) return;

            var rect = viewPlayer.getBoundingClientRect();
            var x = e.clientX - rect.left;
            var width = rect.width;
            var edgeRatio = (typeof isMobileView === 'function' && isMobileView()) ? 0.12 : 0.3;
            
            if (x < width * edgeRatio) {
                utilsMod.scrollStagePage(-1);
            } else if (x > width * (1 - edgeRatio)) {
                utilsMod.scrollStagePage(1);
            }
        });
    };

    utilsMod.applyScrollBtnVisibility = function() {
        setTimeout(function() {
            var btn = document.getElementById('floatingScrollBtn');
            if (!btn) return;
            var wantsBtn = (typeof userSettings !== 'undefined' && typeof userSettings.showScrollBtn !== 'undefined') ? userSettings.showScrollBtn : true;
            if (!wantsBtn) { btn.style.display = 'none'; return; }
            var container = document.getElementById('scroll-container');
            if (!container || container.scrollHeight <= container.clientHeight + 5) container = document.getElementById('mainZone');
            var needsScroll = false;
            if (container && container.scrollHeight > container.clientHeight + 10) needsScroll = true;
            btn.style.display = needsScroll ? 'flex' : 'none';
        }, 150); 
    };

    utilsMod.init = function() {
        utilsMod.initResizers();
        utilsMod.setupGestures();
        utilsMod.setupStageTapZones();
        utilsMod.setupDraggableHandle();
        window.addEventListener('resize', function() { utilsMod.applyScrollBtnVisibility(); });

        const initialHandlePos = (typeof userSettings !== 'undefined' && userSettings) ? userSettings.drawerHandlePos : null;
        utilsMod.applyDrawerHandlePos(initialHandlePos);

        let isCurrentlyMobile = isMobileView();
        if (isCurrentlyMobile && typeof utilsMod.switchMobileTab === 'function') {
            utilsMod.switchMobileTab('library');
        }
        window.addEventListener('resize', () => {
            if (typeof applyMobileForce === 'function') applyMobileForce(); 
            if (typeof utilsMod.applyDrawerHandlePos === 'function') {
                const pos = (typeof userSettings !== 'undefined' && userSettings) ? userSettings.drawerHandlePos : null;
                utilsMod.applyDrawerHandlePos(pos);
            }
            const isNowMobile = isMobileView();

            if (isCurrentlyMobile !== isNowMobile) {
                isCurrentlyMobile = isNowMobile; 
                if (isNowMobile) {
                    utilsMod.closeRightDrawer();
                    document.querySelectorAll('.col-nav, .col-tools').forEach(el => el.classList.remove('mobile-view-active'));
                    const colStage = document.querySelector('.col-stage');
                    if (colStage) colStage.classList.add('mobile-view-active');
                } else {
                    utilsMod.closeRightDrawer();
                    document.querySelectorAll('.col-nav, .col-tools, .col-stage').forEach(el => el.classList.remove('mobile-view-active'));
                    // Αλλαγή διάταξης ΜΟΝΟ: ποτέ toViewer/exitEditor/loadSong/autoLoad (442).
                    // Επαναφέρουμε ορατότητα αιωρούμενων/προβολέα αν είχαν κρυφτεί σε άλλο mobile tab.
                    const isEditorOpen = !!document.getElementById('view-editor')?.classList.contains('active-view');
                    document.querySelectorAll('.floating-window').forEach(fw => {
                        const hiddenByLayer = !!window.isVisualLayerOpen || fw.dataset.hiddenByVisualLayer === '1';
                        fw.style.display = (!isEditorOpen && !hiddenByLayer) ? 'flex' : 'none';
                    });
                    const svl = document.getElementById('stageVisualLayer');
                    if (svl && window.isVisualLayerOpen) {
                        svl.style.display = 'flex';
                    }
                }
                if (typeof fitToolsSections === 'function') fitToolsSections();
            } else {
                utilsMod.closeRightDrawer();
            }
        });
    };

    window.runPlayCountdown = function(delaySeconds, onComplete, onCancel) {
        if (!delaySeconds || delaySeconds <= 0) {
            onComplete();
            return;
        }
        
        if (window.activePlayCountdown) {
            window.activePlayCountdown.cancel();
        }

        // 487: Όταν το βίντεο είναι σε Document PiP, η αντίστροφη μέτρηση εμφανίζεται ΜΕΣΑ στο PiP
        const pipWin = (window._activeVideoPipWin && !window._activeVideoPipWin.closed && window._activeVideoPipWin.document && window._activeVideoPipWin.document.body)
            ? window._activeVideoPipWin
            : null;
        const targetDoc = pipWin ? pipWin.document : document;

        const overlay = targetDoc.createElement('div');
        overlay.id = 'play-countdown-overlay';
        overlay.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            width: 100vw;
            height: 100vh;
            background: rgba(0, 0, 0, 0.7);
            backdrop-filter: blur(10px);
            -webkit-backdrop-filter: blur(10px);
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            z-index: 999999;
            font-family: 'Outfit', 'Inter', sans-serif;
            color: #fff;
            animation: fadeInPlayDelay 0.25s ease-out;
        `;
        
        if (!targetDoc.getElementById('play-delay-keyframes')) {
            const style = targetDoc.createElement('style');
            style.id = 'play-delay-keyframes';
            style.innerHTML = `
                @keyframes fadeInPlayDelay {
                    from { opacity: 0; }
                    to { opacity: 1; }
                }
                @keyframes numChangePlayDelay {
                    0% { transform: scale(0.6); opacity: 0; }
                    25% { transform: scale(1.15); opacity: 1; }
                    75% { transform: scale(1); opacity: 1; }
                    100% { transform: scale(0.9); opacity: 0; }
                }
            `;
            targetDoc.head.appendChild(style);
        }
        
        const circle = targetDoc.createElement('div');
        circle.style.cssText = `
            width: 150px;
            height: 150px;
            border-radius: 50%;
            background: rgba(255, 255, 255, 0.08);
            border: 4px solid var(--accent, #00ff00);
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 5rem;
            font-weight: 900;
            margin-bottom: 25px;
            text-shadow: 0 4px 10px rgba(0, 0, 0, 0.5);
            box-shadow: 0 0 40px rgba(0, 255, 0, 0.2), inset 0 0 20px rgba(255, 255, 255, 0.05);
            transition: all 0.2s;
        `;
        
        const label = targetDoc.createElement('div');
        label.style.cssText = `
            font-size: 1.3rem;
            font-weight: bold;
            letter-spacing: 2px;
            margin-bottom: 35px;
            text-transform: uppercase;
            color: rgba(255, 255, 255, 0.85);
            text-shadow: 0 2px 5px rgba(0, 0, 0, 0.3);
        `;
        const isEl = (typeof currentLang !== 'undefined' && currentLang === 'el');
        label.innerText = isEl ? 'ΧΡΟΝΟΣ ΠΡΟΕΤΟΙΜΑΣΙΑΣ' : 'PREPARATION TIME';
        
        const cancelBtn = targetDoc.createElement('button');
        cancelBtn.style.cssText = `
            padding: 12px 30px;
            border-radius: 30px;
            border: 1px solid rgba(255, 255, 255, 0.25);
            background: rgba(255, 255, 255, 0.08);
            color: #fff;
            font-weight: bold;
            font-size: 0.95rem;
            cursor: pointer;
            transition: all 0.2s;
            box-shadow: 0 4px 10px rgba(0, 0, 0, 0.2);
        `;
        cancelBtn.innerText = isEl ? 'Ακύρωση' : 'Cancel';
        cancelBtn.onmouseover = () => {
            cancelBtn.style.background = '#dc3545';
            cancelBtn.style.borderColor = '#dc3545';
            cancelBtn.style.transform = 'scale(1.05)';
        };
        cancelBtn.onmouseout = () => {
            cancelBtn.style.background = 'rgba(255, 255, 255, 0.08)';
            cancelBtn.style.borderColor = 'rgba(255, 255, 255, 0.25)';
            cancelBtn.style.transform = 'scale(1)';
        };
        
        overlay.appendChild(circle);
        overlay.appendChild(label);
        overlay.appendChild(cancelBtn);
        targetDoc.body.appendChild(overlay);
        
        let timeLeft = delaySeconds;
        circle.innerText = timeLeft;
        circle.style.animation = 'numChangePlayDelay 1s infinite';
        
        let interval = setInterval(() => {
            timeLeft--;
            if (timeLeft <= 0) {
                clearInterval(interval);
                circle.innerText = 'Go!';
                circle.style.borderColor = '#28a745';
                circle.style.boxShadow = '0 0 50px rgba(40, 167, 69, 0.5)';
                setTimeout(() => {
                    cleanup();
                    onComplete();
                }, 500);
            } else {
                circle.innerText = timeLeft;
            }
        }, 1000);
        
        function cleanup() {
            clearInterval(interval);
            if (overlay.parentNode) {
                overlay.parentNode.removeChild(overlay);
            }
            window.activePlayCountdown = null;
        }
        
        cancelBtn.onclick = () => {
            cleanup();
            if (onCancel) onCancel();
        };
        
        window.activePlayCountdown = {
            cancel: () => {
                cleanup();
                if (onCancel) onCancel();
            },
            complete: () => {
                cleanup();
                if (onComplete) onComplete();
            }
        };
    };

    // --- Aliases ---
    window.requestWakeLock = utilsMod.requestWakeLock;
    window.releaseWakeLock = utilsMod.releaseWakeLock;
    window.initResizers = utilsMod.initResizers;
    window.applySavedLayoutWidths = utilsMod.applySavedLayoutWidths;
    window.resetLayoutWidths = utilsMod.resetLayoutWidths;
    window.computeClampedLayoutWidths = utilsMod.computeClampedLayoutWidths;
    window.setupGestures = utilsMod.setupGestures;
    window.switchMobileTab = utilsMod.switchMobileTab;
    window.toggleRightDrawer = utilsMod.toggleRightDrawer;
    window.closeRightDrawer = utilsMod.closeRightDrawer;
    window.closeRightDrawerIfOpen = utilsMod.closeRightDrawerIfOpen;
    window.toggleDrawerAccordion = utilsMod.toggleDrawerAccordion;
    window.switchDrawerSectionNav = utilsMod.switchDrawerSectionNav;
    window.syncDrawerAccordionToCurrentView = utilsMod.syncDrawerAccordionToCurrentView;
    window.openTunerBigFromDrawer = utilsMod.openTunerBigFromDrawer;
    window.applyDrawerHandlePos = utilsMod.applyDrawerHandlePos;
    window.switchDrawerTab = utilsMod.switchDrawerTab;
    utilsMod.updateCompactExpandArrow = function() {
        const icon = document.getElementById('compactExpandIcon');
        if (!icon) return;
        const isOpen = document.body.classList.contains('stage-tools-open');
        icon.className = isOpen ? 'fas fa-chevron-up' : 'fas fa-chevron-down';
    };

    utilsMod.toggleCompactStageBar = function(e) {
        if (e) e.stopPropagation();
        document.body.classList.toggle('stage-tools-open');
        utilsMod.updateCompactExpandArrow();
    };

    let playFadeTimer = null;
    let playArmTimer = null;

    function clearPlayTimers() {
        if (playFadeTimer) { clearTimeout(playFadeTimer); playFadeTimer = null; }
        if (playArmTimer) { clearTimeout(playArmTimer); playArmTimer = null; }
    }

    function schedulePlayFade() {
        clearPlayTimers();
        const fadeMs = (typeof window.__PLAY_FADE_MS === 'number') ? window.__PLAY_FADE_MS : 10000;
        playFadeTimer = setTimeout(() => {
            playFadeTimer = null;
            if (!document.body.classList.contains('play-mode')) return;
            document.body.classList.remove('play-armed');
            document.body.classList.add('play-dimmed');
        }, fadeMs);
    }

    utilsMod.startPlayScrollForCurrentSong = function() {
        utilsMod.stopAutoScroll();
        const curId = (typeof currentSongId !== 'undefined' && currentSongId !== null && currentSongId !== '')
            ? String(currentSongId)
            : null;
        setPlayStartTiming(curId);

        // Έλεγχος overflow: κύλιση μόνο αν χρειάζεται
        const targets = getActiveScrollTargets();
        const smartScroll = (typeof userSettings === 'undefined' || userSettings.smartScrollOnPlay !== false);
        if (smartScroll && targets.length > 0 && !utilsMod.scrollTimer && !utilsMod.scrollStartTimeout) {
            utilsMod.toggleAutoScroll();
        }
    };

    utilsMod.enterPlayMode = function() {
        if (document.body.classList.contains('play-mode')) return;
        document.body.classList.add('play-mode');
        document.body.classList.remove('play-dimmed', 'play-armed', 'stage-tools-open');
        window.isPlayModeActive = true;

        utilsMod.closeRightDrawer();

        const playIcon = document.getElementById('stagePlayIcon');
        if (playIcon) playIcon.className = 'fas fa-stop';

        if (typeof utilsMod.requestWakeLock === 'function') utilsMod.requestWakeLock();

        utilsMod.startPlayScrollForCurrentSong();

        schedulePlayFade();
    };

    utilsMod.exitPlayMode = function() {
        clearPlayTimers();
        document.body.classList.remove('play-mode', 'play-dimmed', 'play-armed');
        window.isPlayModeActive = false;

        const playIcon = document.getElementById('stagePlayIcon');
        if (playIcon) playIcon.className = 'fas fa-play';

        utilsMod.stopAutoScroll();
    };

    utilsMod.handleStagePlayBtn = function(e) {
        if (e) e.stopPropagation();
        if (!document.body.classList.contains('play-mode')) {
            utilsMod.enterPlayMode();
            return;
        }
        // Σε Play: 1ο πάτημα -> φωτίζεται πλήρως (play-armed), 2ο πάτημα εντός 3s -> STOP
        if (document.body.classList.contains('play-armed')) {
            utilsMod.exitPlayMode();
            return;
        }
        clearPlayTimers();
        document.body.classList.remove('play-dimmed');
        document.body.classList.add('play-armed');
        const armMs = (typeof window.__PLAY_ARM_MS === 'number') ? window.__PLAY_ARM_MS : 3000;
        playArmTimer = setTimeout(() => {
            playArmTimer = null;
            if (!document.body.classList.contains('play-mode')) return;
            document.body.classList.remove('play-armed');
            document.body.classList.add('play-dimmed');
        }, armMs);
    };

    if (typeof document !== 'undefined' && !window.__playModeEscBound) {
        window.__playModeEscBound = true;
        document.addEventListener('keydown', function(e) {
            if (e && e.key === 'Escape' && document.body && document.body.classList.contains('play-mode')) {
                e.preventDefault();
                utilsMod.exitPlayMode();
            }
        });
    }

    window.toggleAutoScroll = utilsMod.toggleAutoScroll;
    window.stopAutoScroll = utilsMod.stopAutoScroll;
    window.startScrollNow = utilsMod.startScrollNow;
    window.computeSmartStartDelaySec = utilsMod.computeSmartStartDelaySec;
    window.toggleCompactStageBar = utilsMod.toggleCompactStageBar;
    window.updateCompactExpandArrow = utilsMod.updateCompactExpandArrow;
    window.forgetCurrentSongTiming = utilsMod.forgetCurrentSongTiming;
    window.enterPlayMode = utilsMod.enterPlayMode;
    window.exitPlayMode = utilsMod.exitPlayMode;
    window.handleStagePlayBtn = utilsMod.handleStagePlayBtn;
    window.applyScrollBtnVisibility = utilsMod.applyScrollBtnVisibility;
    window.setupBluetoothPedals = utilsMod.setupBluetoothPedals;
    window.scrollStagePage = utilsMod.scrollStagePage;
    window.setupStageTapZones = utilsMod.setupStageTapZones;
    window.initUIUtils = utilsMod.init;

    // ✅ Stubs για dead references από το Babushka refactor
    
    window.showLoader = function(id, msg) {
        // Placeholder για συμβατότητα — η εμφάνιση loader γίνεται μέσω toast κάτω από τα modals
        if (msg && typeof showToast === 'function') showToast(msg, 'info', { isLoader: true });
    };

    window.hideLoader = function(id) {
        // Placeholder για συμβατότητα
    };

    window.closeMediaOverlay = function() {
        const overlay = document.getElementById('mediaOverlay');
        if (overlay) overlay.style.display = 'none';
    };

    window.loadRhythmTab = function(tab) {
        // Εμφάνιση modal και εναλλαγή ενεργού tab
        const modal = document.getElementById('rhythmLoadModal');
        if (modal) modal.style.display = 'flex';
        ['tabRhythmSystem','tabRhythmPersonal','tabRhythmBand'].forEach(id => {
            const btn = document.getElementById(id);
            if (btn) btn.classList.remove('active');
        });
        const activeTab = document.getElementById(
            tab === 'presets' ? 'tabRhythmSystem' :
            tab === 'personal' ? 'tabRhythmPersonal' : 'tabRhythmBand'
        );
        if (activeTab) activeTab.classList.add('active');
        // Αν υπάρχει AudioEngine, εκτελεί την αναζήτηση
        if (typeof AudioEngine !== 'undefined' && typeof AudioEngine.searchRhythms === 'function') {
            AudioEngine.searchRhythms(tab);
        }
    };

    const DEFAULT_TOOLS_ORDER = ['drawerVideo', 'drawerRhythms', 'drawerVisuals', 'drawerAudioHub', 'drawerTunerChords'];
    const TOOLS_ORDER_KEY = 'mnotes_tools_order';

    function getToolsPanel() {
        return document.querySelector('#rhythmTools > .tool-panel');
    }

    function getToolSectionId(el) {
        if (!el) return '';
        if (el.id === 'video-sidebar-container') return 'drawerVideo';
        return el.id || '';
    }

    function getToolSectionElement(panel, id) {
        if (!panel || !id) return null;
        if (id === 'drawerVideo') {
            const wrap = document.getElementById('video-sidebar-container');
            if (wrap && wrap.parentNode === panel) return wrap;
        }
        const el = document.getElementById(id);
        return (el && el.parentNode === panel) ? el : null;
    }

    function resolveToolsOrder(savedIds, availableIds, defaultOrder) {
        const availSet = new Set(availableIds);
        const result = [];
        const seen = new Set();

        if (Array.isArray(savedIds)) {
            for (const id of savedIds) {
                if (typeof id === 'string' && availSet.has(id) && !seen.has(id)) {
                    result.push(id);
                    seen.add(id);
                }
            }
        }

        const fullDefault = defaultOrder.filter(id => availSet.has(id));
        for (const id of availableIds) {
            if (!fullDefault.includes(id)) fullDefault.push(id);
        }

        for (let i = 0; i < fullDefault.length; i++) {
            const id = fullDefault[i];
            if (seen.has(id)) continue;
            let insertAt = result.length;
            for (let j = i + 1; j < fullDefault.length; j++) {
                const nextIdx = result.indexOf(fullDefault[j]);
                if (nextIdx !== -1) {
                    insertAt = nextIdx;
                    break;
                }
            }
            result.splice(insertAt, 0, id);
            seen.add(id);
        }
        return result;
    }

    function applyToolsOrder(savedIds) {
        const panel = getToolsPanel();
        if (!panel) return;
        const availableIds = Array.from(panel.children).map(getToolSectionId).filter(Boolean);
        const finalOrder = resolveToolsOrder(savedIds, availableIds, DEFAULT_TOOLS_ORDER);
        for (const id of finalOrder) {
            const el = getToolSectionElement(panel, id);
            if (el) panel.appendChild(el);
        }
    }

    function saveToolsOrder() {
        const panel = getToolsPanel();
        if (!panel) return;
        const order = Array.from(panel.children).map(getToolSectionId).filter(Boolean);
        try {
            localStorage.setItem(TOOLS_ORDER_KEY, JSON.stringify(order));
        } catch (_) {}
    }

    window.resetToolsOrder = function() {
        try {
            localStorage.removeItem(TOOLS_ORDER_KEY);
        } catch (_) {}
        applyToolsOrder(DEFAULT_TOOLS_ORDER);
        if (typeof showToast === 'function') {
            const msg = typeof t === 'function' ? t('msg_tools_order_reset', 'Tools order restored to default.') : 'Tools order restored to default.';
            showToast(msg, 'success');
        }
    };

    window.applyToolsOrder = applyToolsOrder;
    window.saveToolsOrder = saveToolsOrder;

    const DRAWER_PREFS_KEY = 'mnotes_drawer_prefs_v1';
    let _isFittingTools = false;

    function readDrawerPrefs() {
        try {
            const raw = localStorage.getItem(DRAWER_PREFS_KEY);
            const parsed = raw ? JSON.parse(raw) : {};
            return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
        } catch (_) {
            return {};
        }
    }

    function writeDrawerPrefs(prefs) {
        try {
            localStorage.setItem(DRAWER_PREFS_KEY, JSON.stringify(prefs));
        } catch (_) {}
    }

    function getSectionContentCount(id) {
        if (id === 'drawerVideo') {
            const wrap = document.getElementById('video-sidebar-container');
            const box = document.getElementById('video-embed-box');
            if (!wrap || getComputedStyle(wrap).display === 'none') return 0;
            return box && box.children.length > 0 ? 1 : 0;
        }
        if (id === 'drawerRhythms') {
            const el = document.getElementById('list-rhythms');
            return el ? el.querySelectorAll('.track-item').length : 0;
        }
        if (id === 'drawerVisuals') {
            const el = document.getElementById('list-visuals');
            return el ? el.querySelectorAll('.track-item').length : 0;
        }
        if (id === 'drawerAudioHub') {
            const el = document.getElementById('sideRecList');
            return el ? el.querySelectorAll('.track-item').length : 0;
        }
        if (id === 'drawerTunerChords') return 1;
        return 0;
    }

    function updateDrawerCountBadge(id, count) {
        const badge = document.querySelector(`.drawer-count-badge[data-badge-for="${id}"]`);
        if (!badge) return;
        badge.textContent = String(count);
        badge.setAttribute('data-count', String(count));
    }

    function fitToolsSections() {
        const panel = getToolsPanel();
        if (!panel) return;

        const prefs = readDrawerPrefs();
        const children = Array.from(panel.children);

        // Update 0/N badges first
        for (const el of children) {
            const id = getToolSectionId(el);
            if (!id) continue;
            if (id === 'drawerRhythms' || id === 'drawerVisuals' || id === 'drawerAudioHub') {
                updateDrawerCountBadge(id, getSectionContentCount(id));
            }
        }

        if (panel.clientHeight <= 0) return;

        _isFittingTools = true;
        try {
            // 1. Apply manual prefs or close all auto sections first
            const autoCandidates = [];
            for (const el of children) {
                const id = getToolSectionId(el);
                if (!id) continue;
                const details = (id === 'drawerVideo') ? document.getElementById('drawerVideo') : el;
                if (!details || details.tagName !== 'DETAILS') continue;
                if (getComputedStyle(el).display === 'none') {
                    details.open = false;
                    continue;
                }

                if (Object.prototype.hasOwnProperty.call(prefs, id)) {
                    details.open = !!prefs[id];
                } else {
                    details.open = false;
                    if (getSectionContentCount(id) > 0) {
                        autoCandidates.push(details);
                    }
                }
            }

            // 2. Rules (γ) & (δ):
            //    - First auto section with content ALWAYS opens (even on compact screens).
            //    - Every subsequent section opens if it fits whole in remaining space; otherwise it is skipped and checking continues.
            //    - Desktop (>= 1024px) prefers TunerChords open if it fits at the end; mobile strictly follows order in (γ).
            let hasAnyAutoOpened = false;
            for (let i = 0; i < autoCandidates.length; i++) {
                const details = autoCandidates[i];
                details.open = true;
                if (!hasAnyAutoOpened) {
                    hasAnyAutoOpened = true;
                } else if (panel.scrollHeight > panel.clientHeight + 1) {
                    details.open = false;
                }
            }

            if (window.innerWidth >= 1024) {
                const tc = document.getElementById('drawerTunerChords');
                if (tc && !tc.open && !Object.prototype.hasOwnProperty.call(prefs, 'drawerTunerChords') && getComputedStyle(tc).display !== 'none') {
                    tc.open = true;
                    if (panel.scrollHeight > panel.clientHeight + 1) {
                        tc.open = false;
                    }
                }
            }
            // Mark final expected open state so coalesced async <details> 'toggle' events
            // fired after fitToolsSections() are not mistaken for manual user clicks.
            for (const el of children) {
                const id = getToolSectionId(el);
                if (!id) continue;
                const d = (id === 'drawerVideo') ? document.getElementById('drawerVideo') : el;
                if (d && d.tagName === 'DETAILS') d._fitExpectedOpen = d.open;
            }
        } finally {
            _isFittingTools = false;
        }
    }

    window.fitToolsSections = fitToolsSections;

    window.resetDrawerPrefs = function() {
        try { localStorage.removeItem(DRAWER_PREFS_KEY); } catch (_) {}
        fitToolsSections();
        if (typeof showToast === 'function') {
            const msg = typeof t === 'function'
                ? t('msg_drawer_prefs_reset', 'Επαναφέρθηκαν οι προεπιλογές ανοίγματος Βοηθημάτων.')
                : 'Επαναφέρθηκαν οι προεπιλογές ανοίγματος Βοηθημάτων.';
            showToast(msg, 'success');
        }
    };

    function bindDrawerTogglePrefs(panel) {
        if (!panel || panel._drawerPrefsBound) return;
        panel._drawerPrefsBound = true;
        panel.querySelectorAll('details.tool-group').forEach(details => {
            details.addEventListener('toggle', () => {
                if (_isFittingTools) return;
                if (typeof details._fitExpectedOpen === 'boolean' && details._fitExpectedOpen === details.open) {
                    return;
                }
                details._fitExpectedOpen = details.open;
                const id = details.id;
                if (!id) return;
                const prefs = readDrawerPrefs();
                prefs[id] = details.open;
                writeDrawerPrefs(prefs);
            });
        });
    }

    function initToolsOrder() {
        const panel = getToolsPanel();
        if (!panel) return;

        let saved = null;
        try {
            const raw = localStorage.getItem(TOOLS_ORDER_KEY);
            if (raw) saved = JSON.parse(raw);
        } catch (_) {
            saved = null;
        }
        applyToolsOrder(saved);
        bindDrawerTogglePrefs(panel);
        fitToolsSections();

        if (!window._fitToolsResizeBound) {
            window._fitToolsResizeBound = true;
            let resizeTimer = null;
            window.addEventListener('resize', () => {
                clearTimeout(resizeTimer);
                resizeTimer = setTimeout(() => fitToolsSections(), 80);
            });
        }

        if (typeof Sortable !== 'undefined' && !panel._toolsSortable) {
            panel._toolsSortable = Sortable.create(panel, {
                handle: '.tool-drag-handle',
                draggable: '#video-sidebar-container, details.tool-group',
                animation: 150,
                delay: 250,
                delayOnTouchOnly: true,
                touchStartThreshold: 5,
                ghostClass: 'tool-group-ghost',
                chosenClass: 'tool-group-chosen',
                onEnd: function() {
                    saveToolsOrder();
                    fitToolsSections();
                }
            });
        }
    }

    if (typeof document !== 'undefined') {
        document.addEventListener('DOMContentLoaded', initToolsOrder);
    }

})(window.mNotes.ui.utils);
