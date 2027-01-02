/**
 * mNotes Player Module
 * Handles Song Rendering, Chords/Lyrics display, and Playback controls
 */

window.mNotes = window.mNotes || {};
window.mNotes.ui = window.mNotes.ui || {};
window.mNotes.ui.player = window.mNotes.ui.player || {};

(function(player) {

    function getChordRxStr() {
        return (typeof window !== 'undefined' && window.MNOTES_CHORD_RX_STR)
            ? window.MNOTES_CHORD_RX_STR
            : "([A-G][b#]?[a-zA-Z0-9#\\/+-]*|[a-g][b#]?)(?![a-z])";
    }

    function splitIntoWords(str) {
        if (!str) return [];
        let matches = str.match(/\S+\s*/g);
        if (!matches) return [str];
        let leadingSpaces = str.match(/^\s+/);
        if (leadingSpaces) {
            matches.unshift(leadingSpaces[0]);
        }
        return matches;
    }

    // --- State ---
    let strumDictionary = {};
    let strumCounter = 0;
    let markupDictionary = {};
    let markupCounter = 0;
    let ytPlayerInstance = null;
    let allowedYtPlay = false;

    // Key badge (+1 tap / -1 long-press or right-click) transient indicator state
    let keyBadgeArrow = null;
    let keyBadgeFadeTimer = null;
    let keyBadgeClearTimer = null;

    player.getKeyBadgeArrowHtml = function() {
        if (!keyBadgeArrow || Date.now() >= keyBadgeArrow.expiresAt) return '';
        const up = keyBadgeArrow.dir > 0;
        return `<span class="key-badge-dir ${up ? 'is-up' : 'is-down'}" aria-hidden="true">${up ? '▲' : '▼'}</span>`;
    };

    let _lastAutoHeaderSongId = null;
    let _preserveStageHeaderState = false;

    player.refreshPreserveHeader = function() {
        _preserveStageHeaderState = true;
        try {
            if (typeof refreshPlayerUI === 'function') refreshPlayerUI();
        } finally {
            _preserveStageHeaderState = false;
        }
    };

    player.triggerKeyBadge = function(dir) {
        const up = dir > 0;
        const isCapoMode = typeof userSettings !== 'undefined' && userSettings && userSettings.keyBadgeAction === 'capo';

        if (isCapoMode) {
            const curCapo = (typeof state !== 'undefined' && typeof state.c === 'number') ? state.c : 0;
            const rawMax = (typeof userSettings !== 'undefined' && userSettings.maxCapo !== undefined && userSettings.maxCapo !== '')
                ? parseInt(userSettings.maxCapo, 10)
                : 12;
            const maxCapo = Number.isFinite(rawMax) && rawMax >= 0 ? rawMax : 12;
            if ((!up && curCapo <= 0) || (up && curCapo >= maxCapo)) {
                return;
            }
        }

        clearTimeout(keyBadgeFadeTimer);
        clearTimeout(keyBadgeClearTimer);
        keyBadgeArrow = { dir: up ? 1 : -1, expiresAt: Date.now() + 700 };

        if (!up && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate(20);
        }
        _preserveStageHeaderState = true;
        try {
            if (isCapoMode) {
                if (up && typeof capoUp === 'function') capoUp();
                else if (!up && typeof capoDown === 'function') capoDown();
            } else {
                if (up && typeof transUp === 'function') transUp();
                else if (!up && typeof transDown === 'function') transDown();
            }
        } finally {
            _preserveStageHeaderState = false;
        }

        keyBadgeFadeTimer = setTimeout(() => {
            document.querySelectorAll('.player-header .key-badge .key-badge-dir').forEach(el => {
                el.classList.add('fading');
            });
        }, 380);
        keyBadgeClearTimer = setTimeout(() => {
            keyBadgeArrow = null;
            document.querySelectorAll('.player-header .key-badge .key-badge-dir').forEach(el => el.remove());
        }, 700);
    };

    const SPLIT_HORIZ_SVG = '<svg class="split-horiz-icon" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="6.5" rx="1.5" fill="currentColor" opacity="0.9"/><rect x="3" y="13" width="12" height="2" rx="1" fill="currentColor"/><rect x="3" y="17" width="12" height="2" rx="1" fill="currentColor"/><rect x="3" y="21" width="10" height="2" rx="1" fill="currentColor"/><path d="M18.5 13v7m0 0-2.5-2.5m2.5 2.5 2.5-2.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>';

    player.getSplitState = function() {
        const isSplit = (window.songSplitOverride === 'force_split') ||
                        (window.songSplitOverride !== 'force_single' && (typeof userSettings !== 'undefined' ? !userSettings.disableSplit : true));
        const isOverridden = window.songSplitOverride !== null && window.songSplitOverride !== undefined;
        const iconHtml = isSplit ? SPLIT_HORIZ_SVG : '<i class="fas fa-align-justify" aria-hidden="true"></i>';
        const titleKey = isSplit ? 'title_split_active' : 'title_split_single';
        const fallbackTitle = isSplit
            ? 'Σταθερές συγχορδίες πάνω, κυλιόμενοι στίχοι'
            : 'Ενιαία κύλιση όλου του τραγουδιού';
        const title = (typeof t === 'function') ? t(titleKey, fallbackTitle) : fallbackTitle;
        return { isSplit, isOverridden, iconHtml, titleKey, title };
    };

    player.syncSplitButtons = function() {
        const info = player.getSplitState();
        ['btnToggleSplit', 'btnToggleSplitDesktop'].forEach(id => {
            const btn = document.getElementById(id);
            if (!btn) return;
            btn.innerHTML = info.iconHtml;
            btn.setAttribute('data-i18n-title', info.titleKey);
            btn.setAttribute('title', info.title);
            btn.setAttribute('aria-label', info.title);
            btn.setAttribute('aria-pressed', info.isSplit ? 'true' : 'false');
            btn.classList.toggle('active-btn', !!info.isSplit);
            btn.classList.toggle('split-overridden', !!info.isOverridden);
        });
        const mobSplit = document.getElementById('btnToggleSplitMobile');
        if (mobSplit) {
            const iconBox = document.getElementById('drawerSplitIcon');
            if (iconBox) iconBox.innerHTML = info.iconHtml;
            mobSplit.setAttribute('title', info.title);
            mobSplit.setAttribute('aria-label', info.title);
            mobSplit.setAttribute('aria-checked', info.isSplit ? 'true' : 'false');
            mobSplit.setAttribute('aria-pressed', info.isSplit ? 'true' : 'false');
            mobSplit.classList.toggle('is-on', !!info.isSplit);
            mobSplit.classList.toggle('active-btn', !!info.isSplit);
            mobSplit.classList.toggle('split-overridden', !!info.isOverridden);
        }
    };

    player.syncDrawerControlsState = function() {
        const pillText = document.getElementById('drawerKeyPreviewText');
        const s = (typeof currentSongId !== 'undefined' && currentSongId && typeof library !== 'undefined')
            ? library.find(x => x.id === currentSongId)
            : null;
        if (pillText) {
            const tSemis = (typeof state !== 'undefined' && typeof state.t === 'number') ? state.t : 0;
            if (s && s.key && s.key !== '-' && tSemis !== 0) {
                const curKey = (typeof getNote === 'function')
                    ? getNote(s.key, tSemis, { baseKey: s.key, keyTranspose: tSemis })
                    : s.key;
                pillText.textContent = `${s.key} \u2192 ${curKey}`;
            } else {
                pillText.textContent = '';
            }
        }
        const valT = document.getElementById('drawer-val-t');
        if (valT) {
            const tMod = Boolean(typeof state !== 'undefined' && state.t);
            valT.classList.toggle('is-modified', tMod);
            valT.classList.toggle('is-accent', tMod);
        }
        const valC = document.getElementById('drawer-val-c');
        if (valC) {
            const cMod = Boolean(typeof state !== 'undefined' && state.c);
            valC.classList.toggle('is-modified', cMod);
            valC.classList.toggle('is-accent', cMod);
        }
        const langSub = document.getElementById('btnLangDrawerSub');
        if (langSub) {
            const langVal = (typeof currentLang !== 'undefined') ? currentLang : 'el';
            langSub.textContent = (langVal === 'en') ? 'English' : 'Ελληνικά';
        }
        const tuningSt = (typeof window.getStageTuningState === 'function')
            ? window.getStageTuningState(s)
            : { dirty: false, keyChanged: false, capoChanged: false, curTranspose: 0, curCapo: 0 };
        const btnSaveDesk = document.getElementById('btnSaveStageTuning');
        if (btnSaveDesk) {
            btnSaveDesk.disabled = !tuningSt.dirty;
            btnSaveDesk.classList.toggle('is-dirty', !!tuningSt.dirty);
            btnSaveDesk.setAttribute('aria-disabled', tuningSt.dirty ? 'false' : 'true');
        }
        const btnSaveDrw = document.getElementById('btnSaveStageTuningDrawer');
        if (btnSaveDrw) {
            btnSaveDrw.disabled = !tuningSt.dirty;
            btnSaveDrw.classList.toggle('is-dirty', !!tuningSt.dirty);
            btnSaveDrw.setAttribute('aria-disabled', tuningSt.dirty ? 'false' : 'true');
        }
        const drwMeta = document.getElementById('drawerSaveTuningMeta');
        if (drwMeta) {
            if (tuningSt.dirty) {
                const parts = [];
                if (tuningSt.keyChanged) parts.push(`${tuningSt.curTranspose > 0 ? '+' : ''}${tuningSt.curTranspose}`);
                if (tuningSt.capoChanged) parts.push(`Capo ${tuningSt.curCapo}`);
                drwMeta.textContent = parts.join(' · ');
            } else {
                drwMeta.textContent = '';
            }
        }
        player.syncSplitButtons();
        player.syncViewModeButtons();
    };
    window.syncDrawerControlsState = player.syncDrawerControlsState;

    player.syncViewModeButtons = function() {
        const mode = window.stageViewMode || 'full';
        const labelKey = mode === 'lyrics' ? 'mode_lyrics_only' : (mode === 'cues' ? 'mode_cues_only' : 'btn_lyrics_mode');
        const labelFallback = mode === 'lyrics' ? 'Μόνο στίχοι' : (mode === 'cues' ? 'Λέξεις-οδηγοί' : 'Λειτουργία Στίχων');
        const labelTxt = (typeof t === 'function') ? t(labelKey, labelFallback) : labelFallback;
        const isActive = mode !== 'full';

        const btnLyrics = document.getElementById('btnLyrics');
        if (btnLyrics) {
            btnLyrics.classList.toggle('active-btn', isActive);
            btnLyrics.setAttribute('aria-pressed', isActive ? 'true' : 'false');
            btnLyrics.setAttribute('data-i18n-title', labelKey);
            btnLyrics.setAttribute('title', labelTxt);
            btnLyrics.setAttribute('aria-label', labelTxt);
        }

        const drawerBtn = document.getElementById('viewModeToggle');
        if (drawerBtn) {
            drawerBtn.classList.toggle('active-btn', isActive);
            drawerBtn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
            drawerBtn.dataset.viewMode = mode;
            const valKey = mode === 'lyrics' ? 'mode_lyrics_only' : (mode === 'cues' ? 'mode_cues_only' : 'mode_full_view');
            const valFb = mode === 'lyrics' ? 'Μόνο στίχοι' : (mode === 'cues' ? 'Λέξεις-οδηγοί' : 'Πλήρες');
            const valEl = document.getElementById('drawerViewModeVal');
            if (valEl) {
                valEl.setAttribute('data-i18n', valKey);
                valEl.textContent = (typeof t === 'function') ? t(valKey, valFb) : valFb;
            }
        }
    };

    // --- Core Rendering ---

    player.renderEmptyState = function() {
        if (typeof window.closeVisualLayer === 'function' &&
            (window.isVisualLayerOpen || document.getElementById('stageVisualLayer')?.style.display === 'flex')) {
            window.closeVisualLayer({ skipFloatingMinimize: true, skipScrollRestore: true });
        }
        currentSongId = null;
        window.currentSongId = null;

        const headerContainer = document.querySelector('.player-header-container');
        if (headerContainer) headerContainer.innerHTML = '';
        const introBox = document.getElementById('intro-container');
        if (introBox) { introBox.innerHTML = ''; introBox.style.display = 'none'; }
        const stickyArea = document.getElementById('stickyNotesArea');
        if (stickyArea) stickyArea.style.display = 'none';
        const scrollBox = document.getElementById('scroll-container');
        if (scrollBox) scrollBox.innerHTML = '';

        const fixedBox = document.getElementById('fixed-container');
        if (fixedBox) {
            const emptyMsg = typeof t === 'function' ? t('msg_library_empty_stage', 'Η βιβλιοθήκη σου είναι άδεια') : 'Η βιβλιοθήκη σου είναι άδεια';
            const btnNewLbl = typeof t === 'function' ? t('btn_new_song', 'Νέο τραγούδι') : 'Νέο τραγούδι';
            const btnImpLbl = typeof t === 'function' ? t('btn_import_short', 'Εισαγωγή') : 'Εισαγωγή';
            const btnSampleLbl = typeof t === 'function' ? t('btn_load_sample_songs', 'Φόρτωσε δοκιμαστικά τραγούδια') : 'Φόρτωσε δοκιμαστικά τραγούδια';
            fixedBox.innerHTML = `
                <div id="emptyLibraryStage" data-empty-stage="1" style="text-align:center; padding:60px 20px; color:var(--text-muted); max-width:420px; margin:0 auto;">
                    <i class="fas fa-music" style="font-size:3rem; color:var(--accent); opacity:0.6; margin-bottom:18px; display:block;"></i>
                    <h3 style="margin:0 0 18px 0; color:var(--text-main); font-weight:600;">${emptyMsg}</h3>
                    <div style="display:flex; justify-content:center; gap:12px; flex-wrap:wrap;">
                        <button type="button" class="modal-btn accent" onclick="if(typeof createNewSong==='function') createNewSong()">
                            <i class="fas fa-plus"></i> ${btnNewLbl}
                        </button>
                        <button type="button" class="modal-btn" onclick="document.getElementById('hiddenFileInput')?.click()">
                            <i class="fas fa-file-import"></i> ${btnImpLbl}
                        </button>
                    </div>
                    <div style="margin-top:16px;">
                        <a href="#" onclick="event.preventDefault(); if(typeof loadSampleSongs==='function') loadSampleSongs();" style="color:var(--text-muted); font-size:0.85rem; text-decoration:underline; cursor:pointer;">${btnSampleLbl}</a>
                    </div>
                </div>
            `;
        }
    };
    window.renderEmptyStage = player.renderEmptyState;

    player.render = function(s) {
        if (!s) return;
        currentSongId = s.id;
        
        if (typeof saveAppState === 'function') saveAppState(currentGroupId, 'player');
        
        const sizeClass = `intro-size-${window.introSizeLevel || 0}`; 
        let pNote = s.notes || ""; 
        const bNote = s.conductorNotes || "";
        
        if (typeof currentGroupId !== 'undefined' && currentGroupId !== 'personal') {
            let myClone = library.find(x => x.is_clone && x.parent_id === s.id && x.user_id === currentUser?.id);
            if (myClone && myClone.notes && myClone.notes.trim() !== "") {
                pNote = myClone.notes; 
            }
        }

        const hasNotes = (bNote.trim().length > 0) || (pNote.trim().length > 0);
        const stickyArea = document.getElementById('stickyNotesArea');
        const cNoteText = document.getElementById('conductorNoteText');
        const pNoteText = document.getElementById('personalNoteText');
        
        if (stickyArea) {
            if (hasNotes) {
                stickyArea.style.display = 'none';
                if (cNoteText) cNoteText.innerText = bNote ? t('lbl_maestro') + bNote : "";
                if (pNoteText) pNoteText.innerText = pNote ? t('lbl_me') + pNote : "";
            } else {
                stickyArea.style.display = 'none';
            }
        }

        if (typeof updateBandHubUI === 'function') updateBandHubUI();

        const introContainer = document.getElementById('intro-container');
        const introText = s.intro;
        const interText = s.inter || s.interlude;

        if (introContainer) {
            const hasIntro = Boolean(introText && introText.trim().length > 0);
            const hasInter = Boolean(interText && interText.trim().length > 0);

            if (hasIntro || hasInter) {
                const secLabels = (typeof getStageSectionLabels === 'function')
                    ? getStageSectionLabels()
                    : { introEscaped: 'Intro', interEscaped: 'Inter' };
                let introHtml = '';
                if (hasIntro) {
                    introHtml += `<div class="intro-row"><span class="intro-label">${secLabels.introEscaped}:</span> <span class="intro-content">${parseMetaLine(introText)}</span></div>`;
                }
                if (hasInter) {
                    introHtml += `<div class="intro-row"><span class="intro-label">${secLabels.interEscaped}:</span> <span class="intro-content">${parseMetaLine(interText)}</span></div>`;
                }
                introContainer.innerHTML = introHtml;
                introContainer.style.display = '';
            } else {
                introContainer.innerHTML = '';
                introContainer.style.display = 'none';
            }
        }
        
        let noteBtnHtml = '';
        if (hasNotes) {
            noteBtnHtml = `<button type="button" id="btnStageStickyNote" class="stage-note-pin-btn" onclick="toggleStickyNotes()" title="${t('title_show_notes')}"><i class="fas fa-thumbtack"></i></button>`;
        }

        let tagsHtml = "";
        if (s.tags && Array.isArray(s.tags) && s.tags.length > 0) {
            tagsHtml = `<div class="stage-tags-row">` + s.tags.map(tagVal => `
                <span class="stage-tag-btn" onclick="filterByTag(event, '${tagVal}')" title="${t('title_filter_tag')}${tagVal}">#${tagVal}</span>`).join('') + `</div>`;
        }

        const isSolo = (typeof window.currentEdition === 'function' ? window.currentEdition() === 'solo' : window.MNOTES_EDITION === 'solo');
        const isBandCtx = !isSolo && typeof currentGroupId !== 'undefined' && currentGroupId !== 'personal';
        const activeGroup = isBandCtx && typeof myGroups !== 'undefined' && Array.isArray(myGroups)
            ? myGroups.find(g => g && String(g.group_id || g.id) === String(currentGroupId))
            : null;
        const _isSoloMode = (typeof isSolo !== 'undefined' && isSolo) || (typeof window.currentEdition === 'function' && window.currentEdition() === 'solo');
        const _escBadge = (str) => String(str || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        let bandLineHtml = '';
        const resolvedBandName = activeGroup ? String((activeGroup.groups && activeGroup.groups.name) || activeGroup.name || '').trim() : '';
        if (!_isSoloMode && isBandCtx && resolvedBandName) {
            const bandName = resolvedBandName;
            if (bandName) {
                const bandPrefix = (typeof t === 'function')
                    ? t('ttl_stage_band_line_prefix', 'Βιβλιοθήκη μπάντας: ')
                    : 'Βιβλιοθήκη μπάντας: ';
                const bandLineTip = _escBadge(`${bandPrefix}${bandName}`);
                bandLineHtml = `<div id="stageBandContextLine" class="stage-band-line" role="note" title="${bandLineTip}" aria-label="${bandLineTip}"></div>`;
            }
        }

        let versionClusterParts = [];
        if (typeof window.getVersionGroup === 'function') {
            const vGroup = window.getVersionGroup(s.id);
            if (vGroup.length > 1 || (!isSolo && s.is_clone)) {
                const isMaster = !s.parent_id && !s.is_clone;
                const extraCount = Math.max(0, vGroup.length - 1);
                const ts = typeof window.getCreationTimeFromId === 'function' ? window.getCreationTimeFromId(s.id) : 0;
                const dateStr = ts ? new Date(ts).toLocaleDateString('el-GR', { day: '2-digit', month: 'short' }) : '';
                const verTip = s.is_clone
                    ? t('title_personal_clone', 'Προσωπική έκδοση')
                    : `${vGroup.length} ${t('lbl_versions', 'εκδόσεις')}${dateStr ? ' · ' + dateStr : ''}`;
                const starTxt = isMaster ? '★' : '';
                const countTxt = extraCount > 0 ? `+${extraCount}` : '';
                const cloneTxt = s.is_clone ? '✎' : '';
                const pillLabel = [starTxt, t('lbl_my_version', 'Η έκδοσή μου'), countTxt, cloneTxt].filter(Boolean).join(' ');
                if (vGroup.length > 1) {
                    versionClusterParts.push(`
                        <span class="ver-switch-pill" title="${verTip}">
                            <button type="button" class="ver-nav-btn" onclick="window.switchVersion(-1)" title="${t('btn_prev', 'Προηγούμενη')}">◀</button>
                            <span class="ver-label" onclick="window.switchVersion(1)">${pillLabel}</span>
                            <button type="button" class="ver-nav-btn" onclick="window.switchVersion(1)" title="${t('btn_next', 'Επόμενη')}">▶</button>
                        </span>`);
                } else {
                    versionClusterParts.push(`<span class="ver-switch-pill" title="${verTip}"><span class="ver-label">${pillLabel}</span></span>`);
                }
            }
        }
        const hasTwinDiff = !isSolo && ((s._diverged_bands && s._diverged_bands.length > 0) || s._personal_twin === 'diff');
        const hasTwinSame = !isSolo && !hasTwinDiff && s._personal_twin === 'same';
        if (hasTwinDiff) {
            const diffTip = (s._diverged_bands && s._diverged_bands.length > 1)
                ? t('title_diverged_many', `Αποκλίνει από ${s._diverged_bands.length} μπάντες`).replace('${bandCount}', s._diverged_bands.length)
                : t('title_diverged_one', 'Αποκλίνει από τη μπάντα — η έκδοσή σας διαφέρει');
            versionClusterParts.push(`<span class="badge-twin-stage diff" title="${diffTip}">📖 ${t('lbl_twin_diff', '! Διαφέρει')}</span>`);
        } else if (hasTwinSame) {
            versionClusterParts.push(`<span class="badge-twin-stage same" title="${t('title_twin_same', 'Ίδια έκδοση με τα προσωπικά σας')}">📖 ${t('lbl_twin_same', 'Ίδιο στα προσωπικά')}</span>`);
        }
        const versionClusterHtml = versionClusterParts.length > 0
            ? `<span id="stageVersionCluster" class="stage-version-cluster">${versionClusterParts.join('')}</span>`
            : '';

        const headerContainer = document.querySelector('.player-header-container');
        if (headerContainer) {
            // 🚀 [V2.1.8] Prepare split button variables
            const splitInfo = player.getSplitState();

            const isPlayed = (window.PlayedSet && window.PlayedSet.has(s.id));
            const isCapoMode = typeof userSettings !== 'undefined' && userSettings && userSettings.keyBadgeAction === 'capo';
            const badgeTitleKey = isCapoMode ? 'ttl_key_badge_capo' : 'title_change_key';
            const badgeTitleTxt = isCapoMode
                ? t('ttl_key_badge_capo', 'Πάτημα: Capo +1 · Παρατεταμένο / δεξί κλικ: Capo −1')
                : t('title_change_key', 'Πάτημα: +1 ημιτόνιο · Παρατεταμένο / δεξί κλικ: −1');

            headerContainer.innerHTML = `
            <div class="player-header" style="position: relative;">
                ${bandLineHtml}
                <div id="stagePlayedBookmark" class="stage-played-bookmark ${isPlayed ? 'active' : ''}" title="${typeof t === 'function' ? t('lbl_song_highlight', 'Επισήμανση τραγουδιού (Μαρκάρισμα)') : 'Επισήμανση τραγουδιού (Μαρκάρισμα)'}" onclick="if(window.PlayedSet && typeof currentSongId !== 'undefined') { window.PlayedSet.toggle(currentSongId); if(navigator.vibrate) navigator.vibrate(40); }"></div>
                <div class="header-main-content">
                    <div class="stage-header-top-row" style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; margin-bottom: 3px;">
                        <h2 id="mainAppTitle" class="${isPlayed ? 'title-marked' : ''}" style="margin:0; color:var(--text-main); display:flex; align-items:center; flex-wrap:nowrap; flex:1; min-width:0; overflow:hidden;">
                             <span>${s.title} ${s.artist ? `<span class="stage-artist-sub">- ${s.artist}</span>` : ''}</span>
                        </h2>
                        <div class="stage-nav-buttons" style="display: flex; gap: 6px; align-items: center; flex-shrink: 0; z-index: 10;">
                            <span id="stagePendingBadge" class="stage-pending-badge" data-i18n-title="title_pending_changes" title="${typeof t === 'function' ? t('title_pending_changes', 'Αλλαγές που δεν έχουν σταλεί') : 'Αλλαγές που δεν έχουν σταλεί'}" style="display:none;"></span>
                            <span id="stagePlayedBadge" style="display:none;"></span>
                            <button id="btnToggleSplit" onclick="toggleSongSplit()" class="round-btn ${splitInfo.isSplit ? 'active-btn' : ''}${splitInfo.isOverridden ? ' split-overridden' : ''}" data-i18n-title="${splitInfo.titleKey}" title="${splitInfo.title}" aria-label="${splitInfo.title}" aria-pressed="${splitInfo.isSplit ? 'true' : 'false'}" style="width: 44px; height: 44px; font-size: 1.1rem; display: flex; align-items: center; justify-content: center; cursor: pointer;">${splitInfo.iconHtml}</button>
                            <button id="btnEditSong" onclick="switchToEditor()" class="round-btn btn-edit-stage" title="${t('btn_edit', 'Επεξεργασία')}" style="width: 44px; height: 44px; font-size: 1.1rem; display: flex; align-items: center; justify-content: center; cursor: pointer;"><i class="fas fa-pen"></i></button>
                            <button onclick="navSetlist(-1)" class="round-btn" data-i18n-title="btn_prev_song" title="${typeof t === 'function' ? t('btn_prev_song', 'Προηγούμενο') : 'Προηγούμενο'}" style="width: 44px; height: 44px; font-size: 1.1rem; display: flex; align-items: center; justify-content: center; cursor: pointer;"><i class="fas fa-step-backward"></i></button>
                            <button onclick="navSetlist(1)" class="round-btn" data-i18n-title="btn_next_song" title="${typeof t === 'function' ? t('btn_next_song', 'Επόμενο') : 'Επόμενο'}" style="width: 44px; height: 44px; font-size: 1.1rem; display: flex; align-items: center; justify-content: center; cursor: pointer;"><i class="fas fa-step-forward"></i></button>
                        </div>
                    </div>
                     ${tagsHtml}
                     <div class="stage-header-meta-row" style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                         <div class="stage-key-cluster" style="display:flex; align-items:center; gap: 8px; flex-wrap:wrap;">
                            <button type="button" class="key-badge" data-i18n-title="${badgeTitleKey}" data-i18n-aria="${badgeTitleKey}" title="${badgeTitleTxt}" aria-label="${badgeTitleTxt}">${typeof getNote === 'function' ? getNote(s.key || "-", state.t, { baseKey: s.key, keyTranspose: state.t }) : s.key}${player.getKeyBadgeArrowHtml()}</button>
                             <span id="stageCapoInfo" style="display:${state.c > 0 ? 'inline-block' : 'none'}; background-color:#e74c3c; color:#fff; padding:2px 6px; border-radius:4px; font-size:0.8rem; font-weight:bold; letter-spacing: 0.5px;">CAPO ${state.c}</span>
                             ${(() => {
                                 const pTrans = (typeof showingOriginal !== 'undefined' && showingOriginal) ? 0 : (parseInt(s.personal_transpose, 10) || 0);
                                 const ptLabel = typeof t === 'function' ? t('lbl_stage_personal_trans', 'Τόνος') : 'Τόνος';
                                 const ptSign = pTrans > 0 ? '+' : '−';
                                 return `<span id="stagePersonalTransInfo" class="stage-personal-trans-pill" style="display:${pTrans !== 0 ? 'inline-block' : 'none'};">${ptLabel} ${ptSign}${Math.abs(pTrans)}</span>`;
                             })()}
                             <button id="btnToggleView" onclick="toggleViewMode()"></button>
                             ${versionClusterHtml}
                         </div>
                         ${noteBtnHtml}
                    </div>
                </div>
            </div>`;

            const compactBand = document.getElementById('compactBarBand');
            if (compactBand) {
                compactBand.textContent = (isBandCtx && activeGroup && activeGroup.name) ? `👥 ${activeGroup.name}` : '';
                compactBand.style.display = (isBandCtx && activeGroup && activeGroup.name) ? 'inline-flex' : 'none';
            }
            const compactTwinWarn = document.getElementById('compactBarTwinWarn');
            if (compactTwinWarn) {
                compactTwinWarn.style.display = hasTwinDiff ? 'inline-flex' : 'none';
                if (hasTwinDiff) compactTwinWarn.title = t('title_diverged_one', 'Αποκλίνει από τη μπάντα — η έκδοσή σας διαφέρει');
            }
            const compactTitle = document.getElementById('compactBarTitle');
            if (compactTitle) compactTitle.textContent = s.title || '';
            const compactKey = document.getElementById('compactBarKey');
            if (compactKey) {
                const keyTxt = (typeof getNote === 'function' && s.key) ? getNote(s.key, state.t, { baseKey: s.key, keyTranspose: state.t }) : (s.key || '');
                compactKey.textContent = keyTxt;
                compactKey.style.display = keyTxt ? 'inline-block' : 'none';
            }
            const compactBpm = document.getElementById('compactBarBpm');
            if (compactBpm) {
                const bpmParts = [];
                if (s.meter || s.time_signature) bpmParts.push(s.meter || s.time_signature);
                if (s.bpm) bpmParts.push(s.bpm);
                const bpmTxt = bpmParts.join(' · ');
                compactBpm.textContent = bpmTxt;
                compactBpm.style.display = bpmTxt ? 'inline-block' : 'none';
            }
        }

        const vidBox = document.getElementById('video-sidebar-container');
        const embedBox = document.getElementById('video-embed-box');
        if (vidBox && embedBox) {
            if (s.video && s.video.trim() !== '') {
                const ytId = (typeof getYoutubeId === 'function') ? getYoutubeId(s.video) : null;
                player._syncPipButton(!!ytId);
                if (ytId) {
                    const ytStart = (typeof getYoutubeStart === 'function') ? getYoutubeStart(s.video) : 0;
                    if (player.isVideoPiPOpen()) {
                        player._updatePiPTitle(s.title || 'YouTube');
                        player._renderVideoPipPlaceholder(embedBox);
                        player.loadYoutubeVideo(ytId, ytStart, { inPiP: true });
                    } else {
                        player.loadYoutubeVideo(ytId, ytStart, { inPiP: false });
                    }
                } else {
                    if (player.isVideoPiPOpen()) {
                        player.closeVideoPiP({ skipReturn: true });
                    }
                    if (ytPlayerInstance && typeof ytPlayerInstance.destroy === 'function') {
                        try { ytPlayerInstance.destroy(); } catch(e) {}
                        ytPlayerInstance = null;
                    }
                    _currentYtState = { ytId: null, startSec: 0, title: '' };
                    embedBox.innerHTML = player.getMediaEmbedHtml(s.video);
                }
                vidBox.style.display = 'block';
            } else {
                player._syncPipButton(false);
                if (player.isVideoPiPOpen()) {
                    player.closeVideoPiP({ skipReturn: true });
                }
                vidBox.style.display = 'none';
                if (ytPlayerInstance && typeof ytPlayerInstance.destroy === 'function') {
                    try { ytPlayerInstance.destroy(); } catch(e) {}
                    ytPlayerInstance = null;
                }
                _currentYtState = { ytId: null, startSec: 0, title: '' };
            }
        }

        if(typeof renderRecordingsList === 'function') renderRecordingsList(s.recordings || []); 
        if(typeof renderAttachmentsList === 'function') renderAttachmentsList(s.attachments || []);
        if(typeof renderRhythmsList === 'function') renderRhythmsList(s.rhythms || []);
       
        if (typeof updateTransDisplay === 'function') {
            updateTransDisplay();
        } else {
            const tTxt = (state.t > 0 ? "+" : "") + state.t;
            const tMod = Boolean(state.t);
            const cMod = Boolean(state.c);
            [document.getElementById('val-t'), document.getElementById('drawer-val-t')].forEach(el => {
                if (!el) return;
                el.innerText = tTxt;
                el.classList.toggle('is-modified', tMod);
                const box = el.closest('.stepper');
                if (box) box.classList.toggle('is-modified', tMod);
            });
            [document.getElementById('val-c'), document.getElementById('drawer-val-c')].forEach(el => {
                if (!el) return;
                el.innerText = state.c;
                el.classList.toggle('is-modified', cMod);
                const box = el.closest('.stepper');
                if (box) box.classList.toggle('is-modified', cMod);
            });
        }
        player.syncSplitButtons();
        player.syncViewModeButtons();
        if (typeof player.syncDrawerControlsState === 'function') player.syncDrawerControlsState();

        var split = { fixed: "", scroll: s.body || "" }; 
        if (!isLyricsMode && typeof splitSongBody === 'function') {
            split = splitSongBody(s.body || "");
        }
        
        // Το τραγούδι περνιέται ρητά: η renderArea χρειάζεται την τονικότητά του
        // για να ορθογραφήσει σωστά τις μεταφερμένες συγχορδίες (δίεση ή ύφεση).
        player.renderArea('fixed-container', split.fixed, s);
        player.renderArea('scroll-container', split.scroll, s);
        
        const fixedEl = document.getElementById('fixed-container');
        if (fixedEl) {
            fixedEl.style.display = split.fixed ? 'block' : 'none';
        }
        updateToggleButton(s); 
        if (typeof GuitarChordsUI !== 'undefined') {
            GuitarChordsUI.scanAndRender(s);
        }
        if (window.PlayedSet) {
            window.PlayedSet.paintCounters();
        }
        if (typeof updateOfflineState === 'function') updateOfflineState();
        if (typeof player.applyAutoFit === 'function') {
            player.applyAutoFit();
        }
        // Αν το τραγούδι χωράει ολόκληρο στην οθόνη (χωρίς κύλιση), ανοίγουμε την κεφαλίδα· αλλιώς συμπαγής μπάρα.
        // Εξαίρεση: όταν γίνεται ανανέωση επί τόπου στο ίδιο τραγούδι (π.χ. πάτημα .key-badge για key/capo),
        // ΔΕΝ κλείνουμε την κεφαλίδα αν την έχει ανοίξει ο χρήστης.
        if (typeof isMobileView === 'function' && isMobileView() && !document.body.classList.contains('play-mode')) {
            if (!_preserveStageHeaderState && s.id !== _lastAutoHeaderSongId) {
                _lastAutoHeaderSongId = s.id;
                document.body.classList.add('stage-tools-open');
                const sc = document.getElementById('scroll-container');
                const fc = document.getElementById('fixed-container');
                const scFits = !sc || sc.scrollHeight <= sc.clientHeight + 2;
                const fcFits = !fc || fc.style.display === 'none' || fc.scrollHeight <= fc.clientHeight + 2;
                if (!scFits || !fcFits) {
                    document.body.classList.remove('stage-tools-open');
                }
            }
            if (typeof window.updateCompactExpandArrow === 'function') window.updateCompactExpandArrow();
        }
        if (typeof FloatingTools !== 'undefined' && typeof FloatingTools.clampAllToViewport === 'function') {
            FloatingTools.clampAllToViewport();
        }
    };

    player.getMediaEmbedHtml = function(url) {
        if (!url) return '';
        if (typeof getYoutubeId === 'function') {
            const ytId = getYoutubeId(url);
            if (ytId) {
                const startSec = (typeof getYoutubeStart === 'function') ? getYoutubeStart(url) : 0;
                const startQuery = startSec > 0 ? `?start=${startSec}` : '';
                return `<iframe src="https://www.youtube.com/embed/${ytId}${startQuery}" frameborder="0" allowfullscreen style="width:100%; height:100%; position:absolute; top:0; left:0; border-radius: 8px;"></iframe>`;
            }
        }
        const spotifyRegex = /spotify\.com\/(track|album|playlist)\/([a-zA-Z0-9]+)/;
        const spotMatch = url.match(spotifyRegex);
        if (spotMatch) {
            const type = spotMatch[1];
            const id = spotMatch[2];
            return `<iframe src="https://open.spotify.com/embed/${type}/${id}" width="100%" height="100%" frameborder="0" allowtransparency="true" allow="encrypted-media" style="border-radius: 8px; position:absolute; top:0; left:0;"></iframe>`;
        }
        if (url.includes('soundcloud.com')) {
            const encodedUrl = encodeURIComponent(url);
            return `<iframe width="100%" height="100%" scrolling="no" frameborder="no" allow="autoplay" src="https://w.soundcloud.com/player/?url=${encodedUrl}&color=%23ff5500&auto_play=false&hide_related=true&show_comments=false&show_user=false&show_reposts=false&show_teaser=false&visual=true" style="border-radius: 8px; position:absolute; top:0; left:0;"></iframe>`;
        }
        if (url.includes('music.apple.com')) {
            const appleUrl = url.replace('music.apple.com', 'embed.music.apple.com');
            return `<iframe allow="autoplay *; encrypted-media *; fullscreen *; clipboard-write" frameborder="0" height="100%" style="width:100%; overflow:hidden; background:transparent; border-radius:8px; position:absolute; top:0; left:0;" sandbox="allow-forms allow-popups allow-same-origin allow-scripts allow-storage-access-by-user-activation allow-top-navigation-by-user-activation" src="${appleUrl}"></iframe>`;
        }
        return `
            <div style="display:flex; align-items:center; justify-content:center; height:100%; width:100%; position:absolute; top:0; left:0; background:rgba(0,0,0,0.2); border-radius:8px; border: 1px dashed var(--border-color);">
                <a href="${url}" target="_blank" style="color:var(--accent); text-decoration:none; font-weight:bold; font-size: 0.9rem; padding: 10px 20px; border: 1px solid var(--accent); border-radius: 20px; transition: 0.2s transform;" onmouseover="this.style.transform='scale(1.05)'" onmouseout="this.style.transform='scale(1)'">
                    <i class="fas fa-external-link-alt"></i> ${t('btn_open_external')}
                </a>
            </div>
        `;
    };

    player.toggleCustomPlayer = function() {
        const audioCore = document.getElementById('masterAudio');
        if (!audioCore) return;
        
        if (audioCore.paused) {
            const delay = (typeof window.getEffectivePlayDelay === 'function') ? window.getEffectivePlayDelay() : 0;
            if (delay > 0 && typeof window.runPlayCountdown === 'function') {
                window.runPlayCountdown(delay, () => {
                    audioCore.play();
                }, () => {
                    audioCore.pause();
                });
            } else {
                audioCore.play();
            }
        } else {
            if (window.activePlayCountdown) {
                window.activePlayCountdown.cancel();
            }
            audioCore.pause();
        }
    };

    player.seekCustomPlayer = function(val) {
        const audioCore = document.getElementById('masterAudio');
        if (!audioCore || !audioCore.duration) return;
        audioCore.currentTime = audioCore.duration * (val / 100);
    };

    player.getMarkupDictionary = function() {
        return markupDictionary;
    };

    player.formatMarkup = function(text, song, options) {
        if (!text) return text;
        markupDictionary = {};
        markupCounter = 0;
        strumDictionary = {};
        strumCounter = 0;
        const opts = (options && typeof options === 'object') ? options : {};
        const isPrint = opts.mode === 'print';
        const lyricsOnly = !!(isPrint && opts.lyricsOnly);
        let transposeVal = (isPrint && typeof opts.transposeVal === 'number')
            ? opts.transposeVal
            : ((typeof state !== 'undefined' && state.t !== undefined) ? (state.t - state.c) : 0);
        const songTransposeForScore = (isPrint && typeof opts.songTranspose === 'number')
            ? opts.songTranspose
            : ((song && song.personal_transpose) ? (parseInt(song.personal_transpose, 10) || 0) : 0);
        const capoForScoreTab = (isPrint && typeof opts.capo === 'number')
            ? Math.max(0, opts.capo)
            : 0;
        let baseKey = (song && song.key) ? song.key : "-";
        const cRx = getChordRxStr();

        // 0. Clean any {define: ...} directives from rendered lyrics (§Σ7.2)
        text = text.replace(/\{define:.*?\}/gi, '');

        const escHtml = (str) => String(str == null ? '' : str)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        const atts = (song && Array.isArray(song.attachments)) ? song.attachments : [];

        function buildCommentPlaceholder(rawComment, trailing) {
            let commentText = String(rawComment || '').trim();
            if (!commentText) return '';
            if (lyricsOnly) {
                const cm = (typeof window !== 'undefined' && window.MNotesChordMarkup) ? window.MNotesChordMarkup : null;
                if (cm && typeof cm.stripChordsFromLine === 'function') {
                    commentText = cm.stripChordsFromLine(commentText, { stripTags: false }).replace(/\s{2,}/g, ' ').trim();
                } else {
                    commentText = commentText
                        .replace(new RegExp(`\\[(${cRx})\\]`, 'g'), '')
                        .replace(new RegExp(`!(${cRx})!`, 'g'), '')
                        .replace(/\s{2,}/g, ' ')
                        .trim();
                }
                if (!commentText) return '';
            } else {
                const cm = (typeof window !== 'undefined' && window.MNotesChordMarkup) ? window.MNotesChordMarkup : null;
                if (cm && typeof cm.tokenizeBangLine === 'function') {
                    commentText = cm.tokenizeBangLine(commentText).map(tok => {
                        if (tok.type === 'chord') {
                            let noteDisp = tok.chord;
                            if (typeof getNote === 'function') {
                                try { noteDisp = getNote(tok.chord, transposeVal, { baseKey: baseKey, keyTranspose: transposeVal }); } catch(e) {}
                            }
                            return `<span class="chord inline-chord" style="margin:0 3px;">${noteDisp}</span>`;
                        }
                        return tok.type === 'tag' ? tok.raw : tok.value;
                    }).join('');
                } else {
                    commentText = commentText.replace(new RegExp(`\\[(${cRx})\\]`, 'g'), (m, chord) => {
                        let noteDisp = chord;
                        if (typeof getNote === 'function') {
                            try { noteDisp = getNote(chord, transposeVal, { baseKey: baseKey, keyTranspose: transposeVal }); } catch(e) {}
                        }
                        return `<span class="chord inline-chord" style="margin:0 3px;">${noteDisp}</span>`;
                    });
                    commentText = commentText.replace(new RegExp(`!(${cRx})!`, 'g'), (m, chord) => {
                        let noteDisp = chord;
                        if (typeof getNote === 'function') {
                            try { noteDisp = getNote(chord, transposeVal, { baseKey: baseKey, keyTranspose: transposeVal }); } catch(e) {}
                        }
                        return `<span class="chord inline-chord" style="margin:0 3px;">${noteDisp}</span>`;
                    });
                }
            }
            const finalHtml = isPrint
                ? `<span class="print-cue">${commentText}</span>`
                : `<span class="stage-cue-pill"><i class="fas fa-info-circle"></i> <span>${commentText}</span></span>`;
            const placeholderId = `___CUE_${markupCounter++}___`;
            markupDictionary[placeholderId] = finalHtml;
            return placeholderId + trailing;
        }

        function buildStrumPlaceholder(rawPattern, trailing) {
            if (lyricsOnly) return trailing;
            const pattern = String(rawPattern || '');
            const visualStrum = pattern.trim().toUpperCase().split('').map(char => {
                if (char === 'D') return '<span style="margin:0 2px; font-weight:900;">↓</span>';
                if (char === 'U') return '<span style="margin:0 2px; font-weight:900;">↑</span>';
                if (char === 'X' || char === '*') return '<span style="margin:0 2px; color:var(--danger, #dc3545); font-weight:900;">✖</span>';
                if (char === ' ') return '<span style="margin:0 4px;"></span>';
                return `<span style="margin:0 2px; font-weight:bold;">${char}</span>`;
            }).join('');
            const finalHtml = isPrint
                ? `<span class="print-strum">${visualStrum}</span>`
                : `<span class="strum-inline" style="display:inline-block; background:var(--bg-panel, #eee); border:1px solid var(--border-color, #ccc); padding:2px 8px; border-radius:6px; margin:2px 5px; color:var(--text-main, #000); font-size:0.9rem; font-family:sans-serif; transform:translateY(-2px);"><i class="fas fa-guitar" style="color:var(--accent, #00ff00); margin-right:5px;"></i>${visualStrum}</span>`;
            const placeholderId = `___STRUM_${markupCounter++}___`;
            markupDictionary[placeholderId] = finalHtml;
            strumDictionary[placeholderId] = finalHtml;
            return placeholderId + trailing;
        }

        function buildScorePlaceholder(innerRaw, trailing) {
            if (lyricsOnly) return trailing === '\n' ? '\n' : '';
            const raw = String(innerRaw || '').trim();
            if (!raw) return '';
            const atMatch = raw.match(/^(.*?)\s+@([^\s@]+)$/);
            const scoreName = (atMatch ? atMatch[1] : raw).trim();
            const scoreId = atMatch ? atMatch[2].trim() : '';

            let matched = null;
            if (scoreId) {
                matched = atts.find(a => a && a.asset_id !== undefined && a.asset_id !== null && String(a.asset_id) === scoreId)
                    || atts.find(a => a && a.id !== undefined && a.id !== null && String(a.id) === scoreId);
            }
            if (!matched && scoreName) {
                const targetLower = scoreName.toLowerCase();
                const matchByName = (a) => {
                    if (!a || !a.name) return false;
                    const n = String(a.name).trim().toLowerCase();
                    return n === targetLower || n.replace(/\.abc$/i, '') === targetLower;
                };
                matched = atts.find(a => a && (typeof isAbcAttachment !== 'function' || isAbcAttachment(a)) && matchByName(a))
                    || atts.find(matchByName);
            }

            let finalHtml = '';
            if (!matched) {
                const disp = scoreName || scoreId || 'ABC';
                const missingMsg = (typeof t === 'function')
                    ? t('msg_missing_score', 'Λείπει η παρτιτούρα «{name}»').replace('{name}', escHtml(disp))
                    : `Λείπει η παρτιτούρα «${escHtml(disp)}»`;
                finalHtml = isPrint
                    ? `<div class="print-inline-abc print-inline-abc-missing">${missingMsg}</div>`
                    : `<div class="stage-inline-abc stage-inline-abc-missing"><i class="fas fa-exclamation-triangle"></i> <span>${missingMsg}</span></div>`;
            } else {
                const dispName = escHtml(String(matched.name || scoreName || 'ABC').replace(/\.abc$/i, ''));
                const safeUrl = escHtml(matched.url || '');
                const safeId = escHtml(matched.asset_id || matched.id || scoreId || '');
                const savedTr = parseInt(matched.transpose, 10) || 0;
                if (isPrint) {
                    const inlineAttr = matched.content ? ` data-print-abc-inline="${escHtml(matched.content)}"` : '';
                    const safeSongKey = escHtml(baseKey !== '-' ? baseKey : '');
                    finalHtml = `<div class="print-inline-abc" data-print-abc-url="${safeUrl}" data-print-abc-id="${safeId}" data-print-abc-title="${dispName}" data-print-abc-saved-tr="${savedTr}" data-print-abc-song-tr="${songTransposeForScore}" data-print-abc-capo="${capoForScoreTab}" data-print-abc-song-key="${safeSongKey}"${inlineAttr}><div class="print-inline-abc-title">${dispName}</div><div class="print-inline-abc-paper"></div></div>`;
                } else {
                    const inlineAttr = matched.content ? ` data-abc-inline="${escHtml(matched.content)}"` : '';
                    finalHtml = `<div class="stage-inline-abc is-clickable" data-abc-url="${safeUrl}" data-abc-id="${safeId}" data-abc-title="${dispName}" data-abc-transpose="${savedTr}"${inlineAttr} title="${escHtml(typeof t === 'function' ? t('title_tap_maximize', 'Πάτησε για μεγιστοποίηση') : 'Πάτησε για μεγιστοποίηση')}"><div class="stage-inline-abc-title"><span class="stage-inline-abc-title-main"><i class="fas fa-music"></i> <span>${dispName}</span></span><span class="stage-inline-abc-expand" aria-hidden="true"><i class="fas fa-expand"></i></span></div><div class="stage-inline-abc-paper"></div></div>`;
                }
            }

            const placeholderId = `___SCORE_${markupCounter++}___`;
            markupDictionary[placeholderId] = finalHtml;
            return placeholderId + trailing;
        }

        // ChordPro comments & strum tags (never conflict with !bang! chords)
        text = text.replace(/\{(?:comment|c):\s*([\s\S]*?)\}/gi, (match, p1) => buildCommentPlaceholder(p1, ' '));
        text = text.replace(/\{strum:\s*([^}]*?)\}/gi, (match, p1) => buildStrumPlaceholder(p1, ' '));

        const cmParser = (typeof window !== 'undefined' && window.MNotesChordMarkup) ? window.MNotesChordMarkup : null;
        if (cmParser && typeof cmParser.tokenizeBangLine === 'function') {
            text = text.split('\n').map(line => {
                const toks = cmParser.tokenizeBangLine(line);
                let out = '';
                for (let i = 0; i < toks.length; i++) {
                    const tok = toks[i];
                    if (tok.type === 'tag') {
                        if (tok.tag === 'com') out += buildCommentPlaceholder(tok.content, ' ');
                        else if (tok.tag === 'str' || tok.tag === 'strum') out += buildStrumPlaceholder(tok.content, ' ');
                        else if (tok.tag === 'score') out += buildScorePlaceholder(tok.content, ' ');
                        else out += tok.raw;
                    } else if (tok.type === 'chord') {
                        out += tok.raw;
                    } else {
                        out += tok.value;
                    }
                }
                return out;
            }).join('\n');
        } else {
            // Fallback if chord-markup.js is not loaded
            text = text.replace(/!com\s*(?::\s*)?([\s\S]*?)(?:!\/|$)/gi, (match, p1) => buildCommentPlaceholder(p1, match.endsWith('\n') ? '\n' : ' '));
            text = text.replace(/!(?:strum|str)\s*(?::\s*)?([^\n!]*?)(?:!\/|!|$|\n)/gi, (match, p1) => buildStrumPlaceholder(p1, match.endsWith('\n') ? '\n' : ' '));
            text = text.replace(/___STRUM_\d+___!/g, match => match.slice(0, -1));
            text = text.replace(/!score\s+([^\n]*?)\s*!\//gi, (match, innerRaw) => buildScorePlaceholder(innerRaw, match.endsWith('\n') ? '\n' : ' '));
        }

        return text;
    };

    player.formatStrumming = function(text) {
        return player.formatMarkup(text, null);
    };

    player.renderArea = function(elemId, text, song) {
        var container = document.getElementById(elemId);
        if (!container) return;

        container.innerHTML = ""; 
        if (!text) return;
        text = player.formatMarkup(text, song);
        const chordRx = getChordRxStr();

        var lines = text.split('\n'); 
        let currentSection = null;
        let currentSectionType = null;

        function renderRow(line, index, parent) {
            var row = document.createElement('div');
            let trimmed = line.trim();

            if (trimmed === '') {
                row.className = 'line-row'; 
                row.innerHTML = `<span class="lyric"> </span>`;
                parent.appendChild(row);
                return;
            }

            // Cue pill placeholder check (render directly without lyric wrapper)
            if (trimmed.startsWith('___CUE_') && trimmed.endsWith('___')) {
                row.className = 'line-row cue-row';
                row.innerHTML = trimmed;
                parent.appendChild(row);
                return;
            }

            // Inline ABC score placeholder check (full-width block row, never shrink-wrapped inside span.lyric)
            if (/^___SCORE_\d+___$/.test(trimmed)) {
                row.className = 'line-row score-row';
                row.innerHTML = trimmed;
                parent.appendChild(row);
                return;
            }

            const cm = (typeof window !== 'undefined' && window.MNotesChordMarkup) ? window.MNotesChordMarkup : null;
            let rawLyrics = (cm && typeof cm.stripChordsFromLine === 'function')
                ? cm.stripChordsFromLine(line)
                : line.replace(new RegExp(`\\[${chordRx}\\]`, 'g'), '').replace(new RegExp(`!${chordRx}!?`, 'g'), '');
            let hasText = /[\p{L}]/u.test(rawLyrics); 
            let isChordsOnly = !hasText;
            let rowClass = isChordsOnly ? 'line-row chords-only-row' : 'line-row';
            if (line.includes('|') && isChordsOnly) rowClass += ' chords-grid-row';
            row.className = rowClass;

            if ((line.indexOf('!') === -1 && line.indexOf('[') === -1) || (typeof isLyricsMode !== 'undefined' && isLyricsMode)) { 
                if (window.stageViewMode === 'cues') return;
                let pureText = line;
                if (typeof isLyricsMode !== 'undefined' && isLyricsMode) {
                    pureText = rawLyrics.replace(/\s{2,}/g, ' ').trim(); 
                }
                let safeText = pureText;
                row.innerHTML = `<span class="lyric">${(safeText && safeText.length > 0) ? safeText : " "}</span>`; 
            } else { 
                let rawTokens = [];
                if (cm && typeof cm.tokenizeBangLine === 'function') {
                    const toks = cm.tokenizeBangLine(line);
                    let pendingChord = null;
                    const flushPendingChord = () => {
                        if (pendingChord !== null) {
                            rawTokens.push({ chord: pendingChord, lyric: "" });
                            pendingChord = null;
                        }
                    };
                    toks.forEach(tok => {
                        if (tok.type === 'chord') {
                            flushPendingChord();
                            let noteDisp = tok.chord;
                            try {
                                if (typeof getNote === 'function' && typeof state !== 'undefined') {
                                    var _baseKey = (song && song.key) ? song.key : "-";
                                    noteDisp = getNote(tok.chord, state.t - state.c, { baseKey: _baseKey, keyTranspose: state.t - state.c });
                                }
                            } catch (err) {
                                console.error(
                                    '[RENDER] Αποτυχία μεταφοράς συγχορδίας «' + tok.chord + '» ' +
                                    '(γραμμή ' + (index + 1) + '):', err
                                );
                            }
                            pendingChord = noteDisp;
                        } else {
                            let textVal = tok.type === 'tag' ? tok.raw : tok.value;
                            let words = splitIntoWords(textVal);
                            if (words.length === 0) {
                                flushPendingChord();
                            } else {
                                if (pendingChord !== null) {
                                    rawTokens.push({ chord: pendingChord, lyric: words[0] });
                                    pendingChord = null;
                                    for (let j = 1; j < words.length; j++) {
                                        rawTokens.push({ chord: "", lyric: words[j] });
                                    }
                                } else {
                                    words.forEach(w => rawTokens.push({ chord: "", lyric: w }));
                                }
                            }
                        }
                    });
                    flushPendingChord();
                } else {
                    line = (typeof window !== 'undefined' && typeof window.normalizeChordMarkup === 'function')
                        ? window.normalizeChordMarkup(line)
                        : line.replace(new RegExp(`\\[${chordRx}\\][ ]?`, 'g'), "!$1 ").replace(new RegExp(`!${chordRx}![ ]?`, 'g'), "!$1 ");
                    var parts = line.split('!'); 
                    if (parts[0]) {
                        let words = splitIntoWords(parts[0]);
                        words.forEach(w => rawTokens.push({ chord: "", lyric: w }));
                    }
                    for (var i = 1; i < parts.length; i++) { 
                        var m = parts[i].match(new RegExp(`^${chordRx}\\s?(.*)`)); 
                        if (m) {
                            let chordRaw = m[1];
                            let lyricsRaw = m[2] || ""; 
                            let noteDisp = chordRaw;
                            try {
                                if (typeof getNote === 'function' && typeof state !== 'undefined') {
                                    var _baseKey2 = (song && song.key) ? song.key : "-";
                                    noteDisp = getNote(chordRaw, state.t - state.c, { baseKey: _baseKey2, keyTranspose: state.t - state.c });
                                }
                            } catch (err) {
                                console.error(
                                    '[RENDER] Αποτυχία μεταφοράς συγχορδίας «' + chordRaw + '» ' +
                                    '(γραμμή ' + (index + 1) + '):', err
                                );
                            }
                            let words = splitIntoWords(lyricsRaw);
                            if (words.length === 0) {
                                rawTokens.push({ chord: noteDisp, lyric: "" });
                            } else {
                                rawTokens.push({ chord: noteDisp, lyric: words[0] });
                                for (let j = 1; j < words.length; j++) {
                                    rawTokens.push({ chord: "", lyric: words[j] });
                                }
                            }
                        } else {
                            let words = splitIntoWords(parts[i] || "");
                            words.forEach(w => rawTokens.push({ chord: "", lyric: w }));
                        }
                    }
                }

                // Group adjacent tokens into word groups
                let groups = [];
                let currentGroup = [];
                rawTokens.forEach(t => {
                    if (currentGroup.length === 0) {
                        currentGroup.push(t);
                    } else {
                        let prev = currentGroup[currentGroup.length - 1];
                        let endsWithSpace = /\s$/.test(prev.lyric);
                        let startsWithSpace = /^\s/.test(t.lyric);
                        if (!endsWithSpace && !startsWithSpace) {
                            currentGroup.push(t);
                        } else {
                            groups.push(currentGroup);
                            currentGroup = [t];
                        }
                    }
                });
                if (currentGroup.length > 0) {
                    groups.push(currentGroup);
                }

                // Append groups to the row (with optional Cue-Words filtering: Ε3)
                const isCuesMode = (window.stageViewMode === 'cues' && !isChordsOnly);
                const renderGroups = isCuesMode
                    ? groups.filter(g => g.some(tok => tok.chord && tok.chord.trim() !== ''))
                    : groups;
                if (isCuesMode && renderGroups.length === 0) return;

                renderGroups.forEach((g, gIdx) => {
                    if (isCuesMode && gIdx > 0) {
                        const sep = document.createElement('span');
                        sep.className = 'cue-ellipsis';
                        sep.textContent = ' … ';
                        row.appendChild(sep);
                    }
                    if (g.length === 1) {
                        row.appendChild(player.createToken(g[0].chord, g[0].lyric, isChordsOnly));
                    } else {
                        let grpDiv = document.createElement('div');
                        grpDiv.className = 'token-group';
                        g.forEach(t => {
                            grpDiv.appendChild(player.createToken(t.chord, t.lyric, isChordsOnly));
                        });
                        row.appendChild(grpDiv);
                    }
                });
            } 
            parent.appendChild(row);
        }

        lines.forEach((line, index) => { 
            // Section tags checking
            // 1. Check Start of section: !cho, !ver, !bri, !tab (and legacy !soc, !sov, !sob, !sot or ChordPro)
            let startMatch = line.match(/(?:!(cho|ver|bri|tab)\b|!(soc|sov|sob|sot)\b!?|\{(soc|sov|sob|sot|start_of_chorus|start_of_verse|start_of_bridge|start_of_tab)\})/i);
            if (startMatch) {
                let rawTag = (startMatch[1] || startMatch[2] || startMatch[3] || '').toLowerCase();
                let sectionType = 'chorus';
                let sectionClass = 'chorus-section';
                let labelText = (typeof t === 'function' ? t('lbl_chorus') : null) || 'ΡΕΦΡΕΝ';
                let labelIcon = 'fa-redo';

                if (rawTag.includes('v') || rawTag.includes('verse')) {
                    sectionType = 'verse';
                    sectionClass = 'verse-section';
                    labelText = (typeof t === 'function' ? t('lbl_verse') : null) || 'ΚΟΥΠΛΕ';
                    labelIcon = 'fa-paragraph';
                } else if (rawTag.includes('b') || rawTag.includes('bridge')) {
                    sectionType = 'bridge';
                    sectionClass = 'bridge-section';
                    labelText = (typeof t === 'function' ? t('lbl_bridge') : null) || 'ΓΕΦΥΡΑ';
                    labelIcon = 'fa-link';
                } else if (rawTag.includes('t') || rawTag.includes('tab')) {
                    sectionType = 'tab';
                    sectionClass = 'tab-section';
                    labelText = 'TAB';
                    labelIcon = 'fa-bars';
                }

                currentSection = document.createElement('div');
                currentSection.className = `song-section ${sectionClass}`;
                if (sectionType === 'chorus') {
                    let lbl = document.createElement('div');
                    lbl.className = 'section-label';
                    lbl.innerHTML = `<i class="fas ${labelIcon}"></i> ${labelText}`;
                    currentSection.appendChild(lbl);
                }
                container.appendChild(currentSection);
                currentSectionType = sectionType;

                line = line.replace(/(?:!(?:cho|ver|bri|tab)\b\s*|!(?:soc|sov|sob|sot)\b!?\s*|\{(?:soc|sov|sob|sot|start_of_chorus|start_of_verse|start_of_bridge|start_of_tab)\}\s*)/gi, '').trim();
                if (line.length === 0) {
                    return;
                }
            }

            // 2. Check End of section: !/ or legacy !eoc!, !eov!, !eob!, !eot! or ChordPro
            if (/!\/|!(?:eoc|eov|eob|eot)\b!?|\{(?:eoc|eov|eob|eot|end_of_chorus|end_of_verse|end_of_bridge|end_of_tab)\}/i.test(line)) {
                let stripped = line.replace(/\s*(!\/|!(?:eoc|eov|eob|eot)\b!?|\{(?:eoc|eov|eob|eot|end_of_chorus|end_of_verse|end_of_bridge|end_of_tab)\})\s*$/gi, '').trim();
                if (stripped.length > 0) {
                    renderRow(stripped, index, currentSection || container);
                }
                currentSection = null;
                currentSectionType = null;
                return;
            }

            renderRow(line, index, currentSection || container);
        }); 

        let finalHtmlContent = container.innerHTML;
        Object.keys(markupDictionary).forEach(placeholder => {
            finalHtmlContent = finalHtmlContent.replace(placeholder, markupDictionary[placeholder]);
        });
        container.innerHTML = finalHtmlContent;
        if (typeof player.renderInlineAbcScores === 'function') {
            player.renderInlineAbcScores(container);
        }
    };

    const _inlineAbcTextCache = {};
    player.fetchInlineAbcText = function(url) {
        if (!url) return Promise.reject(new Error('Missing URL'));
        if (_inlineAbcTextCache[url]) {
            return Promise.resolve(_inlineAbcTextCache[url]);
        }
        if (url.startsWith('local://') && typeof window.soloGetLocalAssetText === 'function') {
            return window.soloGetLocalAssetText(url).then(txt => {
                if (!txt) throw new Error('Empty local ABC');
                _inlineAbcTextCache[url] = txt;
                return txt;
            });
        }
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            const err = new Error('OFFLINE');
            err.code = 'OFFLINE';
            return Promise.reject(err);
        }
        return fetch(url, { cache: 'no-cache' }).then(r => {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.text();
        }).then(txt => {
            _inlineAbcTextCache[url] = txt;
            return txt;
        });
    };

    player.getCachedInlineAbcText = function(url) {
        return (url && _inlineAbcTextCache[url]) ? _inlineAbcTextCache[url] : null;
    };

    player.clearInlineAbcCache = function(url) {
        if (url) {
            delete _inlineAbcTextCache[url];
            return;
        }
        Object.keys(_inlineAbcTextCache).forEach(k => {
            delete _inlineAbcTextCache[k];
        });
    };
    window.clearInlineAbcCache = player.clearInlineAbcCache;
    function getStageAbcTransposeParams(el) {
        const savedVt = el ? (parseInt(el.getAttribute('data-abc-transpose'), 10) || 0) : 0;
        const curSong = (typeof currentSongId !== 'undefined' && currentSongId && typeof library !== 'undefined' && Array.isArray(library))
            ? library.find(x => x && x.id === currentSongId)
            : null;
        if (typeof window.buildAbcScoreRenderSpec === 'function') {
            return window.buildAbcScoreRenderSpec({ savedVt, songKey: curSong ? (curSong.key || '') : '' });
        }
        const songTr = (typeof state !== 'undefined' && state) ? (parseInt(state.t, 10) || 0) : 0;
        const capo = Math.max(0, (typeof state !== 'undefined' && state) ? (parseInt(state.c, 10) || 0) : 0);
        return {
            savedVt,
            songTr,
            stageVt: songTr,
            capo,
            totalVt: savedVt + songTr,
            songKey: curSong ? (curSong.key || '') : ''
        };
    }

    function paintInlineAbc(paper, el, container, abcText, vtInput) {
        if (!paper || !document.body.contains(paper)) return;
        const tp = (typeof vtInput === 'object' && vtInput !== null)
            ? vtInput
            : { totalVt: parseInt(vtInput, 10) || 0, stageVt: parseInt(vtInput, 10) || 0, capo: 0, songKey: '' };
        const prep = (typeof window.prepareAbcRender === 'function')
            ? window.prepareAbcRender(abcText, tp.totalVt, tp.prepOpts || { songKey: tp.songKey, chordSemitones: tp.stageVt })
            : { text: abcText, visualTranspose: tp.totalVt || 0 };
        const renderText = prep.text;
        if (typeof ABCJS === 'undefined') {
            paper.textContent = renderText;
            return;
        }
        const cw = Math.floor(paper.clientWidth || el.clientWidth || container.clientWidth || 320);
        const staffW = Math.max(180, cw - 28);
        const renderOptions = {
            responsive: 'resize',
            paddingleft: 2,
            paddingright: 6,
            add_classes: true,
            staffwidth: staffW
        };
        if (prep.visualTranspose) renderOptions.visualTranspose = prep.visualTranspose;
        if (typeof window.renderAbcWithTab === 'function') {
            window.renderAbcWithTab(paper.id, renderText, renderOptions, { capo: tp.capo || 0 });
        } else {
            ABCJS.renderAbc(paper.id, renderText, renderOptions);
        }
        paper.dataset.renderedWidth = String(cw);
    }

    player.renderInlineAbcScores = function(container) {
        if (!container || typeof container.querySelectorAll !== 'function') return;
        const nodes = container.querySelectorAll('.stage-inline-abc[data-abc-url], .stage-inline-abc[data-abc-inline]');
        if (!nodes.length) return;

        nodes.forEach((el, idx) => {
            const paper = el.querySelector('.stage-inline-abc-paper');
            if (!paper) return;
            if (!paper.id) paper.id = `stage-inline-abc-paper-${Date.now()}-${idx}`;
            const inlineText = el.getAttribute('data-abc-inline');
            const url = el.getAttribute('data-abc-url') || '';
            const title = el.getAttribute('data-abc-title') || 'Score';
            const abcId = el.getAttribute('data-abc-id') || '';
            const savedTr = parseInt(el.getAttribute('data-abc-transpose'), 10) || 0;

            let loadedAbc = '';
            const renderCurrent = (abcText) => {
                loadedAbc = abcText;
                el._loadedAbcText = abcText;
                requestAnimationFrame(() => paintInlineAbc(paper, el, container, abcText, getStageAbcTransposeParams(el)));
            };

            if (!el._clickBound) {
                el._clickBound = true;
                el.addEventListener('click', (ev) => {
                    ev.stopPropagation();
                    if (typeof window.showScoreInLayer === 'function') {
                        window.showScoreInLayer(url, title, {
                            id: abcId,
                            asset_id: abcId,
                            name: title,
                            url,
                            category: 'score',
                            transpose: parseInt(el.getAttribute('data-abc-transpose'), 10) || savedTr,
                            content: loadedAbc || inlineText || ''
                        }, { openedFrom: 'inline' });
                    }
                });
            }

            if (typeof ResizeObserver !== 'undefined' && !el._resizeObserved) {
                el._resizeObserved = true;
                let lastW = Math.floor(paper.clientWidth || 0);
                let resizeTimer = null;
                const ro = new ResizeObserver(() => {
                    if (!el._loadedAbcText) return;
                    const nw = Math.floor(paper.clientWidth || 0);
                    if (nw >= 120 && Math.abs(nw - lastW) > 12) {
                        lastW = nw;
                        clearTimeout(resizeTimer);
                        resizeTimer = setTimeout(() => {
                            paintInlineAbc(paper, el, container, el._loadedAbcText, getStageAbcTransposeParams(el));
                        }, 200);
                    }
                });
                ro.observe(paper);
            }

            if (inlineText) {
                renderCurrent(inlineText);
            } else if (url) {
                player.fetchInlineAbcText(url).then(txt => {
                    if (txt) renderCurrent(txt);
                }).catch(err => {
                    console.warn('[InlineABC] Failed to load score:', url, err);
                });
            }
        });
    };

    player.createToken = function(c, l, isChordsOnly) { 
        var d = document.createElement('div'); 
        d.className = 'token'; 
        let safeLyric = l || "";
        if (isChordsOnly) {
            d.innerHTML = `<span class="chord inline-chord">${c || ""}${safeLyric}</span>`;
        } else {
            let chordHtml = (c && c.trim() !== "") ? `<span class="chord">${c}</span>` : `<span class="chord empty"> </span>`;
            let lyricHtml = `<span class="lyric">${safeLyric !== "" ? safeLyric : " "}</span>`;
            d.innerHTML = chordHtml + lyricHtml; 
        }
        return d; 
    };

    player.applyAutoFit = function() {
        const enabled = (typeof userSettings !== 'undefined' && !!userSettings.autoFitLyrics);
        if (!enabled) {
            if (document.documentElement.dataset.autoFitApplied === '1') {
                document.documentElement.style.removeProperty('--lyric-size');
                delete document.documentElement.dataset.autoFitApplied;
            }
            return;
        }
        const containers = ['scroll-container', 'fixed-container']
            .map(id => document.getElementById(id))
            .filter(el => el && el.clientWidth > 0);
        if (containers.length === 0) return;

        let px = 20.8;
        const minPx = 13;
        document.documentElement.dataset.autoFitApplied = '1';

        function anyRowWraps() {
            for (const c of containers) {
                const rows = c.querySelectorAll('.line-row');
                for (const row of rows) {
                    const tokens = row.querySelectorAll('.token, .token-group');
                    if (tokens.length < 2) continue;
                    const firstTop = tokens[0].getBoundingClientRect().top;
                    const lastTop = tokens[tokens.length - 1].getBoundingClientRect().top;
                    if (lastTop - firstTop > 6) return true;
                }
            }
            return false;
        }

        document.documentElement.style.setProperty('--lyric-size', px + 'px');
        while (px > minPx && anyRowWraps()) {
            px = Math.max(minPx, px - 0.5);
            document.documentElement.style.setProperty('--lyric-size', px + 'px');
        }
    };

    window.stageViewMode = window.stageViewMode || 'full';

    player.toggleLyricsMode = function() {
        const order = ['full', 'lyrics', 'cues'];
        const curIdx = order.indexOf(window.stageViewMode || 'full');
        const nextMode = order[(curIdx + 1) % order.length];
        window.stageViewMode = nextMode;
        isLyricsMode = (nextMode === 'lyrics');

        document.body.classList.toggle('lyrics-only', nextMode === 'lyrics');
        document.body.classList.toggle('cues-only', nextMode === 'cues');

        if (typeof showToast === 'function') {
            if (nextMode === 'lyrics') showToast(t('msg_lyrics_on', 'Μόνο στίχοι'));
            else if (nextMode === 'cues') showToast(t('mode_cues_only', 'Λέξεις-οδηγοί'));
            else showToast(t('msg_lyrics_off', 'Πλήρες'));
        }
        player.syncViewModeButtons();
        if (currentSongId && typeof library !== 'undefined') {
            const s = library.find(x => x.id === currentSongId);
            if (s) player.render(s);
        }
    };


    // 🚀 [V2.1.8] Ephemeral per-song split override toggle
    player.toggleSongSplit = function() {
        const isSplit = player.getSplitState().isSplit;
        
        if (isSplit) {
            window.songSplitOverride = 'force_single';
            showToast(typeof t === 'function' ? t('msg_view_single', "Ενιαία προβολή (Προσωρινά) 📄") : "Ενιαία προβολή (Προσωρινά) 📄");
        } else {
            window.songSplitOverride = 'force_split';
            showToast(typeof t === 'function' ? t('msg_view_split', "Προβολή στηλών (Προσωρινά) 🗂️") : "Προβολή στηλών (Προσωρινά) 🗂️");
        }
        
        player.syncSplitButtons();
        if (currentSongId) {
            const s = library.find(x => x.id === currentSongId);
            if (s) player.render(s);
        }
    };

    let _currentYtState = { ytId: null, startSec: 0, title: '' };
    const PIP_SIZE_KEY = 'mnotes_pip_video_size';
    let _pipWin = null;
    let _pipIframe = null;
    let _pipFrameReady = false;
    let _pipPendingLoad = null;
    let _pipLastState = { time: 0, playing: false };
    let _pipSkipNextCountdown = false;
    let _pipAllowedPlay = false;
    let _pipHasCompletedInitialStart = false;
    let _pipClosing = false;
    let _pipBeforeUnloadBound = false;

    player._postToPiP = function(payload) {
        try {
            if (_pipIframe && _pipIframe.contentWindow) {
                _pipIframe.contentWindow.postMessage(payload, window.location.origin);
                return true;
            }
        } catch (_e) {}
        return false;
    };

    player._sendPiPLoad = function(ytId, startSec, autoResume, skipCountdown) {
        const startNum = Number(startSec);
        const cleanStart = (Number.isFinite(startNum) && startNum > 0) ? startNum : 0;
        _pipLastState = { time: cleanStart, playing: !!autoResume };
        _pipSkipNextCountdown = !!(skipCountdown && autoResume);
        _pipAllowedPlay = !!autoResume;
        _pipHasCompletedInitialStart = cleanStart > 0;
        const msg = { type: 'load', videoId: ytId, start: cleanStart, play: !!autoResume };
        if (_pipFrameReady && _pipIframe && _pipIframe.contentWindow) {
            _pipPendingLoad = null;
            player._postToPiP(msg);
        } else {
            _pipPendingLoad = msg;
        }
    };

    player._cancelPiPCountdown = function(shouldPlay) {
        player._postToPiP({ type: 'cancelCountdown', play: !!shouldPlay });
        if (window.activePlayCountdown && window.activePlayCountdown._isPip) {
            window.activePlayCountdown = null;
        }
    };

    player._onPiPMessage = function(event) {
        if (!event || event.origin !== window.location.origin) return;
        const data = event.data;
        if (!data || typeof data !== 'object' || data.source !== 'mnotes-pip-video') return;
        if (_pipIframe && event.source && _pipIframe.contentWindow && event.source !== _pipIframe.contentWindow) return;

        const ev = data.event;
        if (ev === 'frameLoaded') {
            _pipFrameReady = true;
            if (_pipPendingLoad) {
                const msg = _pipPendingLoad;
                _pipPendingLoad = null;
                player._postToPiP(msg);
            }
            return;
        }
        if (ev === 'ready' || ev === 'state') {
            if (Number.isFinite(Number(data.time)) && Number(data.time) >= 0) {
                _pipLastState.time = Number(data.time);
            }
            if (typeof data.playing === 'boolean') {
                _pipLastState.playing = data.playing;
            }
            return;
        }
        if (ev === 'ended') {
            if (Number.isFinite(Number(data.time)) && Number(data.time) >= 0) {
                _pipLastState.time = Number(data.time);
            }
            _pipLastState.playing = false;
            return;
        }
        if (ev === 'stateChange') {
            const st = Number(data.state);
            if (Number.isFinite(Number(data.time)) && Number(data.time) >= 0) {
                _pipLastState.time = Number(data.time);
            }
            _pipLastState.playing = (st === 1);
            if (st === 1) {
                if (_pipSkipNextCountdown) {
                    _pipSkipNextCountdown = false;
                    _pipHasCompletedInitialStart = true;
                    _pipAllowedPlay = false;
                    return;
                }
                const delay = (typeof window.getEffectivePlayDelay === 'function') ? window.getEffectivePlayDelay() : 0;
                if (delay > 0 && !_pipAllowedPlay) {
                    player._postToPiP({ type: 'pause' });
                    _pipLastState.playing = false;
                    const hint = (typeof t === 'function') ? t('msg_tap_start_now', 'Πάτημα για άμεση εκκίνηση') : 'Πάτημα για άμεση εκκίνηση';
                    player._postToPiP({ type: 'countdown', seconds: delay, hint });
                    window.activePlayCountdown = {
                        _isPip: true,
                        complete: () => {
                            _pipHasCompletedInitialStart = true;
                            _pipAllowedPlay = true;
                            player._cancelPiPCountdown(true);
                        },
                        cancel: () => {
                            _pipAllowedPlay = false;
                            player._cancelPiPCountdown(false);
                        }
                    };
                } else {
                    _pipHasCompletedInitialStart = true;
                    _pipAllowedPlay = false;
                }
            } else if (st === 2) {
                _pipAllowedPlay = false;
            }
            return;
        }
        if (ev === 'countdownDone' || ev === 'countdownClick') {
            _pipHasCompletedInitialStart = true;
            _pipAllowedPlay = true;
            window.activePlayCountdown = null;
            player._postToPiP({ type: 'play' });
            return;
        }
        if (ev === 'error') {
            console.warn('[PiP] YouTube error code:', data.code);
            if (Number.isFinite(Number(data.time)) && Number(data.time) >= 0) {
                _pipLastState.time = Number(data.time);
            }
            const errMsg = (typeof t === 'function') ? t('msg_video_pip_error', 'Το βίντεο δεν παίζει σε PiP') : 'Το βίντεο δεν παίζει σε PiP';
            player.closeVideoPiP();
            if (typeof showToast === 'function') showToast(errMsg, 'warning');
        }
    };

    player._readPipSize = function() {
        try {
            const raw = localStorage.getItem(PIP_SIZE_KEY);
            if (raw) {
                const p = JSON.parse(raw);
                const w = Number(p && p.width);
                const h = Number(p && p.height);
                if (Number.isFinite(w) && w >= 240 && Number.isFinite(h) && h >= 160) {
                    return { width: Math.round(w), height: Math.round(h) };
                }
            }
        } catch (_e) {}
        return { width: 400, height: 260 };
    };

    player._savePipSize = function(win) {
        if (!win || win.closed) return;
        try {
            const w = Math.round(win.innerWidth || win.outerWidth || 0);
            const h = Math.round(win.innerHeight || win.outerHeight || 0);
            if (w >= 240 && h >= 160) {
                localStorage.setItem(PIP_SIZE_KEY, JSON.stringify({ width: w, height: h }));
            }
        } catch (_e) {}
    };

    player._syncPipButton = function(hasYt) {
        const btn = document.getElementById('btnPipVideo');
        if (!btn) return;
        const supported = (typeof window !== 'undefined' && 'documentPictureInPicture' in window);
        btn.style.display = (supported && hasYt) ? 'inline-flex' : 'none';
    };

    player.isVideoPiPOpen = function() {
        return !!(_pipWin && !_pipWin.closed);
    };

    player._updatePiPTitle = function(titleText) {
        if (!player.isVideoPiPOpen()) return;
        try {
            const el = _pipWin.document.getElementById('pip-song-title');
            if (el) el.textContent = String(titleText || 'YouTube');
            _pipWin.document.title = `${String(titleText || 'YouTube')} — mNotes PiP`;
        } catch (_e) {}
    };

    player._renderVideoPipPlaceholder = function(embedBox) {
        if (!embedBox) return;
        const msg = (typeof t === 'function') ? t('msg_video_in_pip', 'Παίζει σε PiP') : 'Παίζει σε PiP';
        const btnLbl = (typeof t === 'function') ? t('btn_video_pip_return', 'Επιστροφή στο mNotes') : 'Επιστροφή στο mNotes';
        const esc = (typeof window.escHtml === 'function') ? window.escHtml : (v => String(v || ''));
        embedBox.innerHTML = `
            <div class="video-pip-placeholder">
                <span><i class="fab fa-youtube" style="color:#ff0000;" aria-hidden="true"></i> ${esc(msg)}</span>
                <button type="button" id="btnReturnFromPip" onclick="if(window.mNotes?.ui?.player?.closeVideoPiP) window.mNotes.ui.player.closeVideoPiP();">
                    ${esc(btnLbl)}
                </button>
            </div>
        `;
    };

    player._setupPiPDocument = function(win, titleText) {
        const doc = win.document;
        const esc = (typeof window.escHtml === 'function') ? window.escHtml : (v => String(v || ''));
        const safeTitle = esc(String(titleText || 'YouTube'));
        const retLbl = esc(typeof t === 'function' ? t('btn_video_pip_return', 'Επιστροφή στο mNotes') : 'Επιστροφή στο mNotes');
        const pipUrl = new URL('pip-video.html', window.location.href).href;
        doc.title = `${String(titleText || 'YouTube')} — mNotes PiP`;
        doc.head.innerHTML = `
            <style>
                * { box-sizing: border-box; margin: 0; padding: 0; }
                html, body { width: 100%; height: 100%; overflow: hidden; background: #0b0f19; color: #f8fafc; font-family: system-ui, -apple-system, sans-serif; display: flex; flex-direction: column; }
                .pip-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 4px 8px; background: #111827; border-bottom: 1px solid rgba(255,255,255,0.12); flex-shrink: 0; min-height: 28px; }
                .pip-title { font-size: 12px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
                .pip-ret-btn { background: transparent; border: 1px solid rgba(255,255,255,0.28); color: #f8fafc; border-radius: 4px; padding: 2px 8px; font-size: 11px; font-weight: 600; cursor: pointer; white-space: nowrap; flex-shrink: 0; }
                .pip-ret-btn:hover { background: #22c55e; border-color: #22c55e; color: #000; }
                .pip-stage { position: relative; flex: 1; width: 100%; height: 100%; background: #000; overflow: hidden; }
                .pip-stage iframe { width: 100%; height: 100%; border: 0; display: block; }
            </style>
        `;
        doc.body.innerHTML = `
            <div class="pip-bar">
                <span class="pip-title" id="pip-song-title" title="${safeTitle}">${safeTitle}</span>
                <button type="button" class="pip-ret-btn" id="pip-return-btn">${retLbl}</button>
            </div>
            <div class="pip-stage" id="pip-video-box">
                <iframe id="pip-video-iframe" src="${esc(pipUrl)}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
            </div>
        `;
        _pipIframe = doc.getElementById('pip-video-iframe');
        _pipFrameReady = false;
        const retBtn = doc.getElementById('pip-return-btn');
        if (retBtn) {
            retBtn.addEventListener('click', () => player.closeVideoPiP());
        }
    };

    player.openVideoPiP = async function() {
        if (typeof window === 'undefined' || !('documentPictureInPicture' in window)) return false;
        if (player.isVideoPiPOpen()) return true;

        if (!_currentYtState.ytId) {
            const s = (typeof currentSongId !== 'undefined' && typeof library !== 'undefined') ? library.find(x => x.id === currentSongId) : null;
            const ytId = (s && s.video && typeof getYoutubeId === 'function') ? getYoutubeId(s.video) : null;
            if (!ytId) return false;
            _currentYtState.ytId = ytId;
            _currentYtState.startSec = (typeof getYoutubeStart === 'function') ? getYoutubeStart(s.video) : 0;
            _currentYtState.title = s.title || 'YouTube';
        }

        const snap = player._captureYtPlayback();
        const size = player._readPipSize();
        let pipWin = null;
        try {
            pipWin = await window.documentPictureInPicture.requestWindow({ width: size.width, height: size.height });
        } catch (err) {
            console.warn('[PiP] requestWindow failed:', err);
            return false;
        }
        if (!pipWin) return false;

        _pipWin = pipWin;
        window._activeVideoPipWin = pipWin;
        const s = (typeof currentSongId !== 'undefined' && typeof library !== 'undefined') ? library.find(x => x.id === currentSongId) : null;
        const title = (s && s.title) || _currentYtState.title || 'YouTube';
        _currentYtState.title = title;

        pipWin.addEventListener('message', player._onPiPMessage);
        player._setupPiPDocument(pipWin, title);

        const embedBox = document.getElementById('video-embed-box');
        if (embedBox) player._renderVideoPipPlaceholder(embedBox);

        pipWin.addEventListener('resize', () => player._savePipSize(pipWin));
        pipWin.addEventListener('pagehide', () => {
            if (_pipClosing) return;
            player.closeVideoPiP({ fromPageHide: true });
        });

        if (!_pipBeforeUnloadBound) {
            _pipBeforeUnloadBound = true;
            window.addEventListener('beforeunload', () => {
                if (player.isVideoPiPOpen()) {
                    player.closeVideoPiP({ skipReturn: true });
                }
            });
        }

        if (ytPlayerInstance && typeof ytPlayerInstance.destroy === 'function') {
            try { ytPlayerInstance.destroy(); } catch (_e) {}
            ytPlayerInstance = null;
        }
        player.loadYoutubeVideo(_currentYtState.ytId, _currentYtState.startSec, {
            inPiP: true,
            resumeTime: snap.time,
            autoResume: snap.wasPlaying,
            skipCountdown: true
        });
        return true;
    };

    player.closeVideoPiP = function(opts) {
        if (_pipClosing) return false;
        const o = (opts && typeof opts === 'object') ? opts : {};
        const win = _pipWin;
        if (!win) {
            window._activeVideoPipWin = null;
            return false;
        }
        _pipClosing = true;
        try {
            if (!win.closed) player._savePipSize(win);
            const snap = { time: _pipLastState.time || 0, wasPlaying: !!_pipLastState.playing };
            const ytId = _currentYtState.ytId;
            const startSec = _currentYtState.startSec || 0;

            player._postToPiP({ type: 'destroy' });
            if (ytPlayerInstance && typeof ytPlayerInstance.destroy === 'function') {
                try { ytPlayerInstance.destroy(); } catch (_e) {}
                ytPlayerInstance = null;
            }
            if (window.activePlayCountdown && typeof window.activePlayCountdown.cancel === 'function') {
                try { window.activePlayCountdown.cancel(); } catch (_e) {}
            }

            try { win.removeEventListener('message', player._onPiPMessage); } catch (_e) {}
            _pipIframe = null;
            _pipFrameReady = false;
            _pipPendingLoad = null;
            _pipWin = null;
            window._activeVideoPipWin = null;
            if (!o.fromPageHide && !win.closed) {
                try { win.close(); } catch (_e) {}
            }

            if (!o.skipReturn && ytId) {
                player.loadYoutubeVideo(ytId, startSec, {
                    inPiP: false,
                    resumeTime: snap.time,
                    autoResume: snap.wasPlaying,
                    skipCountdown: true
                });
            }
        } finally {
            _pipClosing = false;
        }
        return true;
    };

    player._captureYtPlayback = function() {
        let time = 0;
        let wasPlaying = false;
        if (ytPlayerInstance) {
            try {
                if (typeof ytPlayerInstance.getCurrentTime === 'function') {
                    const c = Number(ytPlayerInstance.getCurrentTime());
                    if (Number.isFinite(c) && c >= 0) time = c;
                }
            } catch (_) {}
            try {
                if (typeof ytPlayerInstance.getPlayerState === 'function') {
                    wasPlaying = (ytPlayerInstance.getPlayerState() === 1);
                }
            } catch (_) {}
        }
        return { time, wasPlaying };
    };

    player.loadYoutubeVideo = function(ytId, startSec = 0, opts) {
        const o = (opts && typeof opts === 'object') ? opts : {};
        if (ytPlayerInstance && typeof ytPlayerInstance.destroy === 'function') {
            try {
                ytPlayerInstance.destroy();
            } catch(e) { console.warn("[YT] Destroy error:", e); }
            ytPlayerInstance = null;
        }
        allowedYtPlay = false;

        const startNum = Number(startSec);
        const initialStart = (Number.isFinite(startNum) && startNum > 0) ? Math.floor(startNum) : 0;
        const resumeNum = Number(o.resumeTime);
        const resumeTime = (Number.isFinite(resumeNum) && resumeNum > 0) ? resumeNum : 0;
        const autoResume = !!o.autoResume;
        let skipNextCountdown = !!o.skipCountdown && autoResume;
        let hasCompletedInitialStart = resumeTime > 0;

        const curSong = (typeof currentSongId !== 'undefined' && typeof library !== 'undefined') ? library.find(x => x.id === currentSongId) : null;
        _currentYtState = {
            ytId,
            startSec: initialStart,
            title: (curSong && curSong.title) || _currentYtState.title || 'YouTube'
        };

        const inPiP = !!(o.inPiP && player.isVideoPiPOpen());
        if (inPiP) {
            const startArg = resumeTime > 0 ? resumeTime : initialStart;
            player._sendPiPLoad(ytId, startArg, autoResume, skipNextCountdown);
            return;
        }
        const container = o.targetEl || document.getElementById('video-embed-box');
        if (!container) return;

        container.innerHTML = '<div id="yt-player-element" style="width:100%; height:100%; position:absolute; top:0; left:0; border-radius: 8px;"></div>';
        const safeGetCurrentTime = () => {
            if (!ytPlayerInstance || typeof ytPlayerInstance.getCurrentTime !== 'function') return null;
            try {
                const cur = Number(ytPlayerInstance.getCurrentTime());
                return Number.isFinite(cur) ? cur : null;
            } catch (_) {
                return null;
            }
        };

        const initPlayer = () => {
            const playerVars = {
                'autoplay': 0,
                'controls': 1,
                'rel': 0,
                'showinfo': 0
            };
            const startArg = resumeTime > 0 ? Math.floor(resumeTime) : initialStart;
            if (startArg > 0) {
                playerVars.start = startArg;
            }
            ytPlayerInstance = new YT.Player('yt-player-element', {
                videoId: ytId,
                playerVars,
                events: {
                    'onReady': () => {
                        if (resumeTime > 0 && ytPlayerInstance && typeof ytPlayerInstance.seekTo === 'function') {
                            try { ytPlayerInstance.seekTo(resumeTime, true); } catch(e) {}
                        }
                        if (autoResume && ytPlayerInstance && typeof ytPlayerInstance.playVideo === 'function') {
                            allowedYtPlay = true;
                            try { ytPlayerInstance.playVideo(); } catch(e) {}
                        }
                    },
                    'onStateChange': onPlayerStateChange
                }
            });
        };

        function onPlayerStateChange(event) {
            if (event.data === 1) {
                const delay = (typeof window.getEffectivePlayDelay === 'function') ? window.getEffectivePlayDelay() : 0;
                if (skipNextCountdown) {
                    skipNextCountdown = false;
                    hasCompletedInitialStart = true;
                    allowedYtPlay = false;
                    return;
                }
                if (delay > 0 && !allowedYtPlay) {
                    try {
                        ytPlayerInstance.pauseVideo();
                    } catch(e) { console.warn("[YT] Pause error:", e); }
                    
                    if (typeof window.runPlayCountdown === 'function') {
                        window.runPlayCountdown(delay, () => {
                            // Διατήρηση χρόνου έναρξης μετά από παύση/επανεκκίνηση αντίστροφης μέτρησης (452)
                            if (initialStart > 0 && !hasCompletedInitialStart) {
                                const cur = safeGetCurrentTime();
                                if ((cur === null || cur < initialStart) && ytPlayerInstance && typeof ytPlayerInstance.seekTo === 'function') {
                                    try { ytPlayerInstance.seekTo(initialStart, true); } catch(e) {}
                                }
                            }
                            hasCompletedInitialStart = true;
                            allowedYtPlay = true;
                            try {
                                ytPlayerInstance.playVideo();
                            } catch(e) { console.warn("[YT] Play error:", e); }
                        }, () => {
                            try {
                                ytPlayerInstance.pauseVideo();
                            } catch(e) { console.warn("[YT] Pause error:", e); }
                            allowedYtPlay = false;
                        });
                    }
                } else {
                    hasCompletedInitialStart = true;
                    allowedYtPlay = false;
                }
            } else if (event.data === 2) {
                allowedYtPlay = false;
            }
        }

        if (window.YT && window.YT.Player) {
            initPlayer();
        } else {
            if (!document.getElementById('yt-iframe-api-script')) {
                const tag = document.createElement('script');
                tag.id = 'yt-iframe-api-script';
                tag.src = "https://www.youtube.com/iframe_api";
                const firstScriptTag = document.getElementsByTagName('script')[0];
                firstScriptTag.parentNode.insertBefore(tag, firstScriptTag);
            }
            
            const checkYTApi = setInterval(() => {
                if (window.YT && window.YT.Player) {
                    clearInterval(checkYTApi);
                    initPlayer();
                }
            }, 100);
        }
    };

    // --- Aliases ---
    window.migratePlayDelaySettings = function() {
        if (typeof userSettings === 'undefined' || !userSettings) {
            return { playDelay: 0, playDelayEnabled: false, playDelaySeconds: 3 };
        }
        let norm;
        if (typeof window.AccountPrefs !== 'undefined' && typeof window.AccountPrefs.normalizePlayDelayGroup === 'function') {
            norm = window.AccountPrefs.normalizePlayDelayGroup(userSettings);
        } else {
            const hasNew = (typeof userSettings.playDelayEnabled === 'boolean' || userSettings.playDelaySeconds !== undefined);
            const rawLegacy = parseInt(userSettings.playDelay, 10);
            const legacy = Number.isFinite(rawLegacy) ? Math.min(15, Math.max(0, rawLegacy)) : 0;
            const rawSec = parseInt(userSettings.playDelaySeconds, 10);
            let sec = (Number.isFinite(rawSec) && rawSec >= 1 && rawSec <= 15) ? rawSec : 3;
            let enabled = !!userSettings.playDelayEnabled;
            if (!hasNew) {
                if (legacy > 0) { enabled = true; sec = legacy; }
                else { enabled = false; sec = 3; }
            } else if (legacy > 0 && (!enabled || sec !== legacy)) {
                enabled = true; sec = legacy;
            } else if (legacy === 0 && enabled) {
                enabled = false;
            }
            norm = { playDelayEnabled: enabled, playDelaySeconds: sec, playDelay: enabled ? sec : 0 };
        }
        const changed = (
            userSettings.playDelayEnabled !== norm.playDelayEnabled ||
            userSettings.playDelaySeconds !== norm.playDelaySeconds ||
            userSettings.playDelay !== norm.playDelay
        );
        userSettings.playDelayEnabled = norm.playDelayEnabled;
        userSettings.playDelaySeconds = norm.playDelaySeconds;
        userSettings.playDelay = norm.playDelay;
        if (changed) {
            try {
                if (typeof safeSetLocal === 'function') safeSetLocal('mnotes_settings', JSON.stringify(userSettings));
                else localStorage.setItem('mnotes_settings', JSON.stringify(userSettings));
            } catch (_) {}
        }
        return norm;
    };

    window.getEffectivePlayDelay = function() {
        const s = window.migratePlayDelaySettings();
        return s.playDelayEnabled ? s.playDelaySeconds : 0;
    };

    window.syncPlayDelayButtons = function() {
        const s = window.migratePlayDelaySettings();
        const label = `⏱ ${s.playDelaySeconds}"`;
        const ttlKey = s.playDelayEnabled ? 'ttl_play_delay_on' : 'ttl_play_delay_off';
        const fallback = s.playDelayEnabled
            ? `Καθυστέρηση Play ΕΝΕΡΓΗ (${s.playDelaySeconds}")`
            : `Καθυστέρηση Play ΑΝΕΝΕΡΓΗ (${s.playDelaySeconds}")`;
        const ttl = (typeof t === 'function' ? t(ttlKey, fallback) : fallback).replace(/\{sec\}/g, String(s.playDelaySeconds));
        document.querySelectorAll('.btn-play-delay-toggle').forEach(btn => {
            btn.textContent = label;
            btn.classList.toggle('is-active', !!s.playDelayEnabled);
            btn.setAttribute('aria-pressed', s.playDelayEnabled ? 'true' : 'false');
            btn.setAttribute('title', ttl);
            btn.setAttribute('aria-label', ttl);
        });
    };

    window.togglePlayDelayQuick = function() {
        // 483 step 9: clicking ⏱ while countdown runs -> cancel countdown & start playing immediately!
        if (window.activePlayCountdown && typeof window.activePlayCountdown.complete === 'function') {
            window.activePlayCountdown.complete();
            return true;
        }
        const s = window.migratePlayDelaySettings();
        userSettings.playDelayEnabled = !s.playDelayEnabled;
        userSettings.playDelaySeconds = s.playDelaySeconds;
        userSettings.playDelay = userSettings.playDelayEnabled ? userSettings.playDelaySeconds : 0;
        try {
            if (typeof safeSetLocal === 'function') safeSetLocal('mnotes_settings', JSON.stringify(userSettings));
            else localStorage.setItem('mnotes_settings', JSON.stringify(userSettings));
        } catch (_) {}
        if (typeof window.recordAndSyncAccountPrefs === 'function') {
            window.recordAndSyncAccountPrefs({
                playDelayEnabled: userSettings.playDelayEnabled,
                playDelaySeconds: userSettings.playDelaySeconds,
                playDelay: userSettings.playDelay
            });
        }
        window.syncPlayDelayButtons();
        return userSettings.playDelayEnabled;
    };

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', () => window.syncPlayDelayButtons());
        } else if (typeof setTimeout === 'function') {
            setTimeout(() => window.syncPlayDelayButtons(), 0);
        }
    }

    window.renderPlayer = player.render;
    window.getMediaEmbedHtml = player.getMediaEmbedHtml;
    window.toggleCustomPlayer = player.toggleCustomPlayer;
    window.seekCustomPlayer = player.seekCustomPlayer;
    window.formatStrumming = player.formatStrumming;
    window.renderArea = player.renderArea;
    window.createToken = player.createToken;
    window.toggleLyricsMode = player.toggleLyricsMode;
    window.toggleSongSplit = player.toggleSongSplit;
})(window.mNotes.ui.player);

/* ─────────────────────────────────────────────────────────────
   Long-press στο σώμα του τραγουδιού = εναλλαγή «εκτελεσμένο».
   Delegation στο document επειδή τα #fixed-container / #scroll-container
   γεμίζουν με innerHTML σε κάθε renderArea.
   ΔΕΝ δένεται στα κουμπιά πλοήγησης: υπάρχουν ΔΥΟ ζεύγη με
   διαφορετικές συναρτήσεις (navSetlist στο player.js, navVisiblePlaylist
   στο index.html), οπότε λύση δεμένη εκεί θα δούλευε μισή. (04/09/2026)
   ───────────────────────────────────────────────────────────── */
(function () {
    'use strict';

    const HOLD_MS = 500;
    const MOVE_TOLERANCE_PX = 10;
    const TITLE_SELECTOR = '#mainAppTitle';

    let timer = null;
    let startX = 0;
    let startY = 0;

    function cancel() {
        if (timer) { clearTimeout(timer); timer = null; }
    }

    document.addEventListener('pointerdown', function (e) {
        if (document.body.classList.contains('play-mode') || window.isPlayModeActive) return;
        const titleEl = e.target.closest(TITLE_SELECTOR);
        if (!titleEl) return;
        // Αν το πάτημα έγινε σε κουμπί/πινέζα/σύνδεσμο, δεν ξεκινάμε long-press μαρκαρίσματος
        if (e.target.closest('button, a, input, textarea, select')) return;

        startX = e.clientX;
        startY = e.clientY;

        cancel();
        timer = setTimeout(function () {
            timer = null;
            if (document.body.classList.contains('play-mode') || window.isPlayModeActive) return;
            if (window.PlayedSet && typeof currentSongId !== 'undefined' && currentSongId) {
                window.PlayedSet.toggle(currentSongId);
                if (navigator.vibrate) navigator.vibrate(40);
            }
        }, HOLD_MS);
    });

    // Χωρίς αυτό, η αργή κύλιση με το δάχτυλο μαρκάρει τραγούδια κατά λάθος.
    document.addEventListener('pointermove', function (e) {
        if (!timer) return;
        if (Math.abs(e.clientX - startX) > MOVE_TOLERANCE_PX ||
            Math.abs(e.clientY - startY) > MOVE_TOLERANCE_PX) {
            cancel();
        }
    });

    document.addEventListener('pointerup', cancel);
    document.addEventListener('pointercancel', cancel);
    document.addEventListener('pointerleave', cancel);

    // Το μενού αντιγραφής του κινητού διακόπτει το κράτημα στον τίτλο.
    document.addEventListener('contextmenu', function (e) {
        if (e.target.closest(TITLE_SELECTOR)) e.preventDefault();
    });
})();

/* ─────────────────────────────────────────────────────────────
   Σήμα κλίμακας (.player-header .key-badge):
   Απλό πάτημα/κλικ (+1) · Παρατεταμένο πάτημα ~500ms ή δεξί κλικ (-1).
   Κάθε πάτημα ανεξάρτητο (χωρίς κατάσταση κατεύθυνσης).
   ───────────────────────────────────────────────────────────── */
(function () {
    const BADGE_SELECTOR = '.player-header .key-badge';
    const HOLD_MS = 500;
    const MOVE_TOLERANCE_PX = 10;

    let timer = null;
    let isTrackingBadge = false;
    let suppressNextClick = false;
    let suppressResetTimer = null;
    let startX = 0;
    let startY = 0;

    function closestBadge(target) {
        const el = (target && target.nodeType === 1) ? target : target?.parentElement;
        return (el && typeof el.closest === 'function') ? el.closest(BADGE_SELECTOR) : null;
    }

    function cancelHold() {
        if (timer) {
            clearTimeout(timer);
            timer = null;
        }
    }

    function clearSuppressSoon() {
        clearTimeout(suppressResetTimer);
        suppressResetTimer = setTimeout(function () {
            suppressNextClick = false;
        }, 120);
    }

    document.addEventListener('pointerdown', function (e) {
        if (e.button !== 0) return;
        const badge = closestBadge(e.target);
        if (!badge) return;
        e.stopPropagation();

        // Νέο πάτημα -> ακυρώνει τυχόν υπόλοιπο suppression από προηγούμενη χειρονομία
        clearTimeout(suppressResetTimer);
        suppressNextClick = false;
        isTrackingBadge = true;
        startX = e.clientX;
        startY = e.clientY;
        cancelHold();

        timer = setTimeout(function () {
            timer = null;
            suppressNextClick = true;
            if (window.mNotes && window.mNotes.ui && window.mNotes.ui.player && typeof window.mNotes.ui.player.triggerKeyBadge === 'function') {
                window.mNotes.ui.player.triggerKeyBadge(-1);
            } else if (typeof transDown === 'function') {
                transDown();
            }
        }, HOLD_MS);
    });

    document.addEventListener('pointermove', function (e) {
        if (!isTrackingBadge) return;
        if (Math.hypot(e.clientX - startX, e.clientY - startY) > MOVE_TOLERANCE_PX) {
            cancelHold();
            suppressNextClick = true;
        }
    });

    document.addEventListener('pointerup', function () {
        isTrackingBadge = false;
        cancelHold();
        if (suppressNextClick) clearSuppressSoon();
    });

    document.addEventListener('pointercancel', function () {
        isTrackingBadge = false;
        cancelHold();
        if (suppressNextClick) clearSuppressSoon();
    });

    document.addEventListener('click', function (e) {
        const badge = closestBadge(e.target);
        if (!badge) return;
        e.stopPropagation();
        if (suppressNextClick) {
            e.preventDefault();
            clearTimeout(suppressResetTimer);
            suppressNextClick = false;
            return;
        }
        if (window.mNotes && window.mNotes.ui && window.mNotes.ui.player && typeof window.mNotes.ui.player.triggerKeyBadge === 'function') {
            window.mNotes.ui.player.triggerKeyBadge(1);
        } else if (typeof transUp === 'function') {
            transUp();
        }
    });

    document.addEventListener('contextmenu', function (e) {
        const badge = closestBadge(e.target);
        if (!badge) return;
        e.preventDefault();
        e.stopPropagation();
        isTrackingBadge = false;
        cancelHold();
        suppressNextClick = true;
        clearSuppressSoon();
        if (window.mNotes && window.mNotes.ui && window.mNotes.ui.player && typeof window.mNotes.ui.player.triggerKeyBadge === 'function') {
            window.mNotes.ui.player.triggerKeyBadge(-1);
        } else if (typeof transDown === 'function') {
            transDown();
        }
    }, true);
})();

