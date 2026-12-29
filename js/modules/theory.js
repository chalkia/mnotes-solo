/**
 * mNotes Theory Module
 * Handles Transposition, Capo, and Chord logic
 */

window.mNotes = window.mNotes || {};
window.mNotes.ui = window.mNotes.ui || {};
window.mNotes.theory = window.mNotes.theory || {};

(function(theory) {

    theory.transUp = function() {
        if (typeof state === 'undefined') return;
        state.t = (state.t || 0) + 1;
        if (state.t > 11) state.t = 11;
        theory.refreshPlayerUI();
    };

    theory.transDown = function() {
        if (typeof state === 'undefined') return;
        state.t = (state.t || 0) - 1;
        if (state.t < -11) state.t = -11;
        theory.refreshPlayerUI();
    };

    theory.capoUp = function() {
        if (typeof state === 'undefined') return;
        
        let max = 12;
        if (typeof userSettings !== 'undefined' && userSettings.maxCapo) {
            max = parseInt(userSettings.maxCapo);
        }
        
        if (state.c < max) {
            state.c = (state.c || 0) + 1;
        } else {
            state.c = 0; 
        }
        
        theory.refreshPlayerUI();
    };

    theory.capoDown = function() {
        if (typeof state === 'undefined') return;
        if (state.c > 0) {
            state.c = (state.c || 0) - 1;
            theory.refreshPlayerUI();
        }
    };

    theory.refreshPlayerUI = function() {
        if (currentSongId && typeof library !== 'undefined') {
            const s = library.find(x => x.id === currentSongId);
            if (s && typeof renderPlayer === 'function') {
                renderPlayer(s);
                if (typeof applyScrollBtnVisibility === 'function') applyScrollBtnVisibility();
            }
        }
        theory.updateTransDisplay();
        if (typeof renderSidebar === 'function') renderSidebar();
        if (window.mNotes?.ui?.visuals?.relayoutActiveVisual && window.isVisualLayerOpen) {
            window.mNotes.ui.visuals.relayoutActiveVisual();
        }
        if (typeof FloatingTools !== 'undefined' && FloatingTools.instances) {
            Object.keys(FloatingTools.instances).forEach(vid => {
                const inst = FloatingTools.instances[vid];
                if (inst && inst.kind === 'abc' && !inst.isMinimized && inst.el && inst.el.style.display !== 'none') {
                    FloatingTools.refreshContent(vid);
                }
            });
        }
    };

    theory.updateTransDisplay = function() {
        const dValT = document.getElementById('val-t'); 
        const dValC = document.getElementById('val-c'); 
        const mValT = document.getElementById('drawer-val-t'); 
        const mValC = document.getElementById('drawer-val-c'); 

        const tTxt = (state.t > 0 ? "+" : "") + state.t;
        
        const tModified = Boolean(state.t);
        const cModified = Boolean(state.c);
        [dValT, mValT].forEach(el => {
            if (!el) return;
            el.innerText = tTxt;
            el.classList.toggle('is-modified', tModified);
            el.classList.toggle('is-accent', tModified);
            const box = el.closest('.stepper');
            if (box) box.classList.toggle('is-modified', tModified);
        });
        [dValC, mValC].forEach(el => {
            if (!el) return;
            el.innerText = state.c;
            el.classList.toggle('is-modified', cModified);
            el.classList.toggle('is-accent', cModified);
            const box = el.closest('.stepper');
            if (box) box.classList.toggle('is-modified', cModified);
        });
        if (typeof window.syncDrawerControlsState === 'function') window.syncDrawerControlsState();
    };

    theory.autoCapo = function() {
        const result = theory.calculateSmartCapo();
        if (result.msg === "No chords!") {
            if (typeof showToast === 'function') showToast(result.msg, "warning");
            return;
        }
        state.c = result.best;
        theory.refreshPlayerUI();
        if (typeof showToast === 'function') showToast(t('msg_smart_capo_applied', "Smart Capo: +{capo}").replace('{capo}', result.best));
    };

    theory.calculateSmartCapo = function() {
        if (typeof currentSongId === 'undefined' || !currentSongId) return { msg: "No chords!", best: 0 };
        const s = library.find(x => x.id === currentSongId);
        if (!s || !s.body) return { msg: "No chords!", best: 0 };

        const cm = (typeof window !== 'undefined' && window.MNotesChordMarkup) ? window.MNotesChordMarkup : null;
        const text = (s.body || "") + "\n" + (s.intro || "") + "\n" + (s.interlude || "");
        const songChords = (cm && typeof cm.extractChords === 'function')
            ? cm.extractChords(text)
            : (() => {
                const list = [];
                const chordRx = /\[([A-G][b#]?[a-zA-Z0-9#\/+-]*|[a-g][b#]?)(?![a-z])\]/g;
                let match;
                while ((match = chordRx.exec(text)) !== null) list.push(match[1]);
                const bangRx = /!([A-G][b#]?[a-zA-Z0-9#\/+-]*|[a-g][b#]?)(?![a-z])/g;
                while ((match = bangRx.exec(text)) !== null) list.push(match[1]);
                return list;
            })();

        if (songChords.length === 0) return { msg: "No chords!", best: 0 };

        const easyChords = ["C", "G", "D", "A", "E", "Am", "Dm", "Em", "Cmaj7", "G7", "D7", "A7", "E7", "Am7", "Dm7", "Em7"];
        let bestCapo = 0;
        let maxEasy = -1;

        let maxCapoLimit = 12;
        if (typeof userSettings !== 'undefined' && userSettings.maxCapo) {
            maxCapoLimit = parseInt(userSettings.maxCapo);
        }

        for (let c = 0; c <= maxCapoLimit; c++) {
            let easyCount = 0;
            songChords.forEach(chord => {
                if (typeof getNote === 'function') {
                    try {
                        const transposed = getNote(chord, -c, { ignorePreferences: true });
                        if (easyChords.includes(transposed)) easyCount++;
                    } catch(e) {}
                }
            });
            if (easyCount > maxEasy) {
                maxEasy = easyCount;
                bestCapo = c;
            }
        }
        return { msg: "Success", best: bestCapo };
    };

    // --- Aliases ---
    window.transUp = theory.transUp;
    window.transDown = theory.transDown;
    window.capoUp = theory.capoUp;
    window.capoDown = theory.capoDown;
    window.autoCapo = theory.autoCapo;
    window.calculateSmartCapo = theory.calculateSmartCapo;
    window.refreshPlayerUI = theory.refreshPlayerUI;
    window.updateTransDisplay = theory.updateTransDisplay;

})(window.mNotes.theory);
