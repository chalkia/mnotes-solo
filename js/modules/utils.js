/**
 * mNotes Utils Module
 * Part of the "Babushka" Refactoring Project
 */

// Initialize the global Namespace
window.mNotes = window.mNotes || {};
window.mNotes.core = window.mNotes.core || {};
window.mNotes.core.utils = window.mNotes.core.utils || {};
window.mNotes.logic = window.mNotes.logic || {};
window.mNotes.ui = window.mNotes.ui || {};

(function(utils) {

    var activeToast = null;
    var activeToastTimer = null;

    /**
     * Εμφάνιση Toast μηνύματος (προαιρετικά με action button & διάρκεια)
     */
    utils.showToast = function(msg, type = 'info', opts = {}) {
        if (window.mToast && typeof window.mToast.show === 'function') {
            return window.mToast.show(msg, type, opts);
        }
        if (activeToast && activeToast.parentNode) {
            clearTimeout(activeToastTimer);
            activeToast.parentNode.removeChild(activeToast);
            activeToast = null;
        }

        var o = (opts && typeof opts === 'object') ? opts : {};
        var durationMs = (typeof o.durationMs === 'number' && o.durationMs > 0) ? o.durationMs : 3000;
        var hasAction = Boolean(o.actionLabel && typeof o.onAction === 'function');

        var div = document.createElement("div");
        activeToast = div;
        div.id = "mnotesActiveToast";

        var bgColor = "#222";
        if (type === 'success') {
            bgColor = "#2e7d32"; // Πράσινο (συγχρονισμός / cloud)
        } else if (type === 'warning') {
            bgColor = "#e65100"; // Πορτοκαλί (offline αποθήκευση)
        } else if (type === 'error') {
            bgColor = "#c62828"; // Κόκκινο (σφάλμα)
        }

        if (hasAction) {
            var span = document.createElement('span');
            span.innerHTML = msg;
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'toast-action-btn';
            btn.textContent = o.actionLabel;
            btn.style.cssText = 'margin-left:10px; padding:4px 10px; border-radius:14px; border:1px solid rgba(255,255,255,0.45); background:rgba(255,255,255,0.16); color:#fff; font-weight:700; font-size:13px; cursor:pointer;';
            btn.onclick = function(ev) {
                ev.stopPropagation();
                clearTimeout(activeToastTimer);
                if (div.parentNode) div.parentNode.removeChild(div);
                if (activeToast === div) activeToast = null;
                o.onAction();
            };
            div.appendChild(span);
            div.appendChild(btn);
        } else {
            div.innerHTML = msg;
        }
        
        div.style.position = "fixed";
        div.style.bottom = hasAction ? "18px" : "80px";
        div.style.left = "50%";
        div.style.transform = "translateX(-50%)"; 
        div.style.backgroundColor = bgColor; 
        div.style.color = "#fff";           
        div.style.padding = "8px 18px";    
        div.style.borderRadius = "30px";    
        div.style.fontSize = "14px";
        div.style.fontWeight = "bold";
        div.style.boxShadow = "0 6px 20px rgba(0,0,0,0.5)"; 
        div.style.zIndex = "9000";   
        div.style.opacity = "0";
        div.style.maxWidth = hasAction ? "calc(100vw - 140px)" : "85vw";
        div.style.textAlign = "center";
        div.style.display = hasAction ? "inline-flex" : "block";
        div.style.alignItems = "center";
        div.style.justifyContent = "center";
        div.style.flexWrap = "wrap";
        div.style.gap = "4px";
        div.style.pointerEvents = hasAction ? "auto" : "none";
        div.style.transition = "opacity 0.3s ease-in-out, transform 0.3s";
        
        document.body.appendChild(div);

        requestAnimationFrame(() => {
            div.style.opacity = "1";
            div.style.transform = "translateX(-50%) translateY(-10px)";
        });

        activeToastTimer = setTimeout(function() {
            div.style.opacity = "0";
            div.style.transform = "translateX(-50%) translateY(0)";
            setTimeout(function() {
                if (div.parentNode) div.parentNode.removeChild(div);
                if (activeToast === div) activeToast = null;
            }, 300);
        }, durationMs);
    };

    /**
     * Custom Confirm Modal
     */
    utils.mConfirm = function(msg, isDanger = false) {
        if (window.mDialog && typeof window.mDialog.confirm === 'function') {
            return isDanger ? window.mDialog.dangerConfirm({ message: msg }) : window.mDialog.confirm({ message: msg });
        }
        return new Promise((resolve) => {
            const modal = document.getElementById('mConfirmModal');
            if (!modal) { resolve(confirm(msg)); return; }
            
            const msgEl = document.getElementById('mConfirmMsg');
            if (msgEl) msgEl.innerText = msg;
            
            const icon = document.getElementById('mConfirmIcon');
            const okBtn = document.getElementById('btnMConfirmOk');
            
            if (isDanger && icon && okBtn) {
                icon.className = 'fas fa-exclamation-triangle';
                icon.style.color = 'var(--danger, #ff4444)';
                okBtn.style.background = 'var(--danger, #ff4444)';
                okBtn.style.color = '#fff';
            } else if (icon && okBtn) {
                icon.className = 'fas fa-question-circle';
                icon.style.color = 'var(--accent, #ff9800)';
                okBtn.style.background = 'var(--accent, #ff9800)';
                okBtn.style.color = '#000';
            }
            
            modal.style.display = 'flex';
            
            const btnCancel = document.getElementById('btnMConfirmCancel');
            
            const cleanup = () => {
                modal.style.display = 'none';
                if (btnCancel) btnCancel.removeEventListener('click', onCancel);
                if (okBtn) okBtn.removeEventListener('click', onOk);
            };
            const onCancel = () => { cleanup(); resolve(false); };
            const onOk = () => { cleanup(); resolve(true); };
            
            if (btnCancel) btnCancel.addEventListener('click', onCancel);
            if (okBtn) okBtn.addEventListener('click', onOk);
        });
    };

    /**
     * Custom Prompt Modal
     */
    utils.mPrompt = function(msg, defaultVal = "", checkboxOpts = null) {
        if (window.mDialog && typeof window.mDialog.prompt === 'function') {
            return window.mDialog.prompt({
                message: msg,
                defaultValue: defaultVal,
                checkbox: checkboxOpts
            });
        }
        return new Promise((resolve) => {
            const modal = document.getElementById('mPromptModal');
            if (!modal) { resolve(prompt(msg, defaultVal)); return; }
            
            const msgEl = document.getElementById('mPromptMsg');
            if (msgEl) msgEl.innerText = msg;
            
            const input = document.getElementById('mPromptInput');
            if (input) {
                input.value = defaultVal;
            }

            const chkContainer = document.getElementById('mPromptCheckboxContainer');
            const chkInput = document.getElementById('mPromptCheckbox');
            const chkLabel = document.getElementById('mPromptCheckboxLabel');

            if (checkboxOpts && chkContainer && chkInput && chkLabel) {
                chkLabel.innerText = checkboxOpts.label || (typeof t === 'function' ? t('lbl_option', 'Επιλογή') : 'Επιλογή');
                chkInput.checked = !!checkboxOpts.defaultChecked;
                chkContainer.style.display = 'block';
            } else if (chkContainer) {
                chkContainer.style.display = 'none';
            }

            modal.style.display = 'flex';
            if (input) input.focus();
            
            const btnCancel = document.getElementById('btnMPromptCancel');
            const btnOk = document.getElementById('btnMPromptOk');
            
            const cleanup = () => {
                modal.style.display = 'none';
                if (btnCancel) btnCancel.removeEventListener('click', onCancel);
                if (btnOk) btnOk.removeEventListener('click', onOk);
                if (input) input.removeEventListener('keyup', onEnter);
            };
            
            const onCancel = () => { cleanup(); resolve(null); };
            const onOk = () => { 
                cleanup(); 
                if (checkboxOpts) {
                    resolve({ value: input ? input.value : null, checked: chkInput ? chkInput.checked : false });
                } else {
                    resolve(input ? input.value : null); 
                }
            };
            const onEnter = (e) => { if (e.key === 'Enter') onOk(); };
            
            if (btnCancel) btnCancel.addEventListener('click', onCancel);
            if (btnOk) btnOk.addEventListener('click', onOk);
            if (input) input.addEventListener('keyup', onEnter);
        });
    };


    /**
     * Εξαγωγή YouTube ID από URL
     */
    utils.getYoutubeId = function(url) {
        if (!url) return null; 
        var regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=|shorts\/)([^#\&\?]*).*/; 
        var match = url.match(regExp); 
        return (match && match[2].length === 11) ? match[2] : null; 
    };

    function parseYoutubeTimeValue(raw) {
        if (raw === undefined || raw === null) return 0;
        let val = String(raw);
        try { val = decodeURIComponent(val); } catch (_) {}
        val = val.trim();
        if (!val || val.startsWith('-')) return 0;

        // 1. Απλός αριθμός ή δευτερόλεπτα με 's' (π.χ. 95, 95s)
        const secMatch = val.match(/^(\d+)s?$/i);
        if (secMatch) {
            const n = parseInt(secMatch[1], 10);
            return (Number.isFinite(n) && n > 0) ? n : 0;
        }

        // 2. Μορφή h/m/s (π.χ. 1m35s, 1h2m3s, 2m, 1h30s)
        const hmsMatch = val.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/i);
        if (hmsMatch && (hmsMatch[1] !== undefined || hmsMatch[2] !== undefined || hmsMatch[3] !== undefined)) {
            const h = hmsMatch[1] ? parseInt(hmsMatch[1], 10) : 0;
            const m = hmsMatch[2] ? parseInt(hmsMatch[2], 10) : 0;
            const s = hmsMatch[3] ? parseInt(hmsMatch[3], 10) : 0;
            const total = h * 3600 + m * 60 + s;
            return (Number.isFinite(total) && total > 0) ? total : 0;
        }

        // 3. Μορφή mm:ss ή hh:mm:ss (π.χ. 1:35, 1:02:03)
        if (/^\d+:\d+(?::\d+)?$/.test(val)) {
            const parts = val.split(':').map(p => parseInt(p, 10));
            if (parts.some(n => !Number.isFinite(n) || n < 0)) return 0;
            if (parts.length === 2) {
                if (parts[1] >= 60) return 0;
                const total = parts[0] * 60 + parts[1];
                return total > 0 ? total : 0;
            }
            if (parts.length === 3) {
                if (parts[1] >= 60 || parts[2] >= 60) return 0;
                const total = parts[0] * 3600 + parts[1] * 60 + parts[2];
                return total > 0 ? total : 0;
            }
        }

        return 0;
    }

    /**
     * Εξαγωγή χρόνου έναρξης (σε ακέραια δευτερόλεπτα >= 0) από σύνδεσμο YouTube.
     * Διαβάζει ?t= / &t= / #t= / ?start= / &start= (95, 95s, 1m35s, 1h2m3s, 1:35, 1:02:03).
     */
    utils.getYoutubeStart = function(url) {
        if (!url || typeof url !== 'string') return 0;
        const trimmed = url.trim();
        if (!trimmed) return 0;
        if (!/(?:youtube\.com|youtu\.be|youtube-nocookie\.com)/i.test(trimmed)) return 0;

        const hashIdx = trimmed.indexOf('#');
        const mainPart = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
        const hashPart = hashIdx >= 0 ? trimmed.slice(hashIdx + 1) : '';
        const qIdx = mainPart.indexOf('?');
        const queryPart = qIdx >= 0 ? mainPart.slice(qIdx + 1) : '';

        const chunks = [];
        if (queryPart) chunks.push(...queryPart.split('&'));
        if (hashPart) chunks.push(...hashPart.split('&'));

        for (let i = 0; i < chunks.length; i++) {
            const part = chunks[i];
            if (!part) continue;
            const eqIdx = part.indexOf('=');
            if (eqIdx <= 0) continue;
            const key = part.slice(0, eqIdx).trim().toLowerCase();
            if (key === 't' || key === 'start') {
                const sec = parseYoutubeTimeValue(part.slice(eqIdx + 1));
                if (sec > 0) return sec;
            }
        }
        return 0;
    };

    /**
     * Transpose Note Logic
     */
    utils.getNote = function(note, semitones, opts = {}) {
        if (!note || note === "-" || note === "") return note;
        // Do NOT return early for semitones === 0 unless we also have no preferences to apply.
        // It's safer to always run it so formatting (e.g. Db -> C# if set to sharps) applies.

        const transposePart = (part) => {
            let match = part.match(/^[A-Ga-g][#b]?/);
            if (!match) return part; 
            
            let root = match[0];
            let suffix = part.substring(root.length);
            let isLower = (root === root.toLowerCase());
            let searchRoot = root.charAt(0).toUpperCase() + root.slice(1).toLowerCase();
            
            const SHARP = (typeof NOTES !== 'undefined') ? NOTES : ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
            const FLAT  = (typeof NOTES_FLAT !== 'undefined') ? NOTES_FLAT : ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
            
            let index = SHARP.indexOf(searchRoot);
            if (index === -1) index = FLAT.indexOf(searchRoot);
            if (index === -1) return part; 
            
            let newIndex = (index + semitones) % 12;
            if (newIndex < 0) newIndex += 12;
            
            let outScale;
            let mode = (typeof userSettings !== 'undefined' && userSettings.accidentalMode) ? userSettings.accidentalMode : 'scale';
            if (opts.ignorePreferences) mode = 'scale';
            
            if (semitones === 0 && mode === 'scale') {
                // ⚠️ ΕΠΙΣΤΡΕΦΟΥΜΕ `part`, ΟΧΙ `note`.
                // Το `note` είναι η παράμετρος της ΕΞΩΤΕΡΙΚΗΣ getNote — ολόκληρη η
                // συγχορδία. Εδώ μέσα δουλεύουμε σε ΜΙΣΟ (το `part`). Στις slash
                // συγχορδίες η getNote καλεί δύο φορές την transposePart και ενώνει
                // με «/», οπότε με `note` το C/E γινόταν C/E/C/E.
                // Στις απλές συγχορδίες δεν φαινόταν, γιατί εκεί note === part.
                return part;
            }

            if (mode === 'sharps') {
                outScale = SHARP;
            } else if (mode === 'flats') {
                outScale = FLAT;
            } else {
                let refRoot = null;
                let isMinor = false;
                
                if (opts.baseKey && opts.baseKey !== "-" && opts.baseKey !== "") {
                    // Compute the visual key strictly by theory to find its accidentals
                    let refKey = utils.getNote(opts.baseKey, opts.keyTranspose || 0, { ignorePreferences: true });
                    let kMatch = refKey.match(/^[A-Ga-g][#b]?/);
                    if (kMatch) {
                        refRoot = kMatch[0].charAt(0).toUpperCase() + kMatch[0].slice(1).toLowerCase();
                        isMinor = (refKey.indexOf('m') !== -1 && refKey.indexOf('maj') === -1);
                    }
                }
                
                if (!refRoot) {
                    refRoot = searchRoot;
                    isMinor = (suffix.startsWith('m') && !suffix.startsWith('maj')) || suffix.startsWith('-');
                }
                
                let refIndex = SHARP.indexOf(refRoot);
                if (refIndex === -1) refIndex = FLAT.indexOf(refRoot);
                if (refIndex === -1) refIndex = newIndex;
                
                const majorPref = (typeof THEORY_MAJOR_PREF !== 'undefined') ? THEORY_MAJOR_PREF : ['sharp','flat','sharp','flat','sharp','flat','sharp','sharp','flat','sharp','flat','sharp'];
                const minorPref = (typeof THEORY_MINOR_PREF !== 'undefined') ? THEORY_MINOR_PREF : ['flat','sharp','flat','flat','sharp','flat','sharp','flat','sharp','sharp','flat','sharp'];
                
                let theoryPreference = isMinor ? minorPref[refIndex] : majorPref[refIndex];
                outScale = (theoryPreference === 'sharp') ? SHARP : FLAT;
            }
        
            let transposedNote = outScale[newIndex];
            if (isLower) transposedNote = transposedNote.toLowerCase();
            return transposedNote + suffix;
        };

        if (note.includes('/')) {
            let parts = note.split('/');
            return `${transposePart(parts[0])}/${transposePart(parts[1])}`;
        }
        return transposePart(note);
    };

    utils.CHORD_RX_STR = (typeof window !== 'undefined' && window.MNOTES_CHORD_RX_STR)
        ? window.MNOTES_CHORD_RX_STR
        : "([A-G][b#]?[a-zA-Z0-9#\\/+-]*|[a-g][b#]?)(?![a-z])";

    utils.normalizeChordMarkup = function(text) {
        if (typeof window !== 'undefined' && typeof window.normalizeChordMarkup === 'function') {
            return window.normalizeChordMarkup(text);
        }
        if (text == null) return "";
        const chordRx = utils.CHORD_RX_STR;
        return String(text)
            .replace(/\r\n?/g, '\n')
            .replace(new RegExp(`\\[${chordRx}\\][ ]?`, 'g'), "!$1 ")
            .replace(new RegExp(`!${chordRx}![ ]?`, 'g'), "!$1 ")
            .replace(/[ \t]+$/gm, '')
            .replace(/\n+$/g, '');
    };

    /**
     * Parse Meta Lines for Chords (Intro/Interlude)
     */
    utils.parseMetaLine = function(text, baseKey = "-", keyTranspose = 0) {
        if (!text) return "";
        const transposeVal = (typeof state !== 'undefined' && state) ? ((state.t || 0) - (state.c || 0)) : 0;
        const cm = (typeof window !== 'undefined' && window.MNotesChordMarkup) ? window.MNotesChordMarkup : null;
        if (cm && typeof cm.tokenizeBangLine === 'function') {
            const tokens = cm.tokenizeBangLine(String(text).replace(/\r\n?/g, '\n'));
            return tokens.map(tok => {
                if (tok.type === 'chord') {
                    let chord = tok.chord;
                    let translated = (typeof utils.getNote === 'function')
                        ? utils.getNote(chord, transposeVal, { baseKey: baseKey, keyTranspose: keyTranspose })
                        : chord;
                    return `<span class="chord" style="display:inline; position:static; font-size:inherit; color: var(--chord-color);">${translated}</span>`;
                }
                return tok.type === 'tag' ? tok.raw : tok.value;
            }).join('');
        }
        const normText = utils.normalizeChordMarkup(text);
        const bangRx = new RegExp(`!${utils.CHORD_RX_STR}`, 'g');

        return normText.replace(bangRx, (match, chord) => {
            let firstChar = chord.charAt(0).toUpperCase();
            let restOfChord = chord.slice(1);
            let calculationChord = firstChar + restOfChord;

            let translated = (typeof utils.getNote === 'function') ? utils.getNote(calculationChord, transposeVal, { baseKey: baseKey, keyTranspose: keyTranspose }) : chord;
            
            if (chord.charAt(0) === chord.charAt(0).toLowerCase()) {
                translated = translated.charAt(0).toLowerCase() + translated.slice(1);
            }

            return `<span class="chord" style="display:inline; position:static; font-size:inherit; color: var(--chord-color);">${translated}</span>`;
        });
    };

    /**
     * Η τονικότητα όπως την ακούει ΑΥΤΟΣ ο χρήστης.
     *
     * Η στήλη `key` κρατά την τονικότητα του τραγουδιού όπως γράφτηκε — και σε
     * μπάντα, όπως τη θέλει η μπάντα. Η προσωπική μεταφορά είναι χωριστό στρώμα.
     * Για τη βιβλιοθήκη και την αναζήτηση όμως μετράει το τι ακούει ο χρήστης:
     * αν έχει μεταφέρει το τραγούδι, γι' αυτόν είναι πλέον σε άλλη τονικότητα.
     *
     * Για το τραγούδι που είναι ανοιχτό τώρα μετράει η ζωντανή μεταφορά
     * (state.t), γιατί μπορεί να την αλλάζει εκείνη τη στιγμή. Για τα υπόλοιπα
     * μετράει η αποθηκευμένη (personal_transpose).
     */
    utils.getEffectiveKey = function(song) {
        if (!song || !song.key || song.key === "-") return (song && song.key) || "";

        var isCurrent = (typeof currentSongId !== 'undefined') && song.id === currentSongId;
        var semis = (isCurrent && typeof state !== 'undefined' && typeof state.t === 'number')
            ? state.t
            : (song.personal_transpose || 0);

        if (!semis) return song.key;
        try {
            return utils.getNote(song.key, semis, { baseKey: song.key, keyTranspose: semis });
        } catch (e) {
            return song.key;
        }
    };

    /**
     * Unified check for ABC score attachments / user_assets rows.
     */
    utils.isAbcAttachment = function(att) {
        if (!att || typeof att !== 'object') return false;
        var cat = String(att.category || '').toLowerCase().trim();
        var fType = String(att.file_type || att.type || '').toLowerCase().trim();
        if (cat === 'score' || fType === 'score') return true;
        var rawUrl = String(att.url || att.file_url || '');
        var cleanUrl = rawUrl.split('?')[0].split('#')[0].toLowerCase().trim();
        if (cleanUrl.endsWith('.abc')) return true;
        var name = String(att.name || att.custom_name || '').toLowerCase().trim();
        if (name.endsWith('.abc')) return true;
        return false;
    };

    var _detectedKindCache = Object.create(null);

    function _normalizeProbe(att) {
        if (typeof att === 'string') return { url: att, name: '' };
        if (!att || typeof att !== 'object') return {};
        return att;
    }

    function _extKindFromString(str) {
        var clean = String(str || '').split('?')[0].split('#')[0].toLowerCase().trim();
        if (!clean) return 'unknown';
        if (/\.abc$/i.test(clean)) return 'abc';
        if (/\.pdf$/i.test(clean)) return 'pdf';
        if (/\.(jpg|jpeg|png|webp|gif|svg|bmp|avif)$/i.test(clean)) return 'image';
        return 'unknown';
    }

    /**
     * Ανιχνεύει τύπο αρχείου από τα πρώτα bytes (magic numbers):
     * '%PDF' -> 'pdf', PNG/JPEG/GIF/WebP/BMP/SVG -> 'image', ABC header -> 'abc', αλλιώς 'unknown'.
     */
    utils.detectAttachmentKindFromBytes = function(bytesLike) {
        if (!bytesLike) return 'unknown';
        var b = bytesLike instanceof Uint8Array
            ? bytesLike
            : (bytesLike instanceof ArrayBuffer ? new Uint8Array(bytesLike) : null);
        if (!b || b.length < 3) return 'unknown';

        // %PDF
        if (b.length >= 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) {
            return 'pdf';
        }
        // PNG: 89 50 4E 47
        if (b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) {
            return 'image';
        }
        // JPEG: FF D8 FF
        if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) {
            return 'image';
        }
        // GIF8
        if (b.length >= 4 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) {
            return 'image';
        }
        // BM (BMP)
        if (b[0] === 0x42 && b[1] === 0x4D) {
            return 'image';
        }
        // WebP: RIFF....WEBP
        if (b.length >= 12 &&
            b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
            b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) {
            return 'image';
        }
        // ASCII inspection for <svg or ABC header
        var head = '';
        var limit = Math.min(b.length, 64);
        for (var i = 0; i < limit; i++) head += String.fromCharCode(b[i]);
        var trimmed = head.trim();
        if (/^<svg[\s>]/i.test(trimmed) || /^<\?xml[^>]*>[\s\S]*<svg/i.test(trimmed)) return 'image';
        if (/^(%%mnotes-tab:|X:\s*\d+)/m.test(trimmed)) return 'abc';
        return 'unknown';
    };

    function _kindFromContentType(ct) {
        var c = String(ct || '').split(';')[0].toLowerCase().trim();
        if (!c) return 'unknown';
        if (c === 'application/pdf' || c.endsWith('/pdf')) return 'pdf';
        if (c.indexOf('image/') === 0) return 'image';
        if (c.indexOf('abc') !== -1) return 'abc';
        return 'unknown';
    }

    /**
     * Σύγχρονη κατάταξη συνημμένου: 'abc' | 'pdf' | 'image' | 'unknown'.
     * ΠΟΤΕ δεν υποθέτει 'pdf' όταν δεν είναι σαφές!
     */
    utils.getAttachmentKind = function(att) {
        var probe = _normalizeProbe(att);
        if (utils.isAbcAttachment(probe)) return 'abc';

        var rawUrl = String(probe.url || probe.file_url || '').trim();
        if (/^data:image\//i.test(rawUrl)) return 'image';
        if (/^data:application\/pdf/i.test(rawUrl)) return 'pdf';
        if (/^data:text\/(vnd\.)?abc/i.test(rawUrl)) return 'abc';

        if (probe.content && typeof probe.content === 'string' && /^(?:%%mnotes-tab:|X:\s*\d+)/m.test(probe.content)) {
            return 'abc';
        }

        // Έλεγχος ρητού MIME / file_type (προσοχή: 'document' και 'visual' ΔΕΝ είναι μόνο PDF!)
        var fType = String(probe.mime || probe.file_type || probe.type || '').toLowerCase().trim();
        if (fType) {
            if (fType.indexOf('pdf') !== -1) return 'pdf';
            if (fType.indexOf('image') !== -1 || fType === 'img' || /^(jpg|jpeg|png|webp|gif|svg|bmp|avif)$/.test(fType)) return 'image';
        }

        // Έλεγχος κατάληξης από URL και έπειτα από όνομα (με κενά/ελληνικά/κόμματα)
        var fromUrl = _extKindFromString(rawUrl);
        if (fromUrl !== 'unknown') return fromUrl;

        var rawName = String(probe.name || probe.custom_name || '').trim();
        var fromName = _extKindFromString(rawName);
        if (fromName !== 'unknown') return fromName;

        // Πρώτα bytes / signature αν παρασχέθηκαν συγχρονισμένα
        if (probe.bytes) {
            var fromBytes = utils.detectAttachmentKindFromBytes(probe.bytes);
            if (fromBytes !== 'unknown') return fromBytes;
        }

        if (rawUrl && _detectedKindCache[rawUrl]) {
            return _detectedKindCache[rawUrl];
        }
        return 'unknown';
    };

    /**
     * Ασύγχρονη αναγνώριση όταν getAttachmentKind === 'unknown' (π.χ. παλιά URL χωρίς κατάληξη):
     * ελέγχει HEAD Content-Type και, αν χρειαστεί, τα πρώτα 16 bytes ('%PDF', PNG, JPEG, WebP, GIF).
     */
    utils.detectAttachmentKind = async function(att) {
        var sync = utils.getAttachmentKind(att);
        if (sync !== 'unknown') return sync;

        var probe = _normalizeProbe(att);
        var url = String(probe.url || probe.file_url || '').trim();
        if (!url) return 'unknown';
        if (_detectedKindCache[url]) return _detectedKindCache[url];

        var detected = 'unknown';
        try {
            if (url.indexOf('local://') === 0 && typeof window.soloGetLocalAssetArrayBuffer === 'function') {
                var localBuf = await window.soloGetLocalAssetArrayBuffer(url);
                detected = utils.detectAttachmentKindFromBytes(new Uint8Array(localBuf, 0, Math.min(64, localBuf.byteLength)));
            } else if (typeof fetch === 'function') {
                try {
                    var headRes = await fetch(url, { method: 'HEAD' });
                    if (headRes && headRes.ok && headRes.headers) {
                        detected = _kindFromContentType(headRes.headers.get('content-type'));
                    }
                } catch (_) {}

                if (detected === 'unknown') {
                    var res = await fetch(url, { headers: { Range: 'bytes=0-63' } });
                    if (res && res.ok) {
                        var ct = res.headers ? _kindFromContentType(res.headers.get('content-type')) : 'unknown';
                        if (ct !== 'unknown') {
                            detected = ct;
                        } else if (typeof res.arrayBuffer === 'function') {
                            var buf = await res.arrayBuffer();
                            detected = utils.detectAttachmentKindFromBytes(new Uint8Array(buf, 0, Math.min(64, buf.byteLength)));
                        }
                    }
                }
            }
        } catch (_) {
            detected = 'unknown';
        }

        if (detected !== 'unknown') {
            _detectedKindCache[url] = detected;
        }
        return detected;
    };

    utils.escapeHtml = function(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    };

    /** Κανονικοποίηση ετικέτας Intro/Inter (trim, έως 16 χαρακτήρες, κενό -> προεπιλογή). */
    utils.normalizeSectionLabel = function(raw, defaultLabel) {
        var fallback = (typeof defaultLabel === 'string' && defaultLabel) ? defaultLabel : 'Intro';
        var cleaned = String(raw == null ? '' : raw).trim().slice(0, 16).trim();
        return cleaned || fallback;
    };

    /** Επιστρέφει τις τρέχουσες ετικέτες Intro/Inter (κανονικοποιημένες και HTML-escaped). */
    utils.getStageSectionLabels = function() {
        var us = (typeof userSettings !== 'undefined' && userSettings) ? userSettings : null;
        var intro = utils.normalizeSectionLabel(us && us.introLabel, 'Intro');
        var inter = utils.normalizeSectionLabel(us && us.interLabel, 'Inter');
        return {
            intro: intro,
            inter: inter,
            introEscaped: utils.escapeHtml(intro),
            interEscaped: utils.escapeHtml(inter)
        };
    };

    // --- Create Global Aliases for backward compatibility ---
    window.escapeHtml = utils.escapeHtml;
    window.normalizeSectionLabel = utils.normalizeSectionLabel;
    window.getStageSectionLabels = utils.getStageSectionLabels;
    window.isAbcAttachment = utils.isAbcAttachment;
    window.getAttachmentKind = utils.getAttachmentKind;
    window.detectAttachmentKind = utils.detectAttachmentKind;
    window.detectAttachmentKindFromBytes = utils.detectAttachmentKindFromBytes;
    window.getEffectiveKey = utils.getEffectiveKey;
    window.showToast = utils.showToast;
    window.mConfirm = utils.mConfirm;
    window.mPrompt = utils.mPrompt;
    window.getYoutubeId = utils.getYoutubeId;
    window.getYoutubeStart = utils.getYoutubeStart;
    window.getNote = utils.getNote;
    window.parseMetaLine = utils.parseMetaLine;

})(window.mNotes.core.utils);

if (typeof module !== 'undefined' && module.exports) {
    module.exports = window.mNotes.core.utils;
}
