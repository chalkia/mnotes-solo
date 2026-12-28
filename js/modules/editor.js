/**
 * mNotes Editor Module
 * Handles Song Creation, Editing, and Metadata management
 */

window.mNotes = window.mNotes || {};
window.mNotes.ui = window.mNotes.ui || {};
window.mNotes.ui.editor = window.mNotes.ui.editor || {};

(function(editor) {

    // --- State ---
    editor.tags = [];

    // --- View Management ---

    editor.updateIntroInterVisibility = function(s) {
        const hideSetting = (typeof userSettings !== 'undefined' && !!userSettings.hideIntroInter);
        const introInp = document.getElementById('inpIntro');
        const interInp = document.getElementById('inpInter');

        let introVal = (s && typeof s.intro !== 'undefined') ? (s.intro || '') : (introInp?.value || '');
        let interVal = (s && (typeof s.inter !== 'undefined' || typeof s.interlude !== 'undefined')) 
            ? (s.inter || s.interlude || '') 
            : (interInp?.value || '');

        const hasIntro = introVal.trim().length > 0;
        const hasInter = interVal.trim().length > 0;
        const shouldHide = hideSetting && !hasIntro && !hasInter;

        const introContainer = introInp ? introInp.closest('.single-input-container') : null;
        const interContainer = interInp ? interInp.closest('.single-input-container') : null;

        if (introContainer) introContainer.style.display = shouldHide ? 'none' : '';
        if (interContainer) interContainer.style.display = shouldHide ? 'none' : '';
    };

    editor.switchTo = function() {
        editor._pendingScoreInsert = null;
        if (typeof saveAppState === 'function') saveAppState(currentGroupId, 'editor');
        localStorage.setItem('mnotes_view_state', 'editor');
       
        if (typeof currentGroupId !== 'undefined' && currentGroupId !== 'personal' && currentSongId) {
            let s = library.find(x => x.id === currentSongId);
            
            if (s && !s.is_clone) {
                const existingClone = library.find(c => c.is_clone && c.parent_id === s.id && c.user_id === currentUser?.id);
                if (existingClone) {
                    alert(t('msg_clone_exists_alert', "Υπάρχει ήδη προσωπικός κλώνος για αυτό το τραγούδι.\nΘα μεταφερθείτε αυτόματα σε αυτόν για επεξεργασία."));
                    currentSongId = existingClone.id; 
                } else {
                    const isAdmin = roleCan('EDIT_BAND_MASTER');
                    if (isAdmin) {
                        showToast(t('msg_editing_master_band'), "warning");
                    } else {
                        alert(t('msg_editing_master_alert'));
                    }
                }
            }
        }
        
        document.getElementById('view-player').classList.remove('active-view'); 
        document.getElementById('view-editor').classList.add('active-view');
        document.body.classList.add('editor-active');
        if (typeof FloatingTools !== 'undefined' && typeof FloatingTools.closeAll === 'function') {
            FloatingTools.closeAll();
        }
        if (window.isVisualLayerOpen && typeof window.closeVisualLayer === 'function') {
            window.closeVisualLayer();
        }
        if (typeof window.closeRightDrawer === 'function') {
            window.closeRightDrawer();
        } else {
            const rightDrawer = document.getElementById('rightDrawer');
            if (rightDrawer && rightDrawer.classList.contains('open')) {
                if (typeof toggleRightDrawer === 'function') toggleRightDrawer(false);
                rightDrawer.classList.remove('open');
            }
            const drawerBackdrop = document.getElementById('drawerBackdrop');
            if (drawerBackdrop) drawerBackdrop.classList.remove('is-open');
        }
        if (typeof isMobileView === 'function' && isMobileView() && typeof switchMobileTab === 'function') {
            switchMobileTab('stage');
        }
       
        let chordsGroup = document.getElementById('guitarChordsGroup');
        if (chordsGroup) chordsGroup.open = false; 
        
        if (typeof applyEditorPlaceholders === 'function') applyEditorPlaceholders();

        if (currentSongId) { 
            var s = library.find(x => x.id === currentSongId); 
            if (s) { 
                editor.refreshSyncButton(s);
                let editBody = s.body || "";
                let editIntro = s.intro || "";
                let editInter = s.interlude || "";
                let newKey = s.key || "";
                
                let netTranspose = parseInt(state.t || 0, 10);

                if (netTranspose !== 0) {
                    if (typeof window.bakeTransposeIntoSongFields === 'function') {
                        const baked = window.bakeTransposeIntoSongFields({ body: editBody, intro: editIntro, interlude: editInter, key: newKey, attachments: s.attachments }, netTranspose);
                        editBody = baked.body;
                        editIntro = baked.intro;
                        editInter = baked.interlude;
                        newKey = baked.key;
                    }
                    state.t = 0;
                    if (typeof updateTransDisplay === 'function') updateTransDisplay();
                }
                
                const savedDraftStr = localStorage.getItem('mnotes_draft_' + s.id);
                let draft = null;
                try { if (savedDraftStr) draft = JSON.parse(savedDraftStr); } catch(e){}

                if (draft && draft.pendingScoreTranspose && String(draft.pendingScoreTranspose.songId) === String(s.id)) {
                    editor._pendingScoreTranspose = draft.pendingScoreTranspose;
                } else if (!draft && netTranspose !== 0) {
                    editor._pendingScoreTranspose = { songId: s.id, delta: netTranspose };
                } else {
                    editor._pendingScoreTranspose = null;
                }

                document.getElementById('inpTitle').value = draft ? draft.title : (s.title || ""); 
                document.getElementById('inpArtist').value = draft ? draft.artist : (s.artist || ""); 
                document.getElementById('inpVideo').value = draft ? draft.video : (s.video || ""); 
                document.getElementById('inpKey').value = draft ? draft.key : newKey; 
                document.getElementById('inpBody').value = draft ? draft.body : editBody;
                document.getElementById('inpIntro').value = draft ? draft.intro : editIntro; 
                document.getElementById('inpInter').value = draft ? draft.inter : editInter; 
                if (typeof window.updateHighlights === 'function') window.updateHighlights();
                editor.updateIntroInterVisibility(draft || s);
                document.getElementById('inpPersonalNotes').value = draft ? draft.notes : (s.notes || ""); 

                editor.tags = draft ? (draft.tags || []) : (Array.isArray(s.tags) ? s.tags : []);
                editor.renderTags();
                const tagInpRestore = document.getElementById('tagInput');
                if (tagInpRestore) {
                    tagInpRestore.value = (draft && typeof draft.pendingTag === 'string') ? draft.pendingTag : '';
                }
                const tagSugRestore = document.getElementById('tagSuggestions');
                if (tagSugRestore) tagSugRestore.style.display = 'none';
                
                if (draft) {
                    showToast(t('msg_draft_recovered'));
                }
                
                editor.updateVersionUI(s);
                editor.updateTimestampsBar(s);
            } 
        } else { 
            editor.createNew(); 
        }
        const viewEd = document.getElementById('view-editor');
        if (viewEd) viewEd.scrollTop = 0;
        const edBody = viewEd ? viewEd.querySelector('.editor-body') : null;
        if (edBody) edBody.scrollTop = 0;
        const inpB = document.getElementById('inpBody');
        if (inpB) {
            inpB.scrollTop = 0;
            try { inpB.setSelectionRange(0, 0); } catch (_) {}
        }
    };

    editor.exit = function(opts) { 
        const keepDraft = !!(opts && opts.keepDraft);
        editor._pendingScoreInsert = null;
        editor._pendingScoreTranspose = null;
        if (typeof saveAppState === 'function') saveAppState(currentGroupId, 'player');
        localStorage.setItem('mnotes_view_state', 'player');
        if (!keepDraft && currentSongId) {
            localStorage.removeItem('mnotes_draft_' + currentSongId);
        }
        
        let chordsGroup = document.getElementById('guitarChordsGroup');
        if (chordsGroup) chordsGroup.open = true;

        // Always switch views
        document.getElementById('view-editor').classList.remove('active-view'); 
        document.getElementById('view-player').classList.add('active-view'); 
        document.body.classList.remove('editor-active');
        if (typeof isMobileView === 'function' && isMobileView() && typeof switchMobileTab === 'function') {
            switchMobileTab('stage');
        }

        if (currentSongId) {
            if (typeof loadSong === 'function') loadSong(currentSongId);
        } else if (typeof window.ensureStageNotEmpty === 'function') {
            window.ensureStageNotEmpty();
        } else if (library.length > 0) {
            if (typeof loadSong === 'function') loadSong(library[0].id);
        }
    };

    // --- Song Operations ---

    editor.createNew = function() {
        if (typeof currentGroupId !== 'undefined' && currentGroupId !== 'personal') {
            if (typeof showToast === 'function') {
                showToast(typeof t === 'function' ? t('msg_err_new_song_band', "Τα νέα τραγούδια δημιουργούνται στην Προσωπική Βιβλιοθήκη.") : "Τα νέα τραγούδια δημιουργούνται στην Προσωπική Βιβλιοθήκη.", "warning");
            }
            return;
        }

        // Μονάδα μέτρησης: το ΤΡΑΓΟΥΔΙ, όχι η εγγραφή. Τρεις εκδόσεις με κοινή
        // ρίζα μετρούν ως ένα — ο κλώνος δεν καταναλώνει θέση στο όριο.
        const currentCount = (typeof window.countDistinctSongs === 'function')
            ? window.countDistinctSongs()
            : library.filter(s => !String(s.id).includes('demo')).length;


        const limits = typeof getUserLimits === 'function' ? getUserLimits() : { maxGuestSongs: 5, maxSongs: 40 };

        if (!currentUser) {
            if (typeof canUserPerform === 'function' && !canUserPerform('CREATE_GUEST_SONG', currentCount)) {
                if (typeof window.onSongLimitReached === 'function') {
                    window.onSongLimitReached('editor_new', { currentCount, maxSongs: limits.maxSongs || limits.maxGuestSongs });
                    return;
                }
                showToast(t('msg_guest_limit_reached').replace('{count}', limits.maxGuestSongs), "warning");
                if (typeof openAuthModal === 'function') {
                    openAuthModal('sync');
                } else {
                    const authModal = document.getElementById('authModal');
                    if (authModal) authModal.style.display = 'flex';
                }
                return; 
            }
        } else {
            if (typeof canUserPerform === 'function' && !canUserPerform('CREATE_SONG', currentCount)) {
                if (typeof promptUpgrade === 'function') {
                    promptUpgrade(t('msg_unlimited_songs'));
                } else {
                    alert(t('msg_free_limit_reached').replace('{max}', limits.maxSongs));
                }
                return; 
            }
        }
        
        currentSongId = null; 
        editor._pendingScoreTranspose = null;
        // ⚠️ ΜΟΝΟ πεδία φόρμας. Το #inpBodyBackdrop έχει ΚΙ ΑΥΤΟ class="inp" αλλά
        // είναι <div>: το e.value = "" δεν το αδειάζει, μένει στην οθόνη το
        // κείμενο του προηγούμενου τραγουδιού ενώ το textarea είναι κενό.
        document.querySelectorAll('input.inp, textarea.inp, select.inp').forEach(e => e.value = "");
        // Καθάρισμα του backdrop συγχορδιών — αλλιώς ο χρήστης βλέπει το παλιό τραγούδι.
        if (typeof window.updateHighlights === 'function') window.updateHighlights();
        editor.updateIntroInterVisibility();
        editor.tags = []; 
        editor.renderTags();
        const tagInpNew = document.getElementById('tagInput');
        if (tagInpNew) tagInpNew.value = '';
        const tagSugNew = document.getElementById('tagSuggestions');
        if (tagSugNew) tagSugNew.style.display = 'none';
        
        // Κρύβουμε το timestamps bar για νέα τραγούδια
        const tsBar = document.getElementById('editorTimestampsBar');
        if (tsBar) tsBar.style.display = 'none';
        
        document.getElementById('view-player').classList.remove('active-view'); 
        document.getElementById('view-editor').classList.add('active-view');
        document.body.classList.add('editor-active');
        if (typeof FloatingTools !== 'undefined' && typeof FloatingTools.closeAll === 'function') {
            FloatingTools.closeAll();
        }
        if (window.isVisualLayerOpen && typeof window.closeVisualLayer === 'function') {
            window.closeVisualLayer();
        }
        if (typeof window.closeRightDrawer === 'function') {
            window.closeRightDrawer();
        } else {
            const rightDrawer = document.getElementById('rightDrawer');
            if (rightDrawer && rightDrawer.classList.contains('open')) {
                if (typeof toggleRightDrawer === 'function') toggleRightDrawer(false);
                rightDrawer.classList.remove('open');
            }
            const drawerBackdrop = document.getElementById('drawerBackdrop');
            if (drawerBackdrop) drawerBackdrop.classList.remove('is-open');
        }
        if (typeof isMobileView === 'function' && isMobileView() && typeof switchMobileTab === 'function') {
            switchMobileTab('stage');
        } 
        
        if (typeof saveAppState === 'function') saveAppState(typeof currentGroupId !== 'undefined' ? currentGroupId : 'personal', 'editor');
        localStorage.setItem('mnotes_view_state', 'editor');
        
        if (typeof applyEditorPlaceholders === 'function') {
            applyEditorPlaceholders();
        }

        if (isMobileView() && typeof switchMobileTab === 'function') {
            switchMobileTab('stage');
        }
    };

    editor.save = async function() { 
        if (typeof editor.commitPendingTag === 'function') editor.commitPendingTag();
        let bodyArea = document.getElementById('inpBody'); 
        if (bodyArea) bodyArea.value = editor.fixTrailingChords(bodyArea.value); 
        
        if (bodyArea && typeof window.validateMarkupBalance === 'function') {
            const bal = window.validateMarkupBalance(bodyArea.value);
            if (!bal.ok) {
                const openCnt = (bal.open ? bal.open.length : 0) + (bal.unclosedBrackets ? bal.unclosedBrackets.length : 0);
                const extraCnt = (bal.extraClosers ? bal.extraClosers.length : 0) + (bal.extraBrackets ? bal.extraBrackets.length : 0);
                const warnTxt = (typeof t === 'function'
                    ? t('msg_confirm_save_unbalanced_markup', '⚠️ Εντοπίστηκε ασύμμετρη σήμανση ({open} ανοιχτά, {extra} περίσσια κλεισίματα — π.χ. [ χωρίς ]).\n\nΘέλετε να συνεχίσετε την αποθήκευση;')
                    : '⚠️ Εντοπίστηκε ασύμμετρη σήμανση ({open} ανοιχτά, {extra} περίσσια κλεισίματα — π.χ. [ χωρίς ]).\n\nΘέλετε να συνεχίσετε την αποθήκευση;')
                    .replace('{open}', String(openCnt))
                    .replace('{extra}', String(extraCnt));
                const proceed = (typeof mConfirm === 'function')
                    ? await mConfirm(warnTxt)
                    : (typeof confirm === 'function' ? confirm(warnTxt) : true);
                if (!proceed) return;
            }
        }

        let oldId = currentSongId; 

        if (typeof saveSong !== 'function') return;

        // ⚠️ Η ΣΕΙΡΑ ΕΧΕΙ ΣΗΜΑΣΙΑ — ΜΗΝ ΤΗ ΜΕΤΑΚΙΝΗΣΕΙΣ ΠΑΡΑΚΑΤΩ.
        // Πατώντας Αποθήκευση, ο χρήστης ΦΕΥΓΕΙ από τον editor. Πρέπει να
        // καταγραφεί ΠΡΙΝ τη saveSong, γιατί εκείνη καλεί loadContextData(),
        // που αν δει mnotes_view_state === 'editor' ΞΑΝΑΝΟΙΓΕΙ τον editor
        // (logic.js, «Μην πετάς τον χρήστη έξω από τον Editor») — και η
        // αποθήκευση φαίνεται να «κολλάει» μέσα στον editor.
        // Το editor.exit() παρακάτω το ξαναγράφει· αβλαβές, απλώς αργεί.
        try { localStorage.setItem('mnotes_view_state', 'player'); } catch (e) { /* ιδιωτικό παράθυρο */ }

        const isSaved = await saveSong(); 
        if (isSaved === false) {
            // Απέτυχε η αποθήκευση — ο χρήστης μένει στον editor, άρα
            // επαναφέρουμε την κατάσταση ώστε να μη χαθεί σε ανανέωση.
            try { localStorage.setItem('mnotes_view_state', 'editor'); } catch (e) { /* ό,τι να 'ναι */ }
            return;
        }

        if (typeof populateTags === 'function') populateTags(); 
        
        if (oldId) localStorage.removeItem('mnotes_draft_' + oldId);
        if (currentSongId) localStorage.removeItem('mnotes_draft_' + currentSongId);
        console.log("[SaveEdit] Τα προσωρινά Drafts καθαρίστηκαν.");
        
        editor.exit();
    };

    editor.fixTrailingChords = function(text) { 
        let lines = text.split('\n'); 
        return lines.map(line => { 
            const trailingChordRegex = /![A-G][b#]?[m]?[maj7|sus4|7|add9|dim|0-9]*(\/[A-G][b#]?)?\s*$/; 
            if (line.match(trailingChordRegex)) return line.trimEnd() + "    "; 
            return line; 
        }).join('\n'); 
    };

    editor.autoSaveDraft = function() {
        if (!currentSongId) return;
        
        const draft = {
            title: document.getElementById('inpTitle')?.value || "",
            artist: document.getElementById('inpArtist')?.value || "",
            video: document.getElementById('inpVideo')?.value || "",
            key: document.getElementById('inpKey')?.value || "",
            body: document.getElementById('inpBody')?.value || "",
            intro: document.getElementById('inpIntro')?.value || "",
            inter: document.getElementById('inpInter')?.value || "",
            notes: document.getElementById('inpPersonalNotes')?.value || "",
            tags: Array.isArray(editor.tags) ? editor.tags.slice() : [],
            pendingTag: document.getElementById('tagInput')?.value || "",
            pendingScoreTranspose: (editor._pendingScoreTranspose && String(editor._pendingScoreTranspose.songId) === String(currentSongId))
                ? editor._pendingScoreTranspose
                : null
        };
        
        localStorage.setItem('mnotes_draft_' + currentSongId, JSON.stringify(draft));
        console.log(`[Auto-Save] Το draft για το ${currentSongId} ενημερώθηκε`);
    };

    // --- UI Helpers ---

    editor.updateVersionUI = function(s) {
        const bar   = document.getElementById('editorVersionBar');
        const label = document.getElementById('editorVersionLabel');
        const btnNV = document.getElementById('btnNewVersion');
        if (!bar || !label) return;

        let canSeeNewVersion = false;
        if (typeof currentGroupId !== 'undefined' && currentGroupId === 'personal') {
            canSeeNewVersion = true;
        } else {
            const isAdmin = roleCan('SEE_BAND_VERSION_BAR');
            if (isAdmin) canSeeNewVersion = true;
        }
        if (btnNV) btnNV.style.display = canSeeNewVersion ? 'inline-flex' : 'none';

        if (typeof window.getVersionGroup !== 'function') { bar.style.display = 'none'; return; }
        const group = window.getVersionGroup(s.id);
        const isMaster = !s.parent_id && !s.is_clone;

        // Hide only if it's already a master AND there are no other versions
        if (isMaster && group.length <= 1) { 
            bar.style.display = 'none'; 
            return; 
        }

        const vIdx    = group.findIndex(v => v.id === s.id) + 1;
        const lblText = isMaster
            ? '★ Master'
            : (s.is_clone
                ? t('lbl_clone_ver', 'Κλώνος (v{v}/{total})').replace('{v}', vIdx).replace('{total}', group.length)
                : t('lbl_version_num', 'Έκδοση {v}/{total}').replace('{v}', vIdx).replace('{total}', group.length));

        if (group.length > 1) {
            label.innerHTML = `
                <span style="display:inline-flex;align-items:center;gap:0;margin-right:8px;vertical-align:middle;">
                    <button onclick="window.switchVersionInEditor(-1)" style="background:none;border:1px solid rgba(255,152,0,0.3);border-right:none;color:var(--accent);border-radius:4px 0 0 4px;padding:1px 5px;cursor:pointer;font-size:0.65rem;line-height:1.2;" title="${t('btn_prev', 'Προηγούμενη')}">◀</button>
                    <span style="background:rgba(255,152,0,0.1);border:1px solid rgba(255,152,0,0.3);border-left:none;border-right:none;padding:1px 7px;font-size:0.65rem;font-weight:bold;color:var(--accent);white-space:nowrap;line-height:1.2;">${lblText}</span>
                    <button onclick="window.switchVersionInEditor(1)" style="background:none;border:1px solid rgba(255,152,0,0.3);border-left:none;color:var(--accent);border-radius:0 4px 4px 0;padding:1px 5px;cursor:pointer;font-size:0.65rem;line-height:1.2;" title="${t('btn_next', 'Επόμενη')}">▶</button>
                </span>`;
        } else {
            label.innerHTML = `<span style="font-weight:bold;color:var(--accent);">${lblText}</span>`;
        }

        const promoteBtn = bar.querySelector('button');
        if (promoteBtn) promoteBtn.style.display = isMaster ? 'none' : 'inline-block';

        bar.style.display = 'flex';
    };

    editor.showPromoteDialog = function() {
        if (typeof mConfirm !== 'function') return;
        mConfirm(t('msg_keep_old_versions', 'Κράτησε τις παλιές εκδόσεις;')).then(keepOthers => {
            if (typeof window.promoteToMaster === 'function') window.promoteToMaster(keepOthers);
        });
    };

    editor.updateTimestampsBar = function(song) {
        const bar = document.getElementById('editorTimestampsBar');
        if (!bar) return;

        // Κρύβουμε για νέα τραγούδια
        if (!song || (!song.created_at && !song.updated_at)) {
            bar.style.display = 'none';
            return;
        }

        const fmt = (isoStr) => {
            if (!isoStr) return null;
            try {
                const locale = (typeof currentLang !== 'undefined' && currentLang === 'en') ? 'en-GB' : 'el-GR';
                return new Date(isoStr).toLocaleString(locale, {
                    day: '2-digit', month: '2-digit', year: 'numeric',
                    hour: '2-digit', minute: '2-digit'
                });
            } catch(e) { return null; }
        };

        const createdStr = fmt(song.created_at);
        const updatedStr = fmt(song.updated_at);

        const createdEl = document.getElementById('stampCreatedVal');
        const updatedEl = document.getElementById('stampUpdatedVal');
        const createdSpan = document.getElementById('stampCreated');

        if (createdEl && createdStr) {
            createdEl.textContent = t('lbl_created_at', 'Δημιουργία:') + ' ' + createdStr;
            if (createdSpan) createdSpan.style.display = 'flex';
        } else if (createdSpan) {
            createdSpan.style.display = 'none';
        }

        if (updatedEl && updatedStr) {
            updatedEl.textContent = t('lbl_updated_at', 'Τελευταία αλλαγή:') + ' ' + updatedStr;
        }

        bar.style.display = 'flex';
    };

    editor.refreshSyncButton = function(song) {
        const btnSync = document.getElementById('btnSyncFromBand');
        if (!btnSync) return;

        btnSync.style.display = 'none';
        if (currentGroupId !== 'personal' && song && song.is_clone) {
            btnSync.style.display = 'inline-block';
            btnSync.title = t('title_sync_clone');
        }
    };

    // --- Tag System ---

    function normalizeTagKey(tag) {
        return String(tag || '')
            .trim()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase();
    }

    let _pickingTagSuggestion = false;

    editor.commitPendingTag = function() {
        const inputEl = document.getElementById('tagInput');
        const suggestionsBox = document.getElementById('tagSuggestions');
        if (!inputEl) return false;
        const raw = inputEl.value || '';
        if (!raw.trim()) {
            if (raw.includes(',')) {
                inputEl.value = '';
                if (suggestionsBox) suggestionsBox.style.display = 'none';
            }
            return false;
        }

        const parts = raw.split(',').map(p => p.trim()).filter(Boolean);
        let added = false;
        const existingKeys = new Set((Array.isArray(editor.tags) ? editor.tags : []).map(normalizeTagKey));
        if (!Array.isArray(editor.tags)) editor.tags = [];

        parts.forEach(part => {
            const k = normalizeTagKey(part);
            if (!k || existingKeys.has(k)) return;
            existingKeys.add(k);
            editor.tags.push(part);
            added = true;
        });

        inputEl.value = '';
        if (suggestionsBox) suggestionsBox.style.display = 'none';
        if (added) {
            editor.renderTags();
            editor.autoSaveDraft();
        }
        return added;
    };

    editor.handleTagInput = function(input) {
        if (input && typeof input.value === 'string' && input.value.includes(',')) {
            editor.commitPendingTag();
            return;
        }
        const val = normalizeTagKey(input.value);
        const suggestionsBox = document.getElementById('tagSuggestions');
        
        if (!val) {
            if(suggestionsBox) suggestionsBox.style.display = 'none';
            return;
        }

        const allTags = new Set();
        if (typeof library !== 'undefined') {
            library.forEach(s => {
                let sTags = Array.isArray(s.tags) ? s.tags : [];
                sTags.forEach(tag => { if(tag) allTags.add(tag.trim()); });
            });
        }

        const existingKeys = new Set((Array.isArray(editor.tags) ? editor.tags : []).map(normalizeTagKey));
        const matches = Array.from(allTags).filter(tag => 
            normalizeTagKey(tag).includes(val) && !existingKeys.has(normalizeTagKey(tag))
        );

        if (suggestionsBox) {
            suggestionsBox.innerHTML = '';
            if (matches.length > 0) {
                matches.forEach(match => {
                    const div = document.createElement('div');
                    div.className = 'tag-suggestion-item'; 
                    div.innerText = match;
                    div.onmousedown = (ev) => {
                        _pickingTagSuggestion = true;
                        ev.preventDefault();
                        editor.addTag(match);
                        input.value = '';
                        suggestionsBox.style.display = 'none';
                        input.focus();
                        setTimeout(() => { _pickingTagSuggestion = false; }, 0);
                    };
                    div.onclick = () => {
                        // Fallback if triggered synthetically via click() without mousedown
                        editor.addTag(match);
                        input.value = '';
                        suggestionsBox.style.display = 'none';
                        input.focus();
                    };
                    suggestionsBox.appendChild(div);
                });
                suggestionsBox.style.display = 'block';
            } else {
                suggestionsBox.style.display = 'none';
            }
        }
    };

    editor.addTag = function(tag) {
        const clean = String(tag || '').trim();
        if (!clean) return;
        if (!Array.isArray(editor.tags)) editor.tags = [];
        const key = normalizeTagKey(clean);
        if (!key) return;
        const exists = editor.tags.some(existing => normalizeTagKey(existing) === key);
        if (!exists) {
            editor.tags.push(clean);
            editor.renderTags();
            editor.autoSaveDraft();
        }
    };

    editor.handleTagKey = function(e) {
        const isEnter = e.key === 'Enter' || e.keyCode === 13 || (e.keyCode === 229 && e.key === 'Enter');
        if (isEnter) {
            e.preventDefault();
            editor.commitPendingTag();
        }
    };

    editor.handleTagBeforeInput = function(e) {
        if (e && (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph')) {
            e.preventDefault();
            editor.commitPendingTag();
        }
    };

    editor.handleTagBlur = function(e) {
        if (_pickingTagSuggestion) return;
        const suggestionsBox = document.getElementById('tagSuggestions');
        if (suggestionsBox && e && e.relatedTarget && suggestionsBox.contains(e.relatedTarget)) {
            return;
        }
        editor.commitPendingTag();
    };


    editor.removeTag = function(tag) {
        editor.tags = editor.tags.filter(t => t !== tag);
        editor.renderTags();
        editor.autoSaveDraft();
    };

    editor.renderTags = function() {
        const container = document.getElementById('tagChips');
        const hiddenInp = document.getElementById('inpTags');
        
        if (container) {
            container.innerHTML = '';
            editor.tags.forEach(tag => {
                const chip = document.createElement('span');
                chip.className = 'tag-chip';
                chip.appendChild(document.createTextNode(String(tag) + ' '));
                const removeIcon = document.createElement('i');
                removeIcon.className = 'fas fa-times';
                removeIcon.addEventListener('click', () => editor.removeTag(tag));
                chip.appendChild(removeIcon);
                container.appendChild(chip);
            });
        }
        
        if (hiddenInp) {
            hiddenInp.value = editor.tags.join(',');
        }
    };

    // --- Aliases ---
    window.switchToEditor = editor.switchTo;
    window.exitEditor = editor.exit;
    window.createNewSong = editor.createNew;
    window.saveEdit = editor.save;
    window.autoSaveDraft = editor.autoSaveDraft;
    window.updateEditorVersionUI = editor.updateVersionUI;
    window.showPromoteDialog = editor.showPromoteDialog;
    window.refreshSyncButtonVisibility = editor.refreshSyncButton;
    window.handleTagInput = editor.handleTagInput;
    window.handleTagKey = editor.handleTagKey;
    window.handleTagBeforeInput = editor.handleTagBeforeInput;
    window.handleTagBlur = editor.handleTagBlur;
    window.commitPendingTag = editor.commitPendingTag;
    window.addTag = editor.addTag;
    window.removeTag = editor.removeTag;
    window.renderTags = editor.renderTags;
    window.fixTrailingChords = editor.fixTrailingChords;
    window.updateIntroInterVisibility = editor.updateIntroInterVisibility;

    window.switchVersionInEditor = function(dir) {
        if (typeof window.getVersionGroup !== 'function') return;
        const group = window.getVersionGroup(currentSongId);
        if (group.length <= 1) return;
        
        const idx = group.findIndex(s => s.id === currentSongId);
        let newIdx = (idx + dir + group.length) % group.length;
        const newSong = group[newIdx];

        // Save active version
        const masterId = group[0].id;
        let activeVersions = JSON.parse(localStorage.getItem('mnotes_active_version') || '{}');
        activeVersions[masterId] = newSong.id;
        localStorage.setItem('mnotes_active_version', JSON.stringify(activeVersions));

        currentSongId = newSong.id;
        
        // Reload editor inputs with the new song
        if (typeof window.switchToEditor === 'function') {
            window.switchToEditor();
        }
    };

    // --- Markup Balance Validator (§Σ2 + [ / ] brackets 415) ---
    window.validateMarkupBalance = function(body) {
        if (!body) return { ok: true, open: [], extraClosers: [], unclosedBrackets: [], extraBrackets: [] };
        const lines = body.split('\n');
        let stack = [];
        let extraClosers = [];
        let unclosedBrackets = [];
        let extraBrackets = [];

        lines.forEach((lineText, lineIdx) => {
            const lineNum = lineIdx + 1;
            const workLine = lineText.replace(/!(?:score|com|str|strum)\b[^\n]*?!\//gi, '');
            const tokenRegex = /!(cho|ver|bri|tab|com|str|strum|soc|sov|sob|sot)\b|!\/|!(?:eoc|eov|eob|eot)\b!?|\{(soc|sov|sob|sot|start_of_[a-z]+)\}|\{(?:eoc|eov|eob|eot|end_of_[a-z]+)\}/gi;
            let match;
            while ((match = tokenRegex.exec(workLine)) !== null) {
                const token = match[0];
                if (token === '!/' || token.startsWith('{eoc') || token.startsWith('{eov') || token.startsWith('{eob') || token.startsWith('{eot') || token.startsWith('{end_of') || /!(?:eoc|eov|eob|eot)/i.test(token)) {
                    if (stack.length > 0) {
                        stack.pop();
                    } else {
                        extraClosers.push({ line: lineNum, token: token });
                    }
                } else {
                    const tagType = (match[1] || match[2] || '').toLowerCase();
                    stack.push({ tag: tagType, line: lineNum, token: token });
                }
            }

            // Έλεγχος ισορροπίας αγκυλών [ ... ] εκτός ChordPro directives { ... } και inline tags
            const bracketLine = workLine.replace(/\{[^\n{}]*\}/g, '');
            let openBracketCol = -1;
            for (let c = 0; c < bracketLine.length; c++) {
                const ch = bracketLine[c];
                if (ch === '[') {
                    if (openBracketCol !== -1) {
                        unclosedBrackets.push({ line: lineNum, token: '[' });
                    }
                    openBracketCol = c;
                } else if (ch === ']') {
                    if (openBracketCol !== -1) {
                        openBracketCol = -1;
                    } else {
                        extraBrackets.push({ line: lineNum, token: ']' });
                    }
                }
            }
            if (openBracketCol !== -1) {
                unclosedBrackets.push({ line: lineNum, token: '[' });
            }
        });

        return {
            ok: stack.length === 0 && extraClosers.length === 0 && unclosedBrackets.length === 0 && extraBrackets.length === 0,
            open: stack,
            extraClosers: extraClosers,
            unclosedBrackets: unclosedBrackets,
            extraBrackets: extraBrackets
        };
    };

    // --- Editor Format Button Controller ---
    editor.activeSectionTag = null;

    editor.getUnclosedSection = function(text, cursorPos) {
        if (!text) return null;
        let sub = text.substring(0, cursorPos);
        let res = window.validateMarkupBalance(sub);
        if (res.open && res.open.length > 0) {
            return res.open[res.open.length - 1].tag;
        }
        return null;
    };

    window.updateEditorFormatButtonState = function() {
        const btn = document.getElementById('btnEditorFormat');
        const inpBody = document.getElementById('inpBody');
        const closeItem = document.getElementById('btnFormatCloseItem');
        const closeItemLabel = document.getElementById('closeItemTagLabel');
        const divider = document.getElementById('formatMenuDivider');
        if (!btn || !inpBody) return;

        let cursorPos = inpBody.selectionStart || 0;
        let unclosed = editor.getUnclosedSection(inpBody.value, cursorPos);
        editor.activeSectionTag = unclosed;

        let fullBalance = window.validateMarkupBalance(inpBody.value);

        const tagNames = {
            'cho': 'Ρεφρέν', 'soc': 'Ρεφρέν',
            'ver': 'Κουπλέ', 'sov': 'Κουπλέ',
            'bri': 'Γέφυρα', 'sob': 'Γέφυρα',
            'tab': 'Tab', 'sot': 'Tab',
            'com': 'Σχόλιο',
            'str': 'Ρυθμός', 'strum': 'Ρυθμός'
        };

        if (unclosed) {
            btn.classList.add('block-active');
            let friendlyName = tagNames[unclosed] || unclosed;
            if (closeItem) {
                closeItem.style.display = 'flex';
                if (closeItemLabel) closeItemLabel.innerText = `(${friendlyName})`;
            }
            if (divider) divider.style.display = 'block';
        } else {
            btn.classList.remove('block-active');
            if (closeItem) closeItem.style.display = 'none';
            if (divider) divider.style.display = 'none';
        }

        if (!fullBalance.ok) {
            const openCnt = (fullBalance.open ? fullBalance.open.length : 0) + (fullBalance.unclosedBrackets ? fullBalance.unclosedBrackets.length : 0);
            const extraCnt = (fullBalance.extraClosers ? fullBalance.extraClosers.length : 0) + (fullBalance.extraBrackets ? fullBalance.extraBrackets.length : 0);
            btn.title = t('ttl_unbalanced_tags', 'Προσοχή: Ασύμμετρη σήμανση ({open} ανοιχτά, {extra} περίσσια !/)')
                .replace('{open}', String(openCnt))
                .replace('{extra}', String(extraCnt));
            btn.style.border = '1px solid #f59e0b';
        } else {
            btn.title = t('ttl_editor_format', 'Μορφοποίηση (Format)');
            btn.style.border = '';
        }
    };

    window.toggleEditorFormat = function(e) {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        const menu = document.getElementById('editorFormatMenu');
        if (!menu) return;
        let isVisible = menu.style.display === 'flex' || menu.style.display === 'block';
        menu.style.display = isVisible ? 'none' : 'flex';
    };

    window.applyEditorFormat = function(type, e) {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        const menu = document.getElementById('editorFormatMenu');
        if (menu) menu.style.display = 'none';

        const inpBody = document.getElementById('inpBody');
        if (!inpBody) return;

        let start = inpBody.selectionStart || 0;
        let end = inpBody.selectionEnd || 0;
        let val = inpBody.value;
        let selected = val.substring(start, end);
        let replacement = '';
        let newCursorPos = start;

        if (type === 'score') {
            if (typeof canUserPerform === 'function' && !canUserPerform('CREATE_ABC_SCORE')) {
                const deniedMsg = (typeof t === 'function')
                    ? t('msg_err_abc_pro_only', 'Η προσθήκη αρχείων .abc διατίθεται στο mNotes Pro.')
                    : 'Η προσθήκη αρχείων .abc διατίθεται στο mNotes Pro.';
                if (typeof showToast === 'function') showToast(deniedMsg, 'warning');
                return;
            }
            const song = (typeof library !== 'undefined' && typeof currentSongId !== 'undefined')
                ? library.find(s => s.id === currentSongId)
                : null;
            const atts = (song && Array.isArray(song.attachments)) ? song.attachments : [];
            const abcList = atts.filter(a => (typeof isAbcAttachment === 'function')
                ? isAbcAttachment(a)
                : Boolean(a && (a.category === 'score' || a.file_type === 'score')));

            const insertScoreTag = (att, insStart = start, insEnd = end) => {
                const name = String(att.name || 'Score').replace(/\.abc$/i, '').trim() || 'Score';
                const stableId = att.asset_id || att.id;
                const idPart = stableId ? ` @${stableId}` : '';
                const tag = `!score ${name}${idPart} !/`;
                const curVal = inpBody.value;
                const sPos = Math.max(0, Math.min(insStart, curVal.length));
                const ePos = Math.max(sPos, Math.min(insEnd, curVal.length));
                const prefix = (sPos > 0 && curVal[sPos - 1] !== '\n') ? '\n' : '';
                const suffix = (ePos < curVal.length && curVal[ePos] !== '\n') ? '\n' : '';
                const rep = `${prefix}${tag}${suffix}`;
                inpBody.value = curVal.substring(0, sPos) + rep + curVal.substring(ePos);
                const pos = sPos + rep.length;
                inpBody.focus();
                inpBody.setSelectionRange(pos, pos);
                inpBody.dispatchEvent(new Event('input'));
                if (typeof window.updateHighlights === 'function') window.updateHighlights();
                window.updateEditorFormatButtonState();
            };

            if (abcList.length === 0) {
                editor._pendingScoreInsert = { songId: currentSongId, start, end };
                const msg = (typeof t === 'function')
                    ? t('msg_no_abc_attached', 'Δεν υπάρχει συνδεδεμένη παρτιτούρα ABC. Άνοιγμα Βιβλιοθήκης αρχείων;')
                    : 'Δεν υπάρχει συνδεδεμένη παρτιτούρα ABC. Άνοιγμα Βιβλιοθήκης αρχείων;';
                const goOpen = (window.mDialog && typeof window.mDialog.confirm === 'function')
                    ? window.mDialog.confirm(msg)
                    : Promise.resolve(typeof mConfirm === 'function' ? mConfirm(msg) : false);
                Promise.resolve(goOpen).then(ok => {
                    if (ok && typeof openAssetManager === 'function') {
                        openAssetManager('visuals');
                    } else {
                        editor._pendingScoreInsert = null;
                    }
                });
                return;
            }
            if (abcList.length === 1) {
                insertScoreTag(abcList[0]);
                return;
            }
            if (window.mDialog && typeof window.mDialog.choice === 'function') {
                window.mDialog.choice({
                    title: (typeof t === 'function') ? t('fmt_insert_score', 'Παρτιτούρα (ABC)') : 'Παρτιτούρα (ABC)',
                    options: abcList.map(a => ({ label: a.name || a.id, id: a.asset_id || a.id }))
                }).then(chosenId => {
                    if (!chosenId) return;
                    const chosen = abcList.find(a => String(a.asset_id || a.id) === String(chosenId) || String(a.id) === String(chosenId));
                    if (chosen) insertScoreTag(chosen);
                });
            } else {
                insertScoreTag(abcList[0]);
            }
            return;
        }

        if (type === 'close') {
            let prefix = (start > 0 && val[start - 1] !== '\n') ? '\n' : '';
            replacement = `${prefix}!/\n`;
            newCursorPos = start + replacement.length;
        } else if (type === 'com') {
            if (selected.length > 0) {
                replacement = `!com ${selected} !/`;
                newCursorPos = start + replacement.length;
            } else {
                replacement = `!com  !/`;
                newCursorPos = start + 5;
            }
        } else if (type === 'str') {
            if (selected.length > 0) {
                replacement = `!str ${selected} !/`;
                newCursorPos = start + replacement.length;
            } else {
                let prefix = (start > 0 && val[start - 1] !== '\n') ? '\n' : '';
                replacement = `${prefix}!str D U D U !/\n`;
                newCursorPos = start + replacement.length;
            }
        } else {
            let prefix = (start > 0 && val[start - 1] !== '\n') ? '\n' : '';
            if (selected.length > 0) {
                replacement = `${prefix}!${type}\n${selected}\n!/\n`;
                newCursorPos = start + replacement.length;
            } else {
                replacement = `${prefix}!${type}\n`;
                newCursorPos = start + replacement.length;
            }
        }

        inpBody.value = val.substring(0, start) + replacement + val.substring(end);
        inpBody.focus();
        inpBody.setSelectionRange(newCursorPos, newCursorPos);
        inpBody.dispatchEvent(new Event('input'));
        if (typeof window.updateHighlights === 'function') window.updateHighlights();
        window.updateEditorFormatButtonState();
    };

    editor.onScoreAttachmentAdded = function(songId, att) {
        const pending = editor._pendingScoreInsert;
        if (!pending || String(pending.songId) !== String(songId)) return false;
        const isAbc = (typeof isAbcAttachment === 'function')
            ? isAbcAttachment(att)
            : Boolean(att && att.category === 'score');
        if (!isAbc) return false;
        const viewEditor = document.getElementById('view-editor');
        if (!viewEditor || !viewEditor.classList.contains('active-view')) {
            editor._pendingScoreInsert = null;
            return false;
        }
        const inpBody = document.getElementById('inpBody');
        if (!inpBody) return false;
        editor._pendingScoreInsert = null;

        const curVal = inpBody.value;
        const sPos = Math.max(0, Math.min(pending.start || 0, curVal.length));
        const ePos = Math.max(sPos, Math.min(pending.end || sPos, curVal.length));
        const name = String(att.name || 'Score').replace(/\.abc$/i, '').trim() || 'Score';
        const stableId = att.asset_id || att.id;
        const idPart = stableId ? ` @${stableId}` : '';
        const tag = `!score ${name}${idPart} !/`;
        const prefix = (sPos > 0 && curVal[sPos - 1] !== '\n') ? '\n' : '';
        const suffix = (ePos < curVal.length && curVal[ePos] !== '\n') ? '\n' : '';
        const rep = `${prefix}${tag}${suffix}`;
        inpBody.value = curVal.substring(0, sPos) + rep + curVal.substring(ePos);
        const pos = sPos + rep.length;
        inpBody.focus();
        inpBody.setSelectionRange(pos, pos);
        inpBody.dispatchEvent(new Event('input'));
        if (typeof window.updateHighlights === 'function') window.updateHighlights();
        if (typeof window.updateEditorFormatButtonState === 'function') window.updateEditorFormatButtonState();
        return true;
    };
    window.onScoreAttachmentAdded = editor.onScoreAttachmentAdded;

    window.syncScoreTagsOnAssetRename = function(assetId, newName) {
        if (!assetId || !newName) return 0;
        const targetStr = String(assetId);
        const cleanName = String(newName).replace(/\.abc$/i, '').trim() || String(newName).trim();
        const idSet = new Set([targetStr]);
        if (typeof library !== 'undefined' && Array.isArray(library)) {
            library.forEach(song => {
                (Array.isArray(song?.attachments) ? song.attachments : []).forEach(att => {
                    if (!att) return;
                    if (String(att.id || '') === targetStr || String(att.asset_id || '') === targetStr) {
                        if (att.id) idSet.add(String(att.id));
                        if (att.asset_id) idSet.add(String(att.asset_id));
                    }
                });
            });
        }
        let updatedCount = 0;

        idSet.forEach(idVal => {
            const escapedId = idVal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const rx = new RegExp(`!score\\s+[^\\n!]*?\\s+@${escapedId}\\s*!\\/`, 'gi');
            const replacement = `!score ${cleanName} @${idVal} !/`;
            if (typeof library !== 'undefined' && Array.isArray(library)) {
                library.forEach(song => {
                    if (song && typeof song.body === 'string' && rx.test(song.body)) {
                        rx.lastIndex = 0;
                        song.body = song.body.replace(rx, replacement);
                        updatedCount++;
                    }
                });
            }
            const inpBody = document.getElementById('inpBody');
            if (inpBody && typeof inpBody.value === 'string' && rx.test(inpBody.value)) {
                rx.lastIndex = 0;
                inpBody.value = inpBody.value.replace(rx, replacement);
                if (typeof window.updateHighlights === 'function') window.updateHighlights();
            }
        });
        if (updatedCount > 0 && typeof saveData === 'function') saveData();
        return updatedCount;
    };

    document.addEventListener('click', (e) => {
        const menu = document.getElementById('editorFormatMenu');
        const btn = document.getElementById('btnEditorFormat');
        if (menu && menu.style.display !== 'none') {
            if (!menu.contains(e.target) && !btn?.contains(e.target)) {
                menu.style.display = 'none';
            }
        }
    });

})(window.mNotes.ui.editor);
