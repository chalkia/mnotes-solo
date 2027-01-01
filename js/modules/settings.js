/**
 * mNotes Settings & i18n Module
 */

window.mNotes = window.mNotes || {};
window.mNotes.ui = window.mNotes.ui || {};
window.mNotes.ui.settings = window.mNotes.ui.settings || {};

(function(settingsMod) {

    // ⚠️ Το currentLang δεν δηλωνόταν ΠΟΥΘΕΝΑ. Γεννιόταν μόνο την πρώτη φορά που
    // ο χρήστης πατούσε αλλαγή γλώσσας (toggleLanguage), με σιωπηρή ανάθεση σε
    // καθολική μεταβλητή. Όμως το applyTranslations το ΔΙΑΒΑΖΕΙ στην εκκίνηση —
    // οπότε σε κάθε φόρτωση έσκαγε "Uncaught ReferenceError: currentLang is not
    // defined", διακόπτοντας το initMNotesUI στη μέση: ό,τι αρχικοποιούνταν μετά
    // από εκείνο το σημείο δεν έτρεχε ποτέ.
    //
    // Σειρά προτεραιότητας ώστε να μη χαθεί επιλογή που έχει ήδη κάνει ο χρήστης:
    // η αποθηκευμένη γλώσσα, μετά η ρύθμιση του προφίλ, και τέλος τα ελληνικά —
    // που είναι και η προεπιλογή του ίδιου του userSettings.
    if (typeof window.currentLang === 'undefined' || !window.currentLang) {
        if (typeof window.getAppLang === 'function') {
            window.currentLang = window.getAppLang();
        } else {
            var _lang = null;
            try { _lang = localStorage.getItem('mnotes_lang'); } catch (e) { /* αποκλεισμένη αποθήκευση */ }
            if (_lang !== 'el' && _lang !== 'en') _lang = null;
            if (!_lang) {
                try {
                    var _saved = JSON.parse(localStorage.getItem('mnotes_settings') || '{}');
                    _lang = _saved && (_saved.lang === 'el' || _saved.lang === 'en') ? _saved.lang : null;
                } catch (e) { /* κατεστραμμένες ρυθμίσεις */ }
            }
            window.currentLang = _lang || 'el';
        }
    }

    settingsMod._pendingLibTextSize = null;

    settingsMod.open = function() {
        const modal = document.getElementById('settingsModal');
        if (!modal) return;
        settingsMod._pendingLibTextSize = null;

        if (typeof userSettings === 'undefined' || !userSettings) {
            userSettings = JSON.parse(localStorage.getItem('mnotes_settings')) || { theme: 'theme-slate', lang: 'el' };
        }

        const checkboxes = {
            'setWakeLock': userSettings.wakeLock,
            'setDisableSplit': !userSettings.disableSplit,
            'setShowScrollBtn': (typeof userSettings.showScrollBtn !== 'undefined') ? userSettings.showScrollBtn : true,
            'setAutoFitLyrics': userSettings.autoFitLyrics || false,
            'setSmartScrollOnPlay': (typeof userSettings.smartScrollOnPlay !== 'undefined') ? userSettings.smartScrollOnPlay : true,
            'setPedalHoldSong': userSettings.pedalHoldForSong || false,
            /* removed setOnlySharps */
            'setForceMobile': userSettings.forceMobile || false,
            'setHideIntroInter': userSettings.hideIntroInter || false,
            'inpPermanentDeviceLock': userSettings.permanentDeviceLock || false,
            'setShowChords': (typeof userSettings.showChords !== 'undefined') ? userSettings.showChords : true
        };

        for (let id in checkboxes) {
            const el = document.getElementById(id);
            if (el) el.checked = checkboxes[id] || false;
        }

        const secLabels = (typeof getStageSectionLabels === 'function')
            ? getStageSectionLabels()
            : { intro: 'Intro', inter: 'Inter' };
        const pitchRaw = parseInt(userSettings.metronomePitch, 10);
        const pitchSafe = Number.isFinite(pitchRaw) ? Math.min(1500, Math.max(400, pitchRaw)) : 800;
        const values = {
            'setTheme': userSettings.theme || 'theme-dark',
            'setChordSize': userSettings.chordSize || 1,
            'setChordDist': userSettings.chordDist || 0,
            'setScrollSpeed': userSettings.scrollSpeed || 50,
            'setScrollDelay': userSettings.scrollDelay || 10,
            'setPlayDelay': (typeof window.migratePlayDelaySettings === 'function') ? window.migratePlayDelaySettings().playDelaySeconds : ((parseInt(userSettings.playDelaySeconds, 10) >= 1) ? parseInt(userSettings.playDelaySeconds, 10) : 3),
            'setRefFreq': userSettings.refFreq || 440,
            'rngPitch': pitchSafe,
            'setMaxCapo': userSettings.maxCapo || 12,
            'setIntroLabel': secLabels.intro,
            'setInterLabel': secLabels.inter,
            'setAccidentalMode': userSettings.accidentalMode || 'scale',
            'setPedalLeft': userSettings.pedalLeftAction || 'scroll',
            'setPedalRight': userSettings.pedalRightAction || 'scroll'
        };

        for (let id in values) {
            const el = document.getElementById(id);
            if (el) el.value = values[id];
        }
        const vSpeed = document.getElementById('valScrollSpeed');
        if (vSpeed) vSpeed.textContent = String(values['setScrollSpeed']);
        const vChordSize = document.getElementById('valChordSize');
        if (vChordSize) vChordSize.textContent = parseFloat(values['setChordSize']).toFixed(1) + '×';
        const vChordDist = document.getElementById('valChordDist');
        if (vChordDist) vChordDist.textContent = String(values['setChordDist']) + ' px';
        const pitchInp = document.getElementById('rngPitch');
        const vPitch = document.getElementById('valMetronomePitch');
        if (pitchInp && vPitch) vPitch.textContent = pitchInp.value + ' Hz';
        settingsMod.syncAttachmentOpacityUI();
        settingsMod.applyLibraryTextSize();
        settingsMod.syncKeyBadgeActionUI();

        /* Ετοιμότητα offline, με μια ματιά. Χωρίς αυτό ο χρήστης μαθαίνει
           ότι δεν είναι έτοιμος τη στιγμή που δεν έχει δίκτυο. (07/09/2026) */
        (async function () {
            const el = document.getElementById('offlineStatusText');
            if (!el) return;
            try {
                if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) {
                    const offWord = typeof t === 'function' ? t('lbl_offline_word', 'Offline') : 'Offline';
                    const notReady = typeof t === 'function' ? t('lbl_offline_not_ready', 'δεν είναι έτοιμο') : 'δεν είναι έτοιμο';
                    el.innerHTML = `⚠️ ${offWord}: <span style="color:var(--danger);">${notReady}</span>`;
                    return;
                }
                let mb = '';
                if (navigator.storage && navigator.storage.estimate) {
                    const est = await navigator.storage.estimate();
                    if (est && est.usage) mb = ' · ' + (est.usage / 1048576).toFixed(1) + ' MB';
                }
                let lock = '';
                if (navigator.storage && navigator.storage.persisted) {
                    lock = (await navigator.storage.persisted()) ? ' 🔒' : '';
                }
                const offWord = typeof t === 'function' ? t('lbl_offline_word', 'Offline') : 'Offline';
                const ready = typeof t === 'function' ? t('lbl_offline_ready', 'έτοιμο') : 'έτοιμο';
                el.innerHTML = `✅ ${offWord}: <span style="color:var(--accent);">${ready}</span>` + mb + lock;
                if (typeof window.soloUpdateSettingsAssetsStatus === 'function') {
                    window.soloUpdateSettingsAssetsStatus(el);
                }
            } catch (err) {
                console.warn('[SETTINGS] Έλεγχος offline απέτυχε:', err);
                el.innerText = typeof t === 'function' ? t('lbl_offline_unknown', 'Offline: άγνωστο') : 'Offline: άγνωστο';
            }
        })();

        if (typeof window.renderFailedSyncList === 'function') {
            window.renderFailedSyncList();
        }

        // Το κουμπί εγκατάστασης δεν έχει νόημα αν τρέχουμε ήδη ως εφαρμογή.
        const instBtn = document.getElementById('btnInstallApp');
        if (instBtn && typeof isStandalone === 'function' && isStandalone()) {
            instBtn.style.display = 'none';
        }

        // Το κουμπί αναγκαστικού συγχρονισμού φαίνεται μόνο σε χρήστες με δικαίωμα CLOUD_SYNC.
        const forceSyncRow = document.getElementById('forceSyncContainer');
        if (forceSyncRow) {
            const canCloudSync = (typeof canUserPerform === 'function') && canUserPerform('CLOUD_SYNC');
            forceSyncRow.style.display = canCloudSync ? 'inline-flex' : 'none';
        }

        fetch('sw.js?t=' + Date.now())
            .then(response => response.text())
            .then(text => {
                const match = text.match(/(?:CACHE_NAME|version|VERSION)\s*[:=]\s*['"]([^'"]+)['"]/i);
                const verDisplay = document.getElementById('appVersionDisplay');
                if (match && verDisplay) {
                    verDisplay.innerText = "Build: " + match[1];
                } else {
                    if (verDisplay) verDisplay.innerText = "Build: " + t('msg_build_unknown');
                }
            })
            .catch(err => {
                console.error("❌ [SETTINGS] SW Fetch Error:", err);
                const verDisplay = document.getElementById('appVersionDisplay');
                if (verDisplay) verDisplay.innerText = "Build: " + t('msg_build_offline');
            });

        modal.style.display = 'flex';
    };

    settingsMod.close = function() {
        settingsMod._pendingLibTextSize = null;
        const modal = document.getElementById('settingsModal');
        if (modal) modal.style.display = 'none';
        settingsMod.applyTheme();
        settingsMod.applyLibraryTextSize();
        settingsMod.syncKeyBadgeActionUI();
        settingsMod.applyMetronomePitch();
    };

    settingsMod.saveDeviceLock = function() {
        const isChecked = document.getElementById('inpPermanentDeviceLock').checked;
        const currentSettings = JSON.parse(localStorage.getItem('mnotes_settings') || "{}");
        currentSettings.permanentDeviceLock = isChecked;
        safeSetLocal('mnotes_settings', JSON.stringify(currentSettings));
        
        if (typeof registerDevice === 'function' && typeof currentUser !== 'undefined' && currentUser) {
            registerDevice(currentUser.id);
            showToast(t('msg_device_settings_updated'));
        }
    };

    settingsMod.save = async function() {
        const prevPrefs = (typeof readLocalAccountPrefs === 'function') ? readLocalAccountPrefs() : null;

        userSettings.wakeLock = document.getElementById('setWakeLock')?.checked || false;
        userSettings.disableSplit = !(document.getElementById('setDisableSplit')?.checked ?? true);
        userSettings.accidentalMode = document.getElementById('setAccidentalMode')?.value || 'scale';
        userSettings.forceMobile = document.getElementById('setForceMobile')?.checked || false;
        userSettings.hideIntroInter = document.getElementById('setHideIntroInter')?.checked || false;
        userSettings.showChords = document.getElementById('setShowChords')?.checked ?? true;
        
        const btnChk = document.getElementById('setShowScrollBtn');
        if (btnChk) userSettings.showScrollBtn = btnChk.checked;
        const autoFitChk = document.getElementById('setAutoFitLyrics');
        if (autoFitChk) userSettings.autoFitLyrics = autoFitChk.checked;
        const smartPlayChk = document.getElementById('setSmartScrollOnPlay');
        if (smartPlayChk) userSettings.smartScrollOnPlay = smartPlayChk.checked;
        const pedalHoldChk = document.getElementById('setPedalHoldSong');
        if (pedalHoldChk) userSettings.pedalHoldForSong = pedalHoldChk.checked;
        const pedalLeftSel = document.getElementById('setPedalLeft');
        if (pedalLeftSel) userSettings.pedalLeftAction = pedalLeftSel.value;
        const pedalRightSel = document.getElementById('setPedalRight');
        if (pedalRightSel) userSettings.pedalRightAction = pedalRightSel.value;

        if (typeof requestWakeLock === 'function') requestWakeLock();

        const themeSel = document.getElementById('setTheme');
        if (themeSel) userSettings.theme = themeSel.value;

        if (settingsMod._pendingLibTextSize) {
            userSettings.libTextSize = settingsMod._pendingLibTextSize;
            settingsMod._pendingLibTextSize = null;
        }



        const sizeInp = document.getElementById('setChordSize');
        const distInp = document.getElementById('setChordDist');
        const speedInp = document.getElementById('setScrollSpeed');
        const refFreqInp = document.getElementById('setRefFreq');
        const pitchInp = document.getElementById('rngPitch');

        if (sizeInp) userSettings.chordSize = parseFloat(sizeInp.value);
        if (distInp) userSettings.chordDist = parseInt(distInp.value);
        if (speedInp) userSettings.scrollSpeed = parseInt(speedInp.value);
        const delayInp = document.getElementById('setScrollDelay');
        if (delayInp) userSettings.scrollDelay = parseInt(delayInp.value);
        const playDelayInp = document.getElementById('setPlayDelay');
        if (playDelayInp) {
            const pVal = parseInt(playDelayInp.value, 10);
            userSettings.playDelaySeconds = Number.isFinite(pVal) ? Math.min(15, Math.max(1, pVal)) : 3;
            userSettings.playDelay = userSettings.playDelayEnabled ? userSettings.playDelaySeconds : 0;
        }
        if (typeof window.syncPlayDelayButtons === 'function') window.syncPlayDelayButtons();
        if (refFreqInp) userSettings.refFreq = parseInt(refFreqInp.value) || 440;
        if (pitchInp) {
            const pVal = parseInt(pitchInp.value, 10);
            userSettings.metronomePitch = Number.isFinite(pVal) ? Math.min(1500, Math.max(400, pVal)) : 800;
        }
        
        const maxCapoInp = document.getElementById('setMaxCapo');
        if (maxCapoInp) userSettings.maxCapo = parseInt(maxCapoInp.value) || 12;

        const introLabelInp = document.getElementById('setIntroLabel');
        if (introLabelInp && typeof normalizeSectionLabel === 'function') {
            userSettings.introLabel = normalizeSectionLabel(introLabelInp.value, 'Intro');
            introLabelInp.value = userSettings.introLabel;
        }
        const interLabelInp = document.getElementById('setInterLabel');
        if (interLabelInp && typeof normalizeSectionLabel === 'function') {
            userSettings.interLabel = normalizeSectionLabel(interLabelInp.value, 'Inter');
            interLabelInp.value = userSettings.interLabel;
        }

        const attOpInp = document.getElementById('setAttachmentOpacity');
        if (attOpInp && typeof FloatingTools !== 'undefined' && typeof FloatingTools.setOpacityPercent === 'function') {
            FloatingTools.setOpacityPercent(attOpInp.value, { deferCloudSync: true });
        }

        safeSetLocal('mnotes_settings', JSON.stringify(userSettings));

        if (prevPrefs && typeof readLocalAccountPrefs === 'function' && typeof AccountPrefs !== 'undefined' && typeof window.recordAndSyncAccountPrefs === 'function') {
            const nextPrefs = readLocalAccountPrefs();
            const modalKeys = [
                'theme', 'accidentalMode', 'maxCapo', 'introLabel', 'interLabel',
                'showChords', 'smartScrollOnPlay', 'scrollDelay', 'playDelay', 'playDelayEnabled', 'playDelaySeconds',
                'hideIntroInter', 'keyBadgeAction', 'refFreq', 'attachmentOpacity', 'metronomePitch'
            ];
            const changedPatch = AccountPrefs.diffAccountPrefs(prevPrefs, nextPrefs, modalKeys);
            if (Object.keys(changedPatch).length > 0) {
                window.recordAndSyncAccountPrefs(changedPatch);
            }
        }

        settingsMod.applyTheme();
        settingsMod.applyMetronomePitch();
        settingsMod.applyLibraryTextSize();
        settingsMod.syncKeyBadgeActionUI();
        if (typeof applyScrollBtnVisibility === 'function') applyScrollBtnVisibility();
        settingsMod.applyMobileForce();
        
        settingsMod.close();

        if (typeof applySortAndRender === 'function') applySortAndRender();

        if (currentSongId && typeof library !== 'undefined') {
            const s = library.find(x => x.id === currentSongId);
            if (s && typeof renderPlayer === 'function') renderPlayer(s);
        }

        if (typeof window.updateIntroInterVisibility === 'function') {
            window.updateIntroInterVisibility();
        }

        showToast(t('msg_settings_saved'));
    };

    settingsMod.applyTheme = function(previewTheme) {
        if (typeof userSettings === 'undefined' || !userSettings) {
            try { userSettings = JSON.parse(localStorage.getItem('mnotes_settings')) || { theme: 'theme-slate', lang: 'el' }; }
            catch (e) { userSettings = { theme: 'theme-slate', lang: 'el' }; }
        }
        const toRemove = [...document.body.classList].filter(c => c.startsWith('theme-'));
        if (toRemove.length) document.body.classList.remove(...toRemove);
        const themeClass = (typeof previewTheme === 'string' && previewTheme) ? previewTheme : (userSettings.theme || 'theme-slate');
        if (themeClass) document.body.classList.add(themeClass);
        

        const root = document.documentElement; 
        ['--bg-main','--bg-panel','--text-main','--accent','--chord-color'].forEach(k => root.style.removeProperty(k)); 
        
        settingsMod.applyMobileForce();
        var newSize = 1.1 + ((userSettings.introScale || 0) * 0.11); 
        root.style.setProperty('--intro-size', newSize.toFixed(2) + "rem"); 
        document.body.style.setProperty('--chord-scale', userSettings.chordSize || 1);
        document.body.style.setProperty('--chord-mb', (userSettings.chordDist || 0) + "px");
        
        if (userSettings.chordColor && userSettings.chordColor !== 'default') {
            document.body.style.setProperty('--chord-color', userSettings.chordColor);
        } else {
            document.body.style.removeProperty('--chord-color'); 
        }
    };

    settingsMod.applyMetronomePitch = function() {
        if (typeof userSettings === 'undefined' || !userSettings) {
            try { userSettings = JSON.parse(localStorage.getItem('mnotes_settings')) || { theme: 'theme-slate', lang: 'el' }; }
            catch (e) { userSettings = { theme: 'theme-slate', lang: 'el' }; }
        }
        const raw = parseInt(userSettings.metronomePitch, 10);
        const pitch = Number.isFinite(raw) ? Math.min(1500, Math.max(400, raw)) : 800;
        if (typeof BasicMetronome !== 'undefined' && BasicMetronome) {
            BasicMetronome.pitch = pitch;
        }
        const pitchInp = document.getElementById('rngPitch');
        if (pitchInp) pitchInp.value = String(pitch);
        const vPitch = document.getElementById('valMetronomePitch');
        if (vPitch) vPitch.textContent = pitch + ' Hz';
        return pitch;
    };

    settingsMod.applySyncedPrefs = function(changedKeys) {
        const list = Array.isArray(changedKeys) ? changedKeys : [];
        if (list.length === 0) return;
        const set = new Set(list);

        if (set.has('theme') || set.has('refFreq') || set.has('metronomePitch')) {
            settingsMod.applyTheme();
            settingsMod.applyMetronomePitch();
        }
        if (set.has('lang')) {
            const targetLang = (typeof window.getAppLang === 'function') ? window.getAppLang() : 'el';
            if (typeof window.currentLang !== 'undefined') window.currentLang = targetLang;
            if (typeof currentLang !== 'undefined') currentLang = targetLang;
            settingsMod.applyTranslations();
            if (typeof populateTags === 'function') populateTags();
            if (typeof updateSetlistDropdown === 'function') updateSetlistDropdown();
            if (typeof updateBandHubUI === 'function') updateBandHubUI();
            if (typeof syncWorkspaceChrome === 'function') syncWorkspaceChrome();
            if (typeof applyEditorPlaceholders === 'function') applyEditorPlaceholders();
            if (typeof updateEditorFormatButtonState === 'function') updateEditorFormatButtonState();
            if (typeof window.syncDrawerControlsState === 'function') window.syncDrawerControlsState();
        }
        if (set.has('sortMethod') && typeof sortLibrary === 'function') {
            sortLibrary((userSettings && userSettings.sortMethod) || 'modified', { fromSync: true });
        } else if (set.has('lang') && typeof renderSidebar === 'function') {
            renderSidebar();
        }
        if (set.has('showChords') && typeof GuitarChordsUI !== 'undefined' && typeof GuitarChordsUI.toggleVisibility === 'function') {
            GuitarChordsUI.toggleVisibility(!!(userSettings && userSettings.showChords), { fromSync: true });
        }
        if (set.has('keyBadgeAction')) {
            settingsMod.syncKeyBadgeActionUI();
        }
        if (set.has('hideIntroInter') && typeof window.updateIntroInterVisibility === 'function') {
            window.updateIntroInterVisibility();
        }
        if (set.has('attachmentOpacity') && typeof FloatingTools !== 'undefined' && typeof FloatingTools.setOpacityPercent === 'function') {
            let pct = 100;
            try {
                const vp = FloatingTools.getViewPrefs();
                if (vp && vp.opacity !== undefined) pct = Math.round(Number(vp.opacity) * 100);
            } catch (_) {}
            FloatingTools.setOpacityPercent(pct, { fromSync: true });
            settingsMod.syncAttachmentOpacityUI();
        }
        if (set.has('tunerInstrument') && window.ChromaticTuner && typeof window.ChromaticTuner.setInstrument === 'function') {
            const inst = (window.ChromaticTuner.getSavedInstrument ? window.ChromaticTuner.getSavedInstrument() : 'chromatic');
            window.ChromaticTuner.setInstrument(inst, { fromSync: true });
        }
        if (set.has('lang') || set.has('introLabel') || set.has('interLabel') || set.has('accidentalMode') || set.has('maxCapo') || set.has('keyBadgeAction') || set.has('showChords')) {
            if (typeof currentSongId !== 'undefined' && currentSongId && typeof library !== 'undefined') {
                const s = library.find(x => x && x.id === currentSongId);
                if (s && typeof renderPlayer === 'function') renderPlayer(s);
            }
        }
    };

    settingsMod.toggleLanguage = function() { 
        currentLang = (currentLang === 'en') ? 'el' : 'en'; 
        window.currentLang = currentLang; 
        safeSetLocal('mnotes_lang', currentLang);
        if (typeof userSettings !== 'undefined' && userSettings) {
            userSettings.lang = currentLang;
            safeSetLocal('mnotes_settings', JSON.stringify(userSettings));
        }
        if (typeof window.recordAndSyncAccountPrefs === 'function') {
            window.recordAndSyncAccountPrefs({ lang: currentLang });
        } 
        console.log(`[i18n] Language switched to: ${currentLang}`);
        settingsMod.applyTranslations(); 
        if (typeof renderSidebar === 'function') renderSidebar(); 
        if (typeof populateTags === 'function') populateTags(); 
        if (typeof updateSetlistDropdown === 'function') updateSetlistDropdown();
        if (typeof updateBandHubUI === 'function') updateBandHubUI();
        if (typeof window.showBandManagerModal === 'function') {
            const bm = document.getElementById('bandManagerModal');
            if (bm && bm.style.display !== 'none') window.showBandManagerModal();
        }
        if (typeof syncWorkspaceChrome === 'function') syncWorkspaceChrome();
        if (typeof applyEditorPlaceholders === 'function') applyEditorPlaceholders();
        if (typeof updateEditorFormatButtonState === 'function') updateEditorFormatButtonState();
        if (typeof window.syncDrawerControlsState === 'function') window.syncDrawerControlsState();
        if (typeof currentSongId !== 'undefined' && currentSongId && typeof loadSong === 'function') {
            loadSong(currentSongId);
        }
    };

    settingsMod.applyTranslations = function() {
        if(typeof TRANSLATIONS === 'undefined') return; 
        
        document.querySelectorAll('[data-i18n]').forEach(el => { 
            var key = el.getAttribute('data-i18n'); 
            let transText = null;
            if (TRANSLATIONS[currentLang] && TRANSLATIONS[currentLang][key]) {
                transText = TRANSLATIONS[currentLang][key];
            } else {
                let otherLang = currentLang === 'en' ? 'el' : 'en';
                if (TRANSLATIONS[otherLang] && TRANSLATIONS[otherLang][key]) transText = TRANSLATIONS[otherLang][key];
            }

            if (transText) {
                if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
                    el.placeholder = transText;
                } else if (el.tagName === 'OPTION') {
                    el.innerText = transText;
                } else {
                    let icon = el.querySelector('i');
                    if (icon) {
                        el.innerHTML = '';
                        el.appendChild(icon);
                        el.appendChild(document.createTextNode(' ' + transText));
                    } else {
                        el.innerText = transText;
                    }
                }
            } 
        }); 

        document.querySelectorAll('[data-i18n-html]').forEach(el => { 
            var key = el.getAttribute('data-i18n-html'); 
            let transText = null;
            if (TRANSLATIONS[currentLang] && TRANSLATIONS[currentLang][key]) transText = TRANSLATIONS[currentLang][key];
            else {
                let otherLang = currentLang === 'en' ? 'el' : 'en';
                if (TRANSLATIONS[otherLang] && TRANSLATIONS[otherLang][key]) transText = TRANSLATIONS[otherLang][key];
            }
            if (transText) el.innerHTML = transText;
        });

        document.querySelectorAll('[data-i18n-title]').forEach(el => {
            var key = el.getAttribute('data-i18n-title');
            let transText = null;
            if (TRANSLATIONS[currentLang] && TRANSLATIONS[currentLang][key]) transText = TRANSLATIONS[currentLang][key];
            else {
                let otherLang = currentLang === 'en' ? 'el' : 'en';
                if (TRANSLATIONS[otherLang] && TRANSLATIONS[otherLang][key]) transText = TRANSLATIONS[otherLang][key];
            }
            if (transText) el.title = transText;
        });
        document.querySelectorAll('[data-i18n-aria]').forEach(el => {
            var key = el.getAttribute('data-i18n-aria');
            let transText = null;
            if (TRANSLATIONS[currentLang] && TRANSLATIONS[currentLang][key]) transText = TRANSLATIONS[currentLang][key];
            else {
                let otherLang = currentLang === 'en' ? 'el' : 'en';
                if (TRANSLATIONS[otherLang] && TRANSLATIONS[otherLang][key]) transText = TRANSLATIONS[otherLang][key];
            }
            if (transText) el.setAttribute('aria-label', transText);
        });
        var btn = document.getElementById('btnLang'); 
        if(btn) btn.innerHTML = (currentLang === 'en') ? '<i class="fas fa-globe"></i> EN' : '<i class="fas fa-globe"></i> EL'; 
        var btnDrawerSub = document.getElementById('btnLangDrawerSub');
        if (btnDrawerSub) btnDrawerSub.textContent = (currentLang === 'en') ? 'English' : 'Ελληνικά';
        if (window.mNotes?.ui?.player?.syncSplitButtons) window.mNotes.ui.player.syncSplitButtons();
        if (window.mNotes?.ui?.player?.syncViewModeButtons) window.mNotes.ui.player.syncViewModeButtons();
        if (typeof window.syncDrawerControlsState === 'function') window.syncDrawerControlsState();
        if (window.ChromaticTuner && typeof window.ChromaticTuner.refreshTranslations === 'function') {
            window.ChromaticTuner.refreshTranslations();
        }
        if (typeof window.soloRefreshMediaLimitUI === 'function') window.soloRefreshMediaLimitUI();
    };

    settingsMod.applyMobileForce = function() {
        const chk = document.getElementById('setForceMobile');
        if (typeof userSettings !== 'undefined' && chk) {
            userSettings.forceMobile = chk.checked;
        }

        if (isMobileView()) {
            document.body.classList.add('mobile-layout-active');
            if (typeof window.closeRightDrawer === 'function') {
                window.closeRightDrawer();
            } else {
                const d = document.getElementById('rightDrawer');
                const bd = document.getElementById('drawerBackdrop');
                if (d) d.classList.remove('open');
                if (bd) bd.classList.remove('is-open');
            }

            const activeCol = document.querySelector('.col-nav.mobile-view-active, .col-stage.mobile-view-active, .col-tools.mobile-view-active');
            if (!activeCol) {
                if (typeof switchMobileTab === 'function') switchMobileTab('stage');
            }
        } else {
            document.body.classList.remove('mobile-layout-active');
            if (window.innerWidth > 1024) {
                document.querySelectorAll('.col-nav, .col-tools, .col-stage').forEach(el => el.classList.remove('mobile-view-active'));
            }
        }

        if (typeof applyDrawerHandlePos === 'function') {
            applyDrawerHandlePos(typeof userSettings !== 'undefined' ? userSettings.drawerHandlePos : null);
        }
    };

    /**
     * Εμφάνιση του Account Modal με τα στοιχεία του χρήστη
     */
    window.openAccountModal = function() {
        console.log('🚀 openAccountModal was called!');
        const modal = document.getElementById('accountModal');
        if (modal && modal.parentElement !== document.body) { document.body.appendChild(modal); }
        if (!modal) {
            console.error('❌ openAccountModal: accountModal element not found!');
            return;
        }

        // Στοιχεία Χρήστη
        const emailEl = document.getElementById('accUserEmail');
        if (emailEl) emailEl.innerText = (typeof currentUser !== 'undefined' && currentUser) ? currentUser.email : "Guest User";

        const tierEl = document.getElementById('accUserTier');
        if (tierEl) {
            const limits = typeof getUserLimits === 'function' ? getUserLimits() : { label: 'Free' };
            tierEl.innerText = (limits.label || 'Free').toUpperCase();
        }

        const syncEl = document.getElementById('accSyncStatus');
        if (syncEl) {
            const canCloudSync = (typeof canUserPerform === 'function') && canUserPerform('CLOUD_SYNC');
            if (!canCloudSync) {
                syncEl.innerText = typeof t === 'function' ? t('lbl_local_only_sync', 'Μόνο στη συσκευή') : 'Μόνο στη συσκευή';
                syncEl.style.color = '#9e9e9e';
            } else {
                const isOnline = navigator.onLine;
                syncEl.innerText = isOnline ? (typeof t === 'function' ? t('lbl_active', 'Ενεργό') : 'Ενεργό') : (typeof t === 'function' ? t('lbl_offline', 'Offline') : 'Offline');
                syncEl.style.color = isOnline ? "#4db6ac" : "#ff5252";
            }
        }

        const countEl = document.getElementById('accSongCount');
        if (countEl) {
            const personalSongs = (typeof library !== 'undefined' && Array.isArray(library)) 
                ? library.filter(s => s && !s.group_id).length 
                : 0;
            countEl.innerText = personalSongs;
        }

        // Υπολογισμός Storage (ίδια πραγματική μέτρηση με το auth.js από bucket audio_files)
        if (typeof updateStorageUI === 'function') {
            updateStorageUI();
        }

        modal.style.display = 'flex';
        console.log('✅ openAccountModal: Set display=flex on accountModal', modal);
    };

    settingsMod.applyLibraryTextSize = function(sizeOverride) {
        if (typeof userSettings === 'undefined' || !userSettings) {
            try { userSettings = JSON.parse(localStorage.getItem('mnotes_settings')) || { theme: 'theme-slate', lang: 'el' }; }
            catch (e) { userSettings = { theme: 'theme-slate', lang: 'el' }; }
        }
        const raw = sizeOverride || userSettings.libTextSize || 'md';
        const valid = (raw === 'sm' || raw === 'md' || raw === 'lg') ? raw : 'md';
        document.body.classList.remove('lib-text-sm', 'lib-text-md', 'lib-text-lg');
        document.body.classList.add('lib-text-' + valid);
        const list = document.getElementById('songList');
        if (list) {
            list.style.display = 'none';
            void list.offsetHeight;
            list.style.display = '';
        }

        const seg = document.getElementById('setLibTextSize');
        if (seg) {
            seg.querySelectorAll('.seg-btn').forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-size') === valid);
            });
        }
    };

    settingsMod.previewLibraryTextSize = function(size) {
        const valid = (size === 'sm' || size === 'md' || size === 'lg') ? size : 'md';
        settingsMod._pendingLibTextSize = valid;
        settingsMod.applyLibraryTextSize(valid);
    };

    settingsMod.setLibraryTextSize = function(size) {
        const valid = (size === 'sm' || size === 'md' || size === 'lg') ? size : 'md';
        settingsMod._pendingLibTextSize = null;
        if (typeof userSettings === 'undefined' || !userSettings) {
            try { userSettings = JSON.parse(localStorage.getItem('mnotes_settings')) || {}; }
            catch (e) { userSettings = {}; }
        }
        userSettings.libTextSize = valid;
        safeSetLocal('mnotes_settings', JSON.stringify(userSettings));
        settingsMod.applyLibraryTextSize(valid);
    };

    settingsMod.syncScoreSettingsUI = function() {
        if (typeof userSettings === 'undefined' || !userSettings) {
            try { userSettings = JSON.parse(localStorage.getItem('mnotes_settings')) || {}; }
            catch (e) { userSettings = {}; }
        }
        const openMode = (userSettings.scoreOpenMode === 'half') ? 'half' : 'full';
        const segMode = document.getElementById('setScoreOpenMode');
        if (segMode) {
            segMode.querySelectorAll('.seg-btn').forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-mode') === openMode);
            });
        }
    };

    settingsMod.setScoreOpenMode = function(mode) {
        if (typeof userSettings === 'undefined' || !userSettings) {
            try { userSettings = JSON.parse(localStorage.getItem('mnotes_settings')) || {}; }
            catch (e) { userSettings = {}; }
        }
        userSettings.scoreOpenMode = (mode === 'half') ? 'half' : 'full';
        safeSetLocal('mnotes_settings', JSON.stringify(userSettings));
        settingsMod.syncScoreSettingsUI();
        if (window.mNotes?.ui?.visuals && typeof window.mNotes.ui.visuals.syncHalfModeUI === 'function') {
            window.mNotes.ui.visuals.syncHalfModeUI();
        }
    };

    settingsMod.syncKeyBadgeActionUI = function() {
        if (typeof userSettings === 'undefined' || !userSettings) {
            try { userSettings = JSON.parse(localStorage.getItem('mnotes_settings')) || {}; }
            catch (e) { userSettings = {}; }
        }
        const action = (userSettings.keyBadgeAction === 'capo') ? 'capo' : 'key';
        const seg = document.getElementById('setKeyBadgeAction');
        if (seg) {
            seg.querySelectorAll('.seg-btn').forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-val') === action);
            });
        }
    };

    settingsMod.setKeyBadgeAction = function(mode, opts) {
        if (typeof userSettings === 'undefined' || !userSettings) {
            try { userSettings = JSON.parse(localStorage.getItem('mnotes_settings')) || {}; }
            catch (e) { userSettings = {}; }
        }
        const prevMode = (userSettings.keyBadgeAction === 'capo') ? 'capo' : 'key';
        const nextMode = (mode === 'capo') ? 'capo' : 'key';
        userSettings.keyBadgeAction = nextMode;
        safeSetLocal('mnotes_settings', JSON.stringify(userSettings));
        if (!(opts && opts.fromSync) && prevMode !== nextMode && typeof window.recordAndSyncAccountPrefs === 'function') {
            window.recordAndSyncAccountPrefs({ keyBadgeAction: nextMode });
        }
        settingsMod.syncKeyBadgeActionUI();
        if (window.mNotes?.ui?.player?.refreshPreserveHeader) window.mNotes.ui.player.refreshPreserveHeader();
        else if (typeof refreshPlayerUI === 'function') refreshPlayerUI();
    };

    settingsMod.syncAttachmentOpacityUI = function() {
        let pct = 100;
        if (typeof FloatingTools !== 'undefined' && typeof FloatingTools.getViewPrefs === 'function') {
            const p = FloatingTools.getViewPrefs();
            if (p && p.opacity !== undefined) pct = Math.round(Number(p.opacity) * 100);
        }
        pct = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 100));
        const rng = document.getElementById('setAttachmentOpacity');
        const val = document.getElementById('valAttachmentOpacity');
        if (rng) rng.value = String(pct);
        if (val) val.textContent = pct + '%';
    };

    settingsMod.onAttachmentOpacityInput = function(rawVal) {
        const n = Number(rawVal);
        const pct = Math.max(0, Math.min(100, Number.isFinite(n) ? Math.round(n) : 100));
        const val = document.getElementById('valAttachmentOpacity');
        if (val) val.textContent = pct + '%';
        if (typeof FloatingTools !== 'undefined' && typeof FloatingTools.setOpacityPercent === 'function') {
            FloatingTools.setOpacityPercent(pct);
        }
    };

    // --- Aliases ---
    window.onAttachmentOpacityInput = settingsMod.onAttachmentOpacityInput;
    window.syncAttachmentOpacityUI = settingsMod.syncAttachmentOpacityUI;
    window.setKeyBadgeAction = settingsMod.setKeyBadgeAction;
    window.setScoreOpenMode = settingsMod.setScoreOpenMode;
    window.syncScoreSettingsUI = settingsMod.syncScoreSettingsUI;
    window.openSettings = settingsMod.open;
    window.closeSettings = settingsMod.close;
    window.saveDeviceLockSetting = settingsMod.saveDeviceLock;
    window.saveSettings = settingsMod.save;
    window.applyTheme = settingsMod.applyTheme;
    window.applyMetronomePitch = settingsMod.applyMetronomePitch;
    window.applySyncedAccountPrefsToUI = settingsMod.applySyncedPrefs;
    window.applyLibraryTextSize = settingsMod.applyLibraryTextSize;
    window.previewLibraryTextSize = settingsMod.previewLibraryTextSize;
    window.setLibraryTextSize = settingsMod.setLibraryTextSize;
    window.toggleLanguage = settingsMod.toggleLanguage;
    window.applyTranslations = settingsMod.applyTranslations;
    window.applyMobileForce = settingsMod.applyMobileForce;

    // Εφαρμογή αποθηκευμένου θέματος & μεγέθους γραμμάτων βιβλιοθήκης στην εκκίνηση
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            settingsMod.applyTheme();
            settingsMod.applyMetronomePitch();
            settingsMod.applyLibraryTextSize();
            settingsMod.syncKeyBadgeActionUI();
            settingsMod.syncScoreSettingsUI();
        });
    } else {
        settingsMod.applyTheme();
        settingsMod.applyMetronomePitch();
        settingsMod.applyLibraryTextSize();
        settingsMod.syncKeyBadgeActionUI();
        settingsMod.syncScoreSettingsUI();
    }

})(window.mNotes.ui.settings);
