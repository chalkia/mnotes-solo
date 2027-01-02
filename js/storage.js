/* =========================================
   STORAGE & DATA MANAGEMENT (WYSIWYG EXPORT & SAFE IMPORT)
   ========================================= */

function saveToLocal() {
    const storageKey = (typeof currentGroupId !== 'undefined' && currentGroupId !== 'personal') 
        ? 'mnotes_band_' + currentGroupId 
        : 'mnotes_data';
    
    // 🛡️ Ποτέ μην αποθηκεύουμε διαγραμμένα τραγούδια τοπικά!
    const toSave = library.filter(s => {
        if (s.is_deleted) return false;
        if (typeof currentGroupId !== 'undefined' && currentGroupId !== 'personal') {
            if (s.group_id !== currentGroupId) return false; // Μην αποθηκεύεις Hybrid clones στο cache της μπάντας
        }
        return true;
    });
    safeSetLocal(storageKey, JSON.stringify(toSave));
    console.log(`💾 [STORAGE] Τοπική αποθήκευση στο κλειδί: ${storageKey} (${toSave.length} τραγούδια)`);
}

// ✅ Μετατρέπει [Am] → !Am! για συμβατότητα με το standard ! format (§Σ3.1, §Σ7.4)
function convertBracketsToBang(text) {
    if (!text) return text;
    return text.replace(/\[([^\]]+)\]/g, (match, inner) => {
        const trimmed = inner.trim();
        const lower = trimmed.toLowerCase();

        // 1. Σημειογραφία (rep / bar notation): [:], [,], [|], [||], [:|], [|:]
        if (/^[:|,.\/%x\s]+$/i.test(trimmed) || trimmed === ':|' || trimmed === '|:') {
            return trimmed;
        }

        // 2. Ετικέτες ενοτήτων ChordPro σε αγκύλες
        if (lower === 'chorus') return '!cho';
        if (lower === 'verse') return '!ver';
        if (lower === 'bridge') return '!bri';
        if (lower === 'tab') return '!tab';
        if (['intro', 'outro', 'solo', 'break', 'coda', 'interlude'].includes(lower)) {
            return trimmed;
        }

        // 3. Συγχορδίες: [Am] -> !Am!, [C/E] -> !C/E!, [D6/9] -> !D6/9!
        const isChordPattern = /^[A-Ga-g][b#]?(?:m|min|maj|dim|aug|sus|add|[0-9#\/+\-])*$/i.test(trimmed);
        if (isChordPattern) {
            const nonChordWords = ['and', 'all', 'are', 'but', 'by', 'can', 'end', 'for'];
            if (nonChordWords.includes(lower)) {
                return trimmed;
            }
            return '!' + trimmed + '!';
        }

        return trimmed;
    });
}

// 🎼 Μετατροπή ChordPro (.pro, .cho, .chopro, .crd, .txt) σε δομή τραγουδιού mNotes (§Σ1-§Σ3, §Σ7)
function parseChordPro(rawText, fileName) {
    if (!rawText) return null;

    let title = "";
    let artist = "";
    let key = "";
    let capo = null;
    let rhythm = null;
    let video = "";
    let intro = "";
    const customChords = {};
    const defineLines = [];

    if (fileName) {
        title = fileName.replace(/\.[^/.]+$/, "").trim();
    }

    const lines = rawText.split(/\r?\n/);
    const bodyLines = [];

    for (let line of lines) {
        const trimmed = line.trim();
        if (!trimmed) {
            bodyLines.push("");
            continue;
        }

        // 1. Μεταδεδομένα σε directives {...}
        const mTitle = trimmed.match(/^\{(?:title|t)\s*:\s*(.*?)\}$/i);
        if (mTitle) {
            if (mTitle[1].trim()) title = mTitle[1].trim();
            continue;
        }

        const mArtist = trimmed.match(/^\{(?:subtitle|st|artist)\s*:\s*(.*?)\}$/i);
        if (mArtist) {
            if (mArtist[1].trim()) artist = mArtist[1].trim();
            continue;
        }

        const mKey = trimmed.match(/^\{key\s*:\s*(.*?)\}$/i);
        if (mKey) {
            if (mKey[1].trim()) key = mKey[1].trim();
            continue;
        }

        // §Σ3.2: ΟΧΙ σε song.tempo (δεν υπάρχει στήλη tempo στο PostgREST)
        const mTempo = trimmed.match(/^\{tempo\s*:\s*(.*?)\}$/i);
        if (mTempo) {
            const bpm = parseInt(mTempo[1].trim(), 10);
            if (!isNaN(bpm)) {
                rhythm = { bpm: bpm };
            }
            continue;
        }

        // §Σ3.3: υποχρεωτικό parseInt για αποφυγή PostgREST 22P02 integer error (περιλαμβάνει και το 0)
        const mCapo = trimmed.match(/^\{capo\s*:\s*(.*?)\}$/i);
        if (mCapo) {
            const cVal = mCapo[1].trim();
            capo = (cVal !== "" && !isNaN(cVal)) ? parseInt(cVal, 10) : null;
            continue;
        }

        // Custom Chords: {define: chord_name base-fret N frets f1 f2 f3 f4 f5 f6} (§Σ7.2, §Σ10, §Σ11)
        const mDefine = trimmed.match(/^\{define\s*:\s*([^\s}]+)(.*?)\}$/i);
        if (mDefine) {
            const chordName = mDefine[1].trim();
            const rest = mDefine[2];
            const mBase = rest.match(/base-fret\s+(\d+)/i);
            const mFrets = rest.match(/frets\s+([0-9xX\s]+)/i);
            if (mFrets) {
                const baseFret = mBase ? parseInt(mBase[1], 10) : 1;
                let fretsArr = mFrets[1].trim().split(/\s+/).map(f => {
                    if (f.toLowerCase() === 'x') return -1;
                    const n = parseInt(f, 10);
                    return isNaN(n) ? -1 : n;
                });
                if (fretsArr.length === 6) {
                    // §Σ10.6α: Μετατροπή σχετικών τιμών σε απόλυτες όταν baseFret > 1
                    if (baseFret > 1) {
                        const hasRelative = fretsArr.some(f => f > 0 && f < baseFret);
                        if (hasRelative) {
                            fretsArr = fretsArr.map(f => (f > 0 ? (baseFret + f - 1) : f));
                        }
                    }
                    customChords[chordName] = [{ frets: fretsArr, base: baseFret }];
                } else {
                    console.warn(`[ChordPro Import] Μη έγκυρος ορισμός για τη συγχορδία '${chordName}':`, fretsArr);
                }
            } else {
                console.warn(`[ChordPro Import] Μη έγκυρος ορισμός για τη συγχορδία '${chordName}': λείπουν frets`);
            }
            // §Σ11.3: Συλλογή όλων των {define: ...} για τοποθέτηση στην κορυφή του body
            defineLines.push(trimmed);
            continue;
        }

        // Directives intro: {intro: ...}
        const mIntroDir = trimmed.match(/^\{intro\s*:\s*(.*?)\}$/i);
        if (mIntroDir) {
            let introContent = convertBracketsToBang(mIntroDir[1].trim());
            intro = intro ? (intro + ' ' + introContent) : introContent;
            continue;
        }

        // Αγνόηση λοιπών μεταδεδομένων
        if (/^\{(?:album|year|composer|lyricist|copyright)\s*:/i.test(trimmed)) {
            continue;
        }

        // 2. Εξαγωγή YouTube URL & Capo από γραμμές (§Σ7.4)
        const mYt = line.match(/(https?:\/\/(?:www\.)?(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)[\w\-]+[^\s]*)/i);
        if (mYt) {
            if (!video) {
                video = mYt[1].trim();
            }
            const mCapoInYt = line.match(/\(?\bcapo\s*[:=]?\s*(\d+)\)?/i);
            if (mCapoInYt && capo === null) {
                capo = parseInt(mCapoInYt[1], 10);
            }
            continue; // Η γραμμή με το YouTube URL φεύγει από το σώμα
        }

        // Αυτόνομη γραμμή Capo: π.χ. (Capo 0) ή Capo 2 (§Σ7.4)
        const mCapoAlone = trimmed.match(/^\(?\bcapo\s*[:=]?\s*(\d+)\)?$/i);
        if (mCapoAlone) {
            if (capo === null) {
                capo = parseInt(mCapoAlone[1], 10);
            }
            continue;
        }

        // 3. Εξαγωγή Intro: [INTRO][:] [Em] ... ή INTRO: ... (§Σ7.4)
        const mIntroLine = trimmed.match(/^(?:\[intro\]|intro\s*:)\s*(.*)$/i);
        if (mIntroLine) {
            let introContent = convertBracketsToBang(mIntroLine[1].trim());
            introContent = introContent.replace(/^[:\-\s]+/, '').trim();
            if (introContent) {
                intro = intro ? (intro + ' ' + introContent) : introContent;
            }
            continue; // Το intro αποθηκεύεται στο song.intro και φεύγει από το σώμα
        }

        // 4. Γραμμές TIP: / NOTE: / Note: -> !com ... !/ (§Σ7.4)
        let processedLine = line;
        if (/^(?:TIP|NOTE|Note)\s*:/i.test(trimmed)) {
            processedLine = `!com ${trimmed} !/`;
            processedLine = convertBracketsToBang(processedLine);
            bodyLines.push(processedLine);
            continue;
        }

        // 5. Μετατροπή οδηγιών και τμημάτων ChordPro -> mNotes markup
        // Τμήματα έναρξης
        processedLine = processedLine.replace(/\{(?:soc|start_of_chorus)\}/gi, '!cho');
        processedLine = processedLine.replace(/\{(?:sov|start_of_verse)\}/gi, '!ver');
        processedLine = processedLine.replace(/\{(?:sob|start_of_bridge)\}/gi, '!bri');
        processedLine = processedLine.replace(/\{(?:sot|start_of_tab)\}/gi, '!tab');

        // Τερματιστής: {eoc}, {eov}, {eob}, {eot}, {end_of_...} -> !/
        processedLine = processedLine.replace(/\{(?:eoc|end_of_chorus|eov|end_of_verse|eob|end_of_bridge|eot|end_of_tab|end_of_[a-z0-9_]+)\}/gi, '!/');

        // Σχόλια: {c: ...} ή {comment: ...} -> !com ... !/
        processedLine = processedLine.replace(/\{(?:comment|c)\s*:\s*(.*?)\}/gi, '!com $1 !/');

        // 6. Συγχορδίες: [Am] -> !Am!, [C/E] -> !C/E! χωρίς καμία προσθήκη κενών (§Σ3.1)
        processedLine = convertBracketsToBang(processedLine);

        bodyLines.push(processedLine);
    }

    // §Σ11.3: Όλα τα {define: ...} μαζεύονται στην αρχή του body
    const finalBodyLines = [];
    if (defineLines.length > 0) {
        finalBodyLines.push(...defineLines);
        finalBodyLines.push(""); // Διαχωριστική κενή γραμμή
    }
    finalBodyLines.push(...bodyLines);

    let body = finalBodyLines.join('\n').trim();

    // §Σ2.2: Έλεγχος ισοσκελισμού markup
    if (typeof window.validateMarkupBalance === 'function') {
        const balance = window.validateMarkupBalance(body);
        if (!balance.ok) {
            console.warn(`[ChordPro Import] Προειδοποίηση markup στο "${title}":`, balance);
            if (typeof showToast === 'function') {
                const warnMsg = (typeof t === 'function' ? t('msg_markup_unbalanced_warn', 'Προειδοποίηση markup στο "{title}": μη ισοσκελισμένα tags.') : 'Προειδοποίηση markup στο "{title}": μη ισοσκελισμένα tags.')
                    .replace('{title}', title);
                showToast(warnMsg, 'warning');
            }
        }
    }

    // §Σ3.4: Πάντα στην Προσωπική Βιβλιοθήκη (group_id = null)
    // 437: το capo του αρχείου ChordPro γίνεται προσωπικό capo (personal_capo), ποτέ songs.capo
    const parsedCapoVal = (capo !== null && !isNaN(capo) && capo > 0) ? parseInt(capo, 10) : 0;
    const songData = {
        title: title || "Untitled",
        artist: artist || "",
        key: key || "",
        personal_capo: parsedCapoVal,
        video: video || "",
        intro: intro || "",
        rhythm: rhythm,
        body: body,
        custom_chords: Object.keys(customChords).length > 0 ? customChords : undefined,
        group_id: null
    };

    return typeof ensureSongStructure === 'function' ? ensureSongStructure(songData) : songData;
}

// Global έκθεση για χρήση από εξωτερικά scripts και τεστ
window.parseChordPro = parseChordPro;

// ── Κοινός Πυρήνας Εισαγωγής (.mnote / URL) ───────────────────────────────
window.isPersonalOwnedSong = function (song, userId) {
    if (!song || typeof song !== 'object') return false;
    if (song.group_id) return false;
    if (userId && song.user_id && song.user_id !== userId) return false;
    return true;
};

/**
 * Καθαρή επίλυση κωδικών (id, parent_id, is_clone) για εισαγόμενα τραγούδια.
 * Κρατάει το id ΜΟΝΟ αν υπάρχει ήδη στα προσωπικά του χρήστη (user_id = εγώ, group_id = null),
 * συμπεριλαμβανομένου του Κάδου. Αλλιώς παράγει νέο id.
 */
window.resolveImportedSongIdentities = function (songs, ctx) {
    const ownedPersonalIds = ctx && ctx.ownedPersonalIds instanceof Set ? ctx.ownedPersonalIds : new Set();
    const validParentIds = ctx && ctx.validParentIds instanceof Set ? ctx.validParentIds : ownedPersonalIds;
    const idGenerator = (ctx && typeof ctx.generateId === 'function')
        ? ctx.generateId
        : () => "s_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7);

    const idMap = new Map();
    const resolved = (Array.isArray(songs) ? songs : []).map(song => {
        const copy = { ...song };
        const rawId = copy.id ? String(copy.id) : '';
        if (rawId && !rawId.startsWith('demo') && ownedPersonalIds.has(rawId)) {
            idMap.set(rawId, rawId);
        } else {
            const newId = idGenerator();
            if (rawId) idMap.set(rawId, newId);
            copy.id = newId;
        }
        return copy;
    });

    resolved.forEach(copy => {
        if (copy.parent_id) {
            const rawParent = String(copy.parent_id);
            const mappedParent = idMap.get(rawParent);
            if (validParentIds.has(rawParent)) {
                copy.parent_id = rawParent;
            } else if (mappedParent && validParentIds.has(mappedParent)) {
                copy.parent_id = mappedParent;
            } else {
                copy.parent_id = null;
                copy.is_clone = false;
            }
        } else {
            copy.parent_id = null;
            copy.is_clone = false;
        }
    });

    return resolved;
};

window.findImportTargetIndex = function (songsList, candidateSong, opts) {
    const list = Array.isArray(songsList) ? songsList : [];
    const o = opts || {};
    const target = candidateSong || {};
    const isBand = !!o.isBandContext && !!o.groupId && o.groupId !== 'personal';
    const userId = o.userId || null;

    const inScope = (x) => {
        if (!x || typeof x !== 'object' || x.is_deleted) return false;
        if (isBand) return x.group_id === o.groupId;
        return window.isPersonalOwnedSong(x, userId);
    };

    if (target.id) {
        const idxById = list.findIndex(x => inScope(x) && x.id === target.id);
        if (idxById !== -1) return { idx: idxById, matchType: 'id' };
    }

    const safeTitle = (target.title || "").toLowerCase().trim();
    const safeArtist = (target.artist || "").toLowerCase().trim();
    const idxByContent = list.findIndex(x =>
        inScope(x) &&
        (x.title || "").toLowerCase().trim() === safeTitle &&
        (x.artist || "").toLowerCase().trim() === safeArtist
    );
    if (idxByContent !== -1) return { idx: idxByContent, matchType: 'content' };

    return { idx: -1, matchType: null };
};

window.fetchPersonalOwnedIdsForImport = async function (candidateIds) {
    const ids = Array.from(new Set((candidateIds || []).map(id => id ? String(id) : '').filter(id => id && !id.startsWith('demo'))));
    const userId = (typeof currentUser !== 'undefined' && currentUser) ? currentUser.id : null;
    const ownedPersonalIds = new Set();
    const validParentIds = new Set();

    // 1. Pro: έλεγχος στη βάση για τα προσωπικά (συμπεριλαμβάνει και Κάδο)
    const isProCloud = (typeof canUserPerform === 'function') && canUserPerform('USE_SUPABASE');
    let dbCheckOk = false;
    if (isProCloud && userId && navigator.onLine && typeof supabaseClient !== 'undefined') {
        if (ids.length === 0) {
            dbCheckOk = true;
        } else {
            try {
                const { data, error } = await supabaseClient
                    .from('songs')
                    .select('id')
                    .eq('user_id', userId)
                    .is('group_id', null)
                    .in('id', ids);
                if (!error && Array.isArray(data)) {
                    dbCheckOk = true;
                    data.forEach(r => {
                        if (r && r.id) {
                            ownedPersonalIds.add(String(r.id));
                            validParentIds.add(String(r.id));
                        }
                    });
                }
            } catch (e) {
                console.warn('[IMPORT] Αποτυχία ελέγχου IDs στη βάση:', e);
            }
        }
    }

    // 2. Τοπικά προσωπικά τραγούδια: γεμίζουν το ownedPersonalIds ΜΟΝΟ σε μη-Pro
    //    ή όταν ο έλεγχος στη βάση απέτυχε/offline. Το validParentIds γεμίζει πάντα.
    const localSources = [];
    if (typeof library !== 'undefined' && Array.isArray(library)) localSources.push(...library);
    try {
        const rawPersonal = localStorage.getItem('mnotes_data');
        if (rawPersonal) {
            const parsed = JSON.parse(rawPersonal);
            if (Array.isArray(parsed)) localSources.push(...parsed);
        }
    } catch (e) {}

    localSources.forEach(s => {
        if (!s || !s.id) return;
        if (window.isPersonalOwnedSong(s, userId)) {
            if (!dbCheckOk) ownedPersonalIds.add(String(s.id));
            validParentIds.add(String(s.id));
        } else if (s.group_id) {
            validParentIds.add(String(s.id));
        }
    });

    // 3. Τραγούδια μπαντών του χρήστη (για έλεγχο parent_id)
    if (typeof myGroups !== 'undefined' && Array.isArray(myGroups)) {
        myGroups.forEach(g => {
            if (!g || !g.group_id) return;
            try {
                const rawBand = localStorage.getItem(`mnotes_band_${g.group_id}`);
                if (rawBand) {
                    const parsed = JSON.parse(rawBand);
                    if (Array.isArray(parsed)) {
                        parsed.forEach(s => { if (s && s.id) validParentIds.add(String(s.id)); });
                    }
                }
            } catch (e) {}
        });
    }

    return { ownedPersonalIds, validParentIds };
};

window.enqueueOrBatchImportedSong = function (safeSong, opts) {
    const o = opts || {};
    if (!o.isProCloud) return; // μη-Pro: καμία εγγραφή/ουρά προς Supabase
    const userIdToUse = o.userId || 'offline';
    const groupIdToUse = (o.groupId !== undefined) ? o.groupId : null;
    const safePayload = (typeof window.sanitizeForDatabase === 'function')
        ? window.sanitizeForDatabase(safeSong, userIdToUse, groupIdToUse)
        : safeSong;
    if (o.isOnline && typeof supabaseClient !== 'undefined' && o.hasUser) {
        o.batchCloudPayloads.push(safePayload);
    } else {
        o.batchOfflineQueue.push(safePayload);
    }
};

window.uploadImportedSongsBatch = async function (batchCloudPayloads, batchOfflineQueue) {
    if (Array.isArray(batchCloudPayloads) && batchCloudPayloads.length > 0 && typeof supabaseClient !== 'undefined') {
        console.log(`☁️ Ομαδικό ανέβασμα ${batchCloudPayloads.length} τραγουδιών...`);
        let cloudErr = null;
        try {
            const { error } = await supabaseClient.from('songs').upsert(batchCloudPayloads);
            if (error) cloudErr = error;
        } catch (e) {
            cloudErr = e;
        }
        if (cloudErr) {
            console.error('❌ [IMPORT] Σφάλμα αποθήκευσης στο Cloud:', cloudErr);
            const kind = (typeof window.classifyCloudError === 'function') ? window.classifyCloudError(cloudErr) : 'retryable';
            if (kind === 'permanent' && typeof window.addToFailedSync === 'function') {
                batchCloudPayloads.forEach(payload => window.addToFailedSync(payload, cloudErr));
                return { ok: false, failedPermanent: true, error: cloudErr };
            }
            if (typeof addToSyncQueue === 'function') {
                batchCloudPayloads.forEach(payload => addToSyncQueue('SAVE_SONG', payload));
            }
            return { ok: false, queued: true, error: cloudErr };
        }
    }
    if (Array.isArray(batchOfflineQueue) && batchOfflineQueue.length > 0) {
        if (typeof addToSyncQueue === 'function') {
            batchOfflineQueue.forEach(payload => addToSyncQueue('SAVE_SONG', payload));
        }
        return { ok: false, queued: true, queuedOffline: true, error: { message: 'Offline sync queue' } };
    }
    return { ok: true };
};

window.loadSampleSongs = async function () {
    let rawSongs = [];
    try {
        const res = await fetch('samples/sample-songs.mnote');
        if (!res || !res.ok) throw new Error(`HTTP ${res ? res.status : 'err'}`);
        const data = await res.json();
        rawSongs = Array.isArray(data) ? data : (data && Array.isArray(data.songs) ? data.songs : []);
        if (!rawSongs.length) throw new Error('Empty sample songs');
    } catch (err) {
        console.warn('[SAMPLES] Αποτυχία φόρτωσης δοκιμαστικών:', err);
        if (typeof showToast === 'function') {
            showToast(typeof t === 'function' ? t('msg_samples_not_found', 'Δεν βρέθηκαν τα δοκιμαστικά τραγούδια') : 'Δεν βρέθηκαν τα δοκιμαστικά τραγούδια', 'error');
        }
        return false;
    }

    if (typeof window.soloImportSongs === 'function') {
        const res = window.soloImportSongs(rawSongs);
        if (!res || !res.ok) return false;
        if (typeof applySortAndRender === 'function') applySortAndRender();
        else if (typeof renderSidebar === 'function') renderSidebar();
        if (typeof document !== 'undefined') {
            const pm = document.getElementById('pricingModal');
            if (pm) pm.style.display = 'none';
            document.querySelectorAll('.empty-library-card').forEach(el => el.remove());
        }
        const soloSongId = (res.addedIds && res.addedIds[0]) || ((window.library || []).find(x => x && !x.is_deleted) || {}).id;
        if (soloSongId && typeof loadSong === 'function') {
            loadSong(soloSongId);
        }
        if (typeof showToast === 'function') {
            const msg = (typeof t === 'function' ? t('msg_samples_loaded', 'Προστέθηκαν {n} δοκιμαστικά τραγούδια') : 'Προστέθηκαν {n} δοκιμαστικά τραγούδια').replace('{n}', String(res.addedCount));
            showToast(msg, 'success');
        }
        return true;
    }

    // Τα δοκιμαστικά τραγούδια είναι τοπικά και επιτρέπονται σε όλους (Guest, Solo Free, Pro)
    // χωρίς έλεγχο tier ή άνοιγμα παραθύρου αναβάθμισης.
    const uid = (typeof currentUser !== 'undefined' && currentUser) ? currentUser.id : null;
    const isProCloud = (typeof canUserPerform === 'function') && canUserPerform('USE_SUPABASE');
    const resolved = window.resolveImportedSongIdentities(rawSongs, {
        ownedPersonalIds: new Set(),
        validParentIds: new Set()
    });

    window.library = Array.isArray(window.library) ? window.library : [];
    const nowIso = new Date().toISOString();
    const batchCloudPayloads = [];
    const batchOfflineQueue = [];
    const addedSongs = [];

    resolved.forEach(s => {
        const prepared = {
            ...s,
            user_id: uid,
            group_id: null,
            parent_id: null,
            is_clone: false,
            updated_at: nowIso
        };
        const safeSong = (typeof window.ensureSongStructure === 'function') ? window.ensureSongStructure(prepared) : prepared;
        window.library.push(safeSong);
        addedSongs.push(safeSong);
        window.enqueueOrBatchImportedSong(safeSong, {
            isProCloud,
            userId: uid,
            groupId: null,
            isOnline: navigator.onLine,
            hasUser: !!uid,
            batchCloudPayloads,
            batchOfflineQueue
        });
    });

    if (typeof library !== 'undefined') library = window.library;
    if (typeof saveData === 'function') saveData();
    else if (typeof safeSetLocal === 'function') safeSetLocal('mnotes_data', JSON.stringify(window.library));

    if (isProCloud) {
        await window.uploadImportedSongsBatch(batchCloudPayloads, batchOfflineQueue);
    }

    if (typeof applySortAndRender === 'function') applySortAndRender();
    else if (typeof renderSidebar === 'function') renderSidebar();

    if (typeof document !== 'undefined') {
        const pm = document.getElementById('pricingModal');
        if (pm) pm.style.display = 'none';
        document.querySelectorAll('.empty-library-card').forEach(el => el.remove());
    }

    const songToOpen = addedSongs[0] || (window.library || []).find(x => x && !x.is_deleted);
    if (songToOpen && typeof loadSong === 'function') {
        loadSong(songToOpen.id);
    }
    if (typeof showToast === 'function') {
        const msg = (typeof t === 'function' ? t('msg_samples_loaded', 'Προστέθηκαν {n} δοκιμαστικά τραγούδια') : 'Προστέθηκαν {n} δοκιμαστικά τραγούδια').replace('{n}', String(addedSongs.length));
        showToast(msg, 'success');
    }
    return true;
};

window.migrateOldDemoSongs = async function (opts) {
    try {
        if (localStorage.getItem('mnotes_demo_migrated')) return { migrated: false };
    } catch (e) {
        return { migrated: false };
    }

    const OLD_DEMOS = [
        {
            title: "Μήλο μου κόκκινο (Demo)",
            body: "!DΜήλο μου κόκκινο, ρ!Gόδο βαμμ!Dένο   ] 2x\n!Dγιατί με μ!Aάρανες, !Dτον πικ!A7ραμ!Dένο   ] 2x\n\nΠηγαίνω κι έρχομαι, μα δε σε βρίσκω   ] 2x\nΒρίσκω την πόρτα σου μανταλωμένη\nτα παραθύρια σου φεγγοβολούνε\n\nΡωτώ την πόρτα σου, πού είν' η κυρά σου   ] 2x\nΚυρά μ' δεν είναι δω, πάησε στη βρύση\nπάησε να πιει νερό και να γιομίσει"
        },
        {
            title: "Stand By Me (Demo)",
            body: "!strum: D D U U D\n\nWhen the !G!night has come\n!Em! And the land is dark\nAnd the !C!moon is the !D!only light we'll !G!see\nNo I !G!won't be afraid, no I !Em!won't be afraid\nJust as !C!long as you !D!stand, stand by !G!me\n\nSo darling, darling, !G!stand by me, oh !Em!stand by me\nOh !C!stand, !D!stand by !G!me, stand by me"
        }
    ];

    const o = opts || {};
    const genId = typeof o.generateId === 'function'
        ? o.generateId
        : () => "s_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7);

    let songs = [];
    try {
        const raw = localStorage.getItem('mnotes_data');
        if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) songs = parsed;
        }
    } catch (e) {}
    if (songs.length === 0 && typeof window.library !== 'undefined' && Array.isArray(window.library)) {
        songs = [...window.library];
    }

    const uid = (typeof currentUser !== 'undefined' && currentUser) ? currentUser.id : null;
    const isProCloud = (typeof canUserPerform === 'function') && canUserPerform('USE_SUPABASE');
    const nowIso = new Date().toISOString();
    const batchCloudPayloads = [];
    const batchOfflineQueue = [];
    let deletedCount = 0;
    let convertedCount = 0;
    const nextSongs = [];

    for (const s of songs) {
        if (!s || !s.id || s.group_id || !String(s.id).startsWith('demo')) {
            if (s) nextSongs.push(s);
            continue;
        }
        const isUntouched = OLD_DEMOS.some(d => d.title === s.title && d.body === s.body);
        if (isUntouched) {
            deletedCount++;
            continue;
        }
        const converted = {
            ...s,
            id: genId(),
            group_id: null,
            parent_id: null,
            is_clone: false,
            user_id: uid || s.user_id || null,
            updated_at: nowIso
        };
        nextSongs.push(converted);
        convertedCount++;
        window.enqueueOrBatchImportedSong(converted, {
            isProCloud,
            userId: uid,
            groupId: null,
            isOnline: typeof navigator !== 'undefined' ? navigator.onLine : false,
            hasUser: !!uid,
            batchCloudPayloads,
            batchOfflineQueue
        });
    }

    if (deletedCount > 0 || convertedCount > 0) {
        if (typeof window.library !== 'undefined') window.library = nextSongs;
        if (typeof library !== 'undefined') library = nextSongs;
        try {
            if (typeof safeSetLocal === 'function') safeSetLocal('mnotes_data', JSON.stringify(nextSongs));
            else localStorage.setItem('mnotes_data', JSON.stringify(nextSongs));
        } catch (e) {}
    }

    try {
        if (typeof safeSetLocal === 'function') safeSetLocal('mnotes_demo_migrated', '1');
        else localStorage.setItem('mnotes_demo_migrated', '1');
    } catch (e) {}

    if (isProCloud && (batchCloudPayloads.length > 0 || batchOfflineQueue.length > 0)) {
        await window.uploadImportedSongsBatch(batchCloudPayloads, batchOfflineQueue);
    }

    return { migrated: true, deletedCount, convertedCount };
};

async function importJSON(input) {
    const file = input.files[0];
    if(!file) return;

    if (typeof window.beforeImportFile === 'function') {
        try {
            const handled = await window.beforeImportFile(file, input);
            if (handled) {
                input.value = '';
                return;
            }
        } catch (err) {
            console.error('❌ [IMPORT HOOK ERROR]', err);
            input.value = '';
            return;
        }
    }

    // ✨ 1. ΕΛΕΓΧΟΣ ΚΑΤΑΛΗΞΗΣ (Απορρίπτει λάθος αρχεία)
    const validExtensions = ['.mnote', '.mnotes', '.json', '.pro', '.cho', '.chopro', '.crd', '.txt'];
    const fileName = file.name.toLowerCase();
    const isValid = validExtensions.some(ext => fileName.endsWith(ext));

    if (!isValid) {
        alert(t('msg_wrong_file_type_mnote', "Λάθος τύπος αρχείου! Παρακαλώ επιλέξτε ένα αρχείο .mnote, .json ή ChordPro (.pro, .cho, .chopro, .crd, .txt)"));
        input.value = ''; 
        return;
    }

    const isChordProExt = ['.pro', '.cho', '.chopro', '.crd'].some(ext => fileName.endsWith(ext));
    const isBandContext = (typeof currentGroupId !== 'undefined' && currentGroupId !== 'personal');

    if (!isChordProExt && isBandContext) {
        const isGod = roleCan('IMPORT_BAND_FILES');
        if (!isGod) {
            alert(t('msg_admins_only_bulk_import', "Μόνο οι διαχειριστές της μπάντας μπορούν να κάνουν μαζική εισαγωγή αρχείων."));
            input.value = '';
            return;
        }
    }

    const reader = new FileReader();
    reader.onload = async function(e) {
        try {
            const rawContent = e.target.result;
            let imported = null;
            let importedSongs = [];
            let isChordPro = false;

            try {
                imported = JSON.parse(rawContent);
                if (imported && typeof imported === 'object' && (Array.isArray(imported.songs) || Array.isArray(imported) || imported.app_version || imported.title || imported.body)) {
                    if (Array.isArray(imported.songs)) {
                        importedSongs = imported.songs;
                    } else if (Array.isArray(imported)) {
                        importedSongs = imported;
                    } else if (imported.title || imported.body) {
                        importedSongs = [imported];
                    } else {
                        importedSongs = [];
                    }
                } else {
                    isChordPro = true;
                }
            } catch (err) {
                isChordPro = true;
            }

            if (isChordPro) {
                const song = parseChordPro(rawContent, file.name);
                if (!song) {
                    alert(t('msg_failed_chordpro_parse', "Δεν ήταν δυνατή η ανάγνωση του αρχείου ChordPro."));
                    input.value = '';
                    return;
                }
                importedSongs = [song];
            }

            let confirmMsg;
            if (isChordPro) {
                confirmMsg = t('msg_confirm_import_single_personal', 'Θέλετε να εισάγετε το τραγούδι "{title}" στην Προσωπική σας Βιβλιοθήκη;')
                    .replace('{title}', importedSongs[0].title);
            } else {
                confirmMsg = isBandContext
                    ? t('msg_confirm_import_band_multi', '⚠️ ΠΡΟΣΟΧΗ! ⚠️\n\nΠάτε να εισάγετε {n} τραγούδια στην ΚΟΙΝΗ βιβλιοθήκη της Μπάντας!\nΑυτό θα επηρεάσει όλα τα μέλη.\n\nΘέλετε σίγουρα να συνεχίσετε;')
                        .replace('{n}', String(importedSongs.length))
                    : t('msg_confirm_import_personal_multi', 'Βρέθηκαν {n} τραγούδια.\nΘέλετε να τα εισάγετε στην Προσωπική σας Βιβλιοθήκη;')
                        .replace('{n}', String(importedSongs.length));
            }

            if (!confirm(confirmMsg)) {
                input.value = ''; return;
            }

            if (typeof window.soloImportSongs === 'function') {
                const res = window.soloImportSongs(importedSongs, { tombstones: imported && imported.tombstones });
                if (res && res.ok) {
                    if (typeof updateSetlistDropdown === 'function') updateSetlistDropdown();
                    if (typeof applyFilters === 'function') applyFilters();
                    else if (typeof renderSidebar === 'function') renderSidebar();
                    const resultMsg = `Η Εισαγωγή Ολοκληρώθηκε!\n\nΝέα: ${res.addedCount}\nΕνημερώθηκαν: ${res.updatedCount}\nΠαραλείφθηκαν (Διπλά): ${res.skippedCount}`;
                    alert(resultMsg);
                }
                input.value = '';
                return;
            }

            // §Σ3.4: Αν ο χρήστης βρίσκεται σε context μπάντας, προβολή toast
            if (isChordPro && isBandContext) {
                if (typeof showToast === 'function') {
                    showToast(t('msg_imported_to_personal', "Το τραγούδι εισήχθη στην Προσωπική σας Βιβλιοθήκη."), 'info');
                }
            }

            console.log("📥 [IMPORT] Ξεκινάει ο έξυπνος έλεγχος διπλοεγγραφών...");

            let addedCount = 0;
            let updatedCount = 0;
            let skippedCount = 0;
            let firstImportedSongId = null;
            
            // ✨ 2. ΚΑΛΑΘΙΑ ΟΜΑΔΙΚΟΥ UPLOAD (Batching)
            let batchCloudPayloads = []; 
            let batchOfflineQueue = [];
            let importedOverrides = [];
            const isProCloud = (typeof canUserPerform === 'function') && canUserPerform('USE_SUPABASE');

            // Επίλυση κωδικών (id, parent_id, is_clone) βάσει προσωπικών του χρήστη
            const activeImports = importedSongs.filter(s => s && !s.is_deleted);
            skippedCount += importedSongs.length - activeImports.length;
            const idCtx = await window.fetchPersonalOwnedIdsForImport(activeImports.map(s => s.id));
            const resolvedImports = window.resolveImportedSongIdentities(activeImports, idCtx);

            for (let song of resolvedImports) {

                if (typeof convertBracketsToBang === 'function' && song.body) {
                    song.body = convertBracketsToBang(song.body);
                }

                const rawImpCapo = (song && song.personal_capo !== undefined && song.personal_capo !== null && song.personal_capo !== '')
                    ? (parseInt(song.personal_capo, 10) || 0)
                    : ((song && song.capo !== undefined && song.capo !== null && song.capo !== '') ? (parseInt(song.capo, 10) || 0) : 0);

                let safeSong = typeof ensureSongStructure === 'function' ? ensureSongStructure(song) : song;
                if (rawImpCapo > 0) {
                    safeSong.personal_capo = rawImpCapo;
                    safeSong.has_override = true;
                }
                // Διασφαλίζουμε ότι τα imported τραγούδια δεν φέρουν ποτέ is_deleted=true
                safeSong.is_deleted = false;
                
                // §Σ3.4: ChordPro πάει ΠΑΝΤΑ στα προσωπικά
                safeSong.group_id = isChordPro ? null : (isBandContext ? currentGroupId : null);
                safeSong.user_id = (typeof currentUser !== 'undefined' && currentUser) ? currentUser.id : safeSong.user_id;
                safeSong.attachments = [];
                safeSong.recordings = [];

                const currentUid = (typeof currentUser !== 'undefined' && currentUser) ? currentUser.id : null;
                const targetBandContext = isBandContext && !!safeSong.group_id;
                const match = window.findImportTargetIndex(library, safeSong, {
                    isBandContext: targetBandContext,
                    groupId: targetBandContext ? currentGroupId : null,
                    userId: currentUid
                });
                const idxById = match.matchType === 'id' ? match.idx : -1;
                const idxByContent = match.matchType === 'content' ? match.idx : -1;

                let needsCloudSync = false;

                if (idxById !== -1) {
                    const existingSong = library[idxById];
                    const isOldBackup = !song.updated_at && !song.updatedAt;
                    let importedTime = new Date(safeSong.updated_at || 0).getTime();
                    const existingTime = new Date(existingSong.updated_at || 0).getTime();

                    // ✨ Συμβατότητα με παλιά export που δεν είχαν rhythms / updated_at
                    if (isOldBackup) {
                        if (existingSong.rhythms && existingSong.rhythms.length > 0 && (!song.rhythms || song.rhythms.length === 0)) {
                            safeSong.rhythms = [...existingSong.rhythms];
                        }
                        if (existingSong.tempo && !song.tempo) safeSong.tempo = existingSong.tempo;
                        if (existingSong.time_signature && !song.time_signature) safeSong.time_signature = existingSong.time_signature;
                        
                        // Force update since the user explicitly requested to import this backup
                        importedTime = existingTime + 1000;
                    }

                    if (importedTime > existingTime) {
                        library[idxById] = safeSong;
                        updatedCount++;
                        needsCloudSync = true;
                    } else {
                        skippedCount++;
                    }
                } 
                else if (idxByContent !== -1) {
                    const existingSong = library[idxByContent];
                    const isOldBackup = !song.updated_at && !song.updatedAt;
                    let importedTime = new Date(safeSong.updated_at || 0).getTime();
                    const existingTime = new Date(existingSong.updated_at || 0).getTime();

                    if (isOldBackup) {
                        if (existingSong.rhythms && existingSong.rhythms.length > 0 && (!song.rhythms || song.rhythms.length === 0)) {
                            safeSong.rhythms = [...existingSong.rhythms];
                        }
                        importedTime = existingTime + 1000;
                    }

                    if (importedTime > existingTime) {
                        safeSong.id = existingSong.id; // Keep the existing ID
                        library[idxByContent] = safeSong;
                        updatedCount++;
                        needsCloudSync = true;
                    } else {
                        skippedCount++;
                    }
                } 
                else {
                    library.push(safeSong);
                    addedCount++;
                    needsCloudSync = true;
                }

                // Προσθήκη στο καλάθι (Αντί για 1-1 upload) — μόνο για Pro
                if (needsCloudSync) {
                    if (!firstImportedSongId && safeSong && safeSong.id && !safeSong.is_deleted) {
                        firstImportedSongId = safeSong.id;
                    }
                    const hasUser = (typeof currentUser !== 'undefined' && !!currentUser);
                    window.enqueueOrBatchImportedSong(safeSong, {
                        userId: hasUser ? currentUser.id : 'offline',
                        groupId: safeSong.group_id,
                        hasUser: hasUser,
                        isProCloud: isProCloud,
                        isOnline: navigator.onLine,
                        batchCloudPayloads: batchCloudPayloads,
                        batchOfflineQueue: batchOfflineQueue
                    });
                    if (rawImpCapo > 0) {
                        importedOverrides.push({
                            songId: safeSong.id,
                            groupId: safeSong.group_id || null,
                            local_capo: rawImpCapo
                        });
                    }
                }
            }

            // Αποθήκευση στη συσκευή ΠΡΙΝ από loadContextData (κρίσιμο για μη-Pro)
            if (typeof saveData === 'function') saveData();
            else if (typeof saveToLocal === 'function') saveToLocal();

            // ✨ 3. ΟΜΑΔΙΚΟ UPLOAD ΣΤΗ SUPABASE
            const uploadRes = await window.uploadImportedSongsBatch(batchCloudPayloads, batchOfflineQueue);

            // 437: Αποθήκευση τυχόν capo από το εισαγόμενο αρχείο στο προσωπικό στρώμα του χρήστη (μετά το songs insert για FK)
            if (importedOverrides.length > 0 && typeof window.upsertTuningOverride === 'function') {
                for (const ov of importedOverrides) {
                    await window.upsertTuningOverride(ov.songId, ov.groupId, {
                        local_capo: ov.local_capo
                    });
                }
            }

            if (typeof loadContextData === 'function') {
                await loadContextData(); 
            } else {
                if(typeof updateSetlistDropdown === 'function') updateSetlistDropdown();
                if(typeof applyFilters === 'function') applyFilters();
            }
            
            if (uploadRes && !uploadRes.ok) {
                const errText = (uploadRes.error && uploadRes.error.message) ? uploadRes.error.message : 'Cloud error';
                alert(t('msg_import_cloud_failed', `Τα τραγούδια αποθηκεύτηκαν στη συσκευή, αλλά απέτυχε ο συγχρονισμός στο Cloud (${errText}).`));
            } else {
                const resultMsg = t('msg_import_summary', 'Η Εισαγωγή Ολοκληρώθηκε!\n\nΝέα: {added}\nΕνημερώθηκαν: {updated}\nΠαραλείφθηκαν (Διπλά): {skipped}')
                    .replace('{added}', String(addedCount))
                    .replace('{updated}', String(updatedCount))
                    .replace('{skipped}', String(skippedCount));
                alert(resultMsg);
            }

            if (firstImportedSongId && typeof loadSong === 'function') {
                loadSong(firstImportedSongId);
            }
            
        } catch(err) {
            console.error("❌ [IMPORT ERROR]", err);
            alert(t('msg_err_reading_file', "Σφάλμα στην ανάγνωση του αρχείου ❌"));
        }
    };
    reader.readAsText(file);
    input.value = ''; 
}

function exportJSON() {
   // ✨ ΝΕΟ: ΕΛΕΓΧΟΣ EXPORT ΓΙΑ ΕΠΙΣΚΕΠΤΕΣ (GUEST Auth-Wall)
    if (typeof currentUser === 'undefined' || !currentUser) {
        if (typeof canUserPerform === 'function' && !canUserPerform('GUEST_EXPORT')) {
            if (typeof showToast === 'function') showToast(t('msg_export_needs_signup', "Η Εξαγωγή απαιτεί εγγραφή."), "warning");
            if (typeof openAuthModal === 'function') {
                openAuthModal('sync');
            } else {
                const authModal = document.getElementById('authModal');
                if (authModal) authModal.style.display = 'flex';
            }
            return; // ⛔ Σταματάει η εξαγωγή αμέσως!
        }
    }
    const isPersonal = (typeof currentGroupId === 'undefined' || currentGroupId === 'personal');
    
    // ✨ ΜΑΓΕΙΑ W.Y.S.I.W.Y.G: Παίρνουμε Ο,ΤΙ ΒΛΕΠΕΙ Ο ΧΡΗΣΤΗΣ στη Sidebar!
    let songsToExport = (typeof visiblePlaylist !== 'undefined' && visiblePlaylist.length > 0) 
                        ? visiblePlaylist 
                        : (typeof library !== 'undefined' ? library : []);
                        
    if (songsToExport.length === 0) {
        alert(t('msg_no_songs_to_export', "Δεν υπάρχουν τραγούδια για εξαγωγή στην τρέχουσα προβολή!"));
        return;
    }

    let isSetlistMode = (typeof viewMode !== 'undefined' && viewMode === 'setlist');
    let modeLabel = isSetlistMode ? 'Setlist' : 'Library';

    // 🔖 Σε setlist: εξάγε την ενεργή έκδοση κάθε τραγουδιού (αυτή που ο χρήστης επέλεξε)
    // Σε βιβλιοθήκη: εξάγε ΟΛΕΣ τις εκδόσεις (WYSIWYG)
    if (isSetlistMode) {
        const activeVersions = JSON.parse(localStorage.getItem('mnotes_active_version') || '{}');
        songsToExport = songsToExport.map(s => {
            if (typeof window.getVersionGroup === 'function') {
                const group = window.getVersionGroup(s.id);
                if (group.length > 1) {
                    const masterId = group[0].id;
                    const rememberedId = activeVersions[masterId];
                    const activeSong = rememberedId ? library.find(x => x.id === rememberedId) : null;
                    if (activeSong) return activeSong;
                }
            }
            return s;
        });
    }

    console.log(`📦 [EXPORT] Εξαγωγή ${songsToExport.length} τραγουδιών. Προβολή: ${modeLabel}`);

    const cleanSongs = songsToExport.map(s => {
        let clean = { ...s };
        // Διαγράφουμε πεδία που δεν πρέπει να εξάγονται (για εξοικονόμηση χώρου/privacy & 437 χωρίς capo)
        delete clean.attachments;
        delete clean.recordings;
        delete clean.group_id;
        delete clean.user_id;
        delete clean.capo;
        delete clean.capo_print;
        delete clean.personal_capo;
        delete clean.personal_transpose;
        delete clean.personal_notes;
        delete clean.has_override;

        // Το parent_id ΔΙΑΤΗΡΕΙΤΑΙ για να μην χαλάει η ιεραρχία των κλώνων
        return clean;
    });

    const exportPayload = {
        app_version: "2.1",
        export_date: new Date().toISOString(),
        context: isPersonal ? 'personal' : 'band',
        type: modeLabel.toLowerCase(),
        songs: cleanSongs
    };

    const dataStr = "data:application/octet-stream;charset=utf-8," + encodeURIComponent(JSON.stringify(exportPayload, null, 2));
    const downloadAnchorNode = document.createElement('a');
    downloadAnchorNode.setAttribute("href", dataStr);
    
    // Δυναμικό όνομα: π.χ. mnotes_Personal_Setlist_2026-03-17.mnote
    let prefix = isPersonal ? 'Personal' : 'Band';
    downloadAnchorNode.setAttribute("download", `mnotes_${prefix}_${modeLabel}_${new Date().toISOString().slice(0,10)}.mnote`);
    
    document.body.appendChild(downloadAnchorNode);
    downloadAnchorNode.click();
    downloadAnchorNode.remove();
    
    if (typeof showToast === 'function') {
        const doneMsg = (typeof t === 'function' ? t('msg_export_done', 'Η εξαγωγή ({mode}) ολοκληρώθηκε! 📦') : 'Η εξαγωγή ({mode}) ολοκληρώθηκε! 📦')
            .replace('{mode}', modeLabel);
        showToast(doneMsg);
    }
}

function _getAbcTab() {
    if (typeof window !== 'undefined' && window.AbcTab) return window.AbcTab;
    if (typeof globalThis !== 'undefined' && globalThis.AbcTab) return globalThis.AbcTab;
    if (typeof require === 'function' && typeof __dirname === 'string') {
        try { return require('../vendor/abc-editor/abc-tab.js'); } catch (_e) { return null; }
    }
    return null;
}

window.MNOTES_TAB_PRESETS = (function () {
    const AT = _getAbcTab();
    const t = (AT && AT.TUNINGS) ? AT.TUNINGS : {};
    const make = (key, label, fallback) => {
        const arr = (t[key] && t[key].strings) ? t[key].strings.slice() : fallback;
        return { strings: arr.length, tuning: arr, label };
    };
    return {
        guitar: make('guitar', 'Guitar', ['E,', 'A,', 'D', 'G', 'B', 'e']),
        bass: make('bass', 'Bass', ['E,,', 'A,,', 'D,', 'G,']),
        bouzouki3: make('bouzouki3', 'Bouzouki 3', ['D,', 'A,', 'D']),
        bouzouki4: make('bouzouki4', 'Bouzouki 4', ['C,', 'F,', 'A,', 'D']),
        baglamas: make('baglamas', 'Baglamas', ['D', 'A', 'd']),
        custom: { strings: 6, tuning: ['E,', 'A,', 'D', 'G', 'B', 'e'], label: 'Custom' }
    };
})();

window.resolveTabTuning = function (instrument, customTuningStr) {
    const AT = _getAbcTab();
    if (instrument === 'custom') {
        const raw = String(customTuningStr || '').trim();
        if (!raw) return window.MNOTES_TAB_PRESETS.custom.tuning.slice();
        if (AT && typeof AT.parseTuning === 'function') {
            const parsed = AT.parseTuning(raw);
            return (parsed && parsed.ok && Array.isArray(parsed.strings)) ? parsed.strings.slice() : raw.split(/\s+/).filter(Boolean);
        }
        return raw.split(/\s+/).filter(Boolean);
    }
    if (AT && AT.TUNINGS && AT.TUNINGS[instrument] && Array.isArray(AT.TUNINGS[instrument].strings)) {
        return AT.TUNINGS[instrument].strings.slice();
    }
    return window.MNOTES_TAB_PRESETS[instrument] ? window.MNOTES_TAB_PRESETS[instrument].tuning.slice() : null;
};

window.parseMnotesTab = function (abcSource) {
    const AT = _getAbcTab();
    const src = String(abcSource || '');
    if (AT && typeof AT.read === 'function') {
        const dir = AT.read(src);
        if (!dir) {
            return { enabled: false, instrument: null, customTuning: '', tuning: null, only: false, directiveName: null };
        }
        const tuning = (dir.tuning && Array.isArray(dir.tuning.strings))
            ? dir.tuning.strings.slice()
            : window.resolveTabTuning(dir.instrument, '');
        const customTuning = (dir.instrument === 'custom' && tuning) ? tuning.join(' ') : '';
        return {
            enabled: true,
            instrument: dir.instrument,
            customTuning,
            tuning,
            only: Boolean(dir.only),
            directiveName: dir.name || null
        };
    }
    return { enabled: false, instrument: null, customTuning: '', tuning: null, only: false, directiveName: null };
};

window.setMnotesTab = function (abcSource, opts) {
    const AT = _getAbcTab();
    const src = String(abcSource || '');
    if (AT && typeof AT.write === 'function') {
        if (!opts || !opts.enabled) {
            return AT.write(src, null, 'mnotes-tab');
        }
        const inst = String(opts.instrument || 'guitar').trim();
        const spec = { instrument: inst };
        if (inst === 'custom' && opts.customTuning) {
            const parsed = typeof AT.parseTuning === 'function' ? AT.parseTuning(String(opts.customTuning).trim()) : null;
            spec.strings = (parsed && parsed.ok && Array.isArray(parsed.strings))
                ? parsed.strings
                : String(opts.customTuning).trim().split(/\s+/).filter(Boolean);
        }
        if (opts.only) spec.only = true;
        return AT.write(src, spec, 'mnotes-tab');
    }
    return src;
};

/**
 * Μετατρέπει το εσωτερικό scope ('personal' / κενό / UUID μπάντας) σε τιμή στήλης DB (null ή UUID).
 */
window.normalizeDbGroupId = function (scope) {
    if (!scope || scope === 'personal') return null;
    return scope;
};

/**
 * Εφαρμόζει ενιαία φίλτρο περιβάλλοντος βιβλιοθήκης σε Supabase/PostgREST query:
 * - 'personal' (ή null) -> .is('group_id', null).eq('user_id', userId)
 * - UUID μπάντας        -> .eq('group_id', groupId)
 */
window.applyLibraryScope = function (query, scope, userId) {
    if (!query) return query;
    const gid = window.normalizeDbGroupId(scope);
    if (gid === null) {
        let scoped = query.is('group_id', null);
        if (userId) scoped = scoped.eq('user_id', userId);
        return scoped;
    }
    return query.eq('group_id', gid);
};

// ═══════════════════════════════════════════════════════════════════════════
// ABC SCORE TRANSPOSITION (436α) — Οπλισμός, τρόποι, K:none, τυχαίες αλλοιώσεις & συγχορδίες
// ═══════════════════════════════════════════════════════════════════════════
(function () {
    const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
    const NATURAL_SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
    const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
    const FLAT_ORDER = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];

    // Σχετική μετατόπιση προς την αντίστοιχη μείζονα (semitones) & διατονική βαθμίδα
    const MODE_DEFS = {
        '':        { majSemi: 0,  deg: 0, canon: '',    isMinorLike: false },
        'maj':     { majSemi: 0,  deg: 0, canon: '',    isMinorLike: false },
        'major':   { majSemi: 0,  deg: 0, canon: '',    isMinorLike: false },
        'ion':     { majSemi: 0,  deg: 0, canon: '',    isMinorLike: false },
        'ionian':  { majSemi: 0,  deg: 0, canon: '',    isMinorLike: false },
        'dor':     { majSemi: 10, deg: 1, canon: 'Dor', isMinorLike: true  },
        'dorian':  { majSemi: 10, deg: 1, canon: 'Dor', isMinorLike: true  },
        'phr':     { majSemi: 8,  deg: 2, canon: 'Phr', isMinorLike: true  },
        'phrygian':{ majSemi: 8,  deg: 2, canon: 'Phr', isMinorLike: true  },
        'lyd':     { majSemi: 7,  deg: 3, canon: 'Lyd', isMinorLike: false },
        'lydian':  { majSemi: 7,  deg: 3, canon: 'Lyd', isMinorLike: false },
        'mix':     { majSemi: 5,  deg: 4, canon: 'Mix', isMinorLike: false },
        'mixolydian':{ majSemi: 5,deg: 4, canon: 'Mix', isMinorLike: false },
        'm':       { majSemi: 3,  deg: 5, canon: 'm',   isMinorLike: true  },
        'min':     { majSemi: 3,  deg: 5, canon: 'm',   isMinorLike: true  },
        'minor':   { majSemi: 3,  deg: 5, canon: 'm',   isMinorLike: true  },
        'aeo':     { majSemi: 3,  deg: 5, canon: 'm',   isMinorLike: true  },
        'aeolian': { majSemi: 3,  deg: 5, canon: 'm',   isMinorLike: true  },
        'loc':     { majSemi: 1,  deg: 6, canon: 'Loc', isMinorLike: true  },
        'locrian': { majSemi: 1,  deg: 6, canon: 'Loc', isMinorLike: true  }
    };

    // Έγκυρες μείζονες κλίμακες (<= 7 αλλοιώσεις) ανά semitone 0..11
    const MAJOR_CANDIDATES = {
        0:  [{ root: 'C',  fifths: 0  }],
        1:  [{ root: 'Db', fifths: -5 }, { root: 'C#', fifths: 7 }],
        2:  [{ root: 'D',  fifths: 2  }],
        3:  [{ root: 'Eb', fifths: -3 }],
        4:  [{ root: 'E',  fifths: 4  }],
        5:  [{ root: 'F',  fifths: -1 }],
        6:  [{ root: 'F#', fifths: 6  }, { root: 'Gb', fifths: -6 }],
        7:  [{ root: 'G',  fifths: 1  }],
        8:  [{ root: 'Ab', fifths: -4 }],
        9:  [{ root: 'A',  fifths: 3  }],
        10: [{ root: 'Bb', fifths: -2 }],
        11: [{ root: 'B',  fifths: 5  }, { root: 'Cb', fifths: -7 }]
    };

    function mod12(n) {
        return ((n % 12) + 12) % 12;
    }

    function letterAccFromFifths(fifths) {
        const acc = { C: 0, D: 0, E: 0, F: 0, G: 0, A: 0, B: 0 };
        if (fifths > 0) {
            for (let i = 0; i < Math.min(7, fifths); i++) acc[SHARP_ORDER[i]] = 1;
        } else if (fifths < 0) {
            for (let i = 0; i < Math.min(7, -fifths); i++) acc[FLAT_ORDER[i]] = -1;
        }
        return acc;
    }

    function fifthsFromMajorName(name) {
        const map = { C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, 'F#': 6, 'C#': 7, F: -1, Bb: -2, Eb: -3, Ab: -4, Db: -5, Gb: -6, Cb: -7 };
        return (name in map) ? map[name] : 0;
    }

    function parseNoteNamePc(rootStr) {
        if (!rootStr) return null;
        const m = String(rootStr).trim().match(/^([A-Ga-g])([#b]?)/);
        if (!m) return null;
        const base = NATURAL_SEMI[m[1].toUpperCase()];
        const delta = m[2] === '#' ? 1 : (m[2] === 'b' ? -1 : 0);
        return mod12(base + delta);
    }

    function resolveSongPreferFlats(opts) {
        const o = opts || {};
        if (o.accidentalMode === 'flats') return true;
        if (o.accidentalMode === 'sharps') return false;
        if (typeof o.preferFlats === 'boolean') return o.preferFlats;

        const mode = (typeof window !== 'undefined' && typeof window.userSettings !== 'undefined' && window.userSettings && window.userSettings.accidentalMode)
            ? window.userSettings.accidentalMode
            : 'scale';
        if (mode === 'flats') return true;
        if (mode === 'sharps') return false;

        if (o.songKey && o.songKey !== '-' && o.songKey !== '') {
            const getNoteFn = (typeof window !== 'undefined' && typeof window.getNote === 'function')
                ? window.getNote
                : null;
            const chShift = typeof o.chordSemitones === 'number' ? o.chordSemitones : 0;
            const resolved = getNoteFn
                ? getNoteFn(String(o.songKey), chShift, { ignorePreferences: true, baseKey: o.songKey, keyTranspose: chShift })
                : String(o.songKey);
            const m = String(resolved).match(/^([A-G])([#b♯♭]?)(.*)/);
            if (m) {
                if (m[2] === 'b' || m[2] === '♭') return true;
                if (m[2] === '#' || m[2] === '♯') return false;
                const pc = parseNoteNamePc(m[1]);
                const isMin = /^m(?!aj)/i.test((m[3] || '').trim());
                if (pc !== null) {
                    const majP = (typeof THEORY_MAJOR_PREF !== 'undefined') ? THEORY_MAJOR_PREF : ['sharp','flat','sharp','flat','sharp','flat','sharp','sharp','flat','sharp','flat','sharp'];
                    const minP = (typeof THEORY_MINOR_PREF !== 'undefined') ? THEORY_MINOR_PREF : ['flat','sharp','flat','flat','sharp','flat','sharp','flat','sharp','sharp','flat','sharp'];
                    return (isMin ? minP[pc] : majP[pc]) === 'flat';
                }
            }
        }
        return null;
    }

    function parseAbcKeySpec(rawSpec) {
        const trimmed = String(rawSpec || '').trim();
        if (!trimmed) {
            return { isKeyless: true, rawRest: '', fifths: 0, tonicPc: 0, modeKey: '', letterAcc: letterAccFromFifths(0), rootLetterIdx: 0 };
        }
        if (/^(none|hp)$/i.test(trimmed.split(/\s+/)[0])) {
            const sp = trimmed.match(/^(\S+)([\s\S]*)$/);
            return {
                isKeyless: true,
                keylessToken: sp ? sp[1] : 'none',
                rawRest: sp ? sp[2] : '',
                fifths: 0,
                tonicPc: 0,
                modeKey: '',
                letterAcc: letterAccFromFifths(0),
                rootLetterIdx: 0
            };
        }

        // Υποστηρίζει ΚΑΙ κολλητό τρόπο (K:Am, K:DDor, K:F#m) ΚΑΙ με κενό (K:A minor, K:D dorian, K:C clef=treble)
        const m = trimmed.match(/^([A-Ga-g])([#b]?)(?:\s*(maj(?:or)?|min(?:or)?|m|ion(?:ian)?|dor(?:ian)?|phr(?:ygian)?|lyd(?:ian)?|mix(?:olydian)?|aeo(?:lian)?|loc(?:rian)?)(?=$|[\s=]))?([\s\S]*)$/i);
        if (!m) {
            return { isKeyless: true, keylessToken: trimmed, rawRest: '', fifths: 0, tonicPc: 0, modeKey: '', letterAcc: letterAccFromFifths(0), rootLetterIdx: 0 };
        }

        const rootLetter = m[1].toUpperCase();
        const rootAcc = m[2] || '';
        const modeRaw = (m[3] || '').toLowerCase();
        const rawRest = m[4] || '';
        const modeDef = MODE_DEFS[modeRaw] || MODE_DEFS[''];
        const tonicPc = mod12(NATURAL_SEMI[rootLetter] + (rootAcc === '#' ? 1 : (rootAcc === 'b' ? -1 : 0)));
        const majPc = mod12(tonicPc + modeDef.majSemi);

        const majCands = MAJOR_CANDIDATES[majPc] || [{ root: 'C', fifths: 0 }];
        // Προσπάθεια ταύτισης του ακριβούς φθόγγου τόνου αν υπάρχει (π.χ. C# vs Db)
        let fifths = majCands[0].fifths;
        for (const cand of majCands) {
            const candTonicLetter = LETTERS[(LETTERS.indexOf(cand.root[0]) + modeDef.deg) % 7];
            if (candTonicLetter === rootLetter) {
                fifths = cand.fifths;
                break;
            }
        }
        const letterAcc = letterAccFromFifths(fifths);

        // Τυχόν ρητές τροποποιήσεις "exp _B ^f" ή σκόρπιοι επιπρόσθετοι ορισμοί _B / ^f πριν το clef=
        let expMatch = rawRest.match(/^(\s+(?:exp\s+)?)((?:[_^=][A-Ga-g]\s*)+)([\s\S]*)$/);
        if (expMatch) {
            const tokens = expMatch[2].trim().split(/\s+/);
            if (/^\s+exp\b/i.test(expMatch[1])) {
                Object.keys(letterAcc).forEach(k => { letterAcc[k] = 0; });
            }
            tokens.forEach(tok => {
                const tm = tok.match(/^([_^=])([A-Ga-g])$/);
                if (tm) {
                    const L = tm[2].toUpperCase();
                    letterAcc[L] = tm[1] === '^' ? 1 : (tm[1] === '_' ? -1 : 0);
                }
            });
        }

        return {
            isKeyless: false,
            tonicPc,
            modeKey: modeRaw,
            modeDef,
            fifths,
            letterAcc,
            rootLetterIdx: LETTERS.indexOf(rootLetter),
            rawRest: expMatch ? expMatch[3] : rawRest
        };
    }

    function pickTargetKeySpec(srcKey, shift, songPreferFlats, accMode) {
        if (srcKey.isKeyless) {
            return {
                isKeyless: true,
                text: srcKey.keylessToken ? `${srcKey.keylessToken}${srcKey.rawRest || ''}` : 'none',
                fifths: 0,
                letterAcc: letterAccFromFifths(0),
                rootLetterIdx: 0,
                preferFlats: songPreferFlats !== null ? songPreferFlats : false
            };
        }
        const newTonicPc = mod12(srcKey.tonicPc + shift);
        const modeDef = srcKey.modeDef || MODE_DEFS[''];
        const newMajPc = mod12(newTonicPc + modeDef.majSemi);
        const cands = MAJOR_CANDIDATES[newMajPc] || [{ root: 'C', fifths: 0 }];

        let chosen = cands[0];
        if (cands.length > 1) {
            const c0 = cands[0], c1 = cands[1];
            const n0 = Math.abs(c0.fifths), n1 = Math.abs(c1.fifths);
            if (n0 === n1) {
                // Ισοπαλία 6 διέσεων (F# / D#m) vs 6 υφέσεων (Gb / Ebm)
                let wantFlat;
                if (accMode === 'flats') wantFlat = true;
                else if (accMode === 'sharps') wantFlat = false;
                else if (songPreferFlats !== null) wantFlat = songPreferFlats;
                else {
                    const majP = (typeof THEORY_MAJOR_PREF !== 'undefined') ? THEORY_MAJOR_PREF : ['sharp','flat','sharp','flat','sharp','flat','sharp','sharp','flat','sharp','flat','sharp'];
                    const minP = (typeof THEORY_MINOR_PREF !== 'undefined') ? THEORY_MINOR_PREF : ['flat','sharp','flat','flat','sharp','flat','sharp','flat','sharp','sharp','flat','sharp'];
                    wantFlat = (modeDef.isMinorLike ? minP[newTonicPc] : majP[newTonicPc]) === 'flat';
                }
                chosen = wantFlat ? (c0.fifths < 0 ? c0 : c1) : (c0.fifths > 0 ? c0 : c1);
            } else if (accMode === 'sharps') {
                chosen = (c0.fifths > 0) ? c0 : ((c1.fifths > 0) ? c1 : (n0 <= n1 ? c0 : c1));
            } else if (accMode === 'flats') {
                chosen = (c0.fifths < 0) ? c0 : ((c1.fifths < 0) ? c1 : (n0 <= n1 ? c0 : c1));
            } else {
                // Προτίμηση λιγότερων σημείων οπλισμού (π.χ. Db 5b < C# 7#, C#Dor 5# < DbDor 7b)
                chosen = (n0 <= n1) ? c0 : c1;
            }
        }

        const majLetterIdx = LETTERS.indexOf(chosen.root[0]);
        const targetTonicIdx = (majLetterIdx + modeDef.deg) % 7;
        const targetTonicLetter = LETTERS[targetTonicIdx];
        const targetAccMap = letterAccFromFifths(chosen.fifths);
        const tonicAlter = targetAccMap[targetTonicLetter] || 0;
        const tonicAccChar = tonicAlter === 1 ? '#' : (tonicAlter === -1 ? 'b' : '');
        const keyStr = `${targetTonicLetter}${tonicAccChar}${modeDef.canon}${srcKey.rawRest || ''}`;
        const keyChordName = `${targetTonicLetter}${tonicAccChar}${modeDef.isMinorLike ? 'm' : ''}`;

        return {
            isKeyless: false,
            text: keyStr,
            keyChordName,
            fifths: chosen.fifths,
            letterAcc: targetAccMap,
            rootLetterIdx: targetTonicIdx,
            preferFlats: (accMode === 'flats') ? true : ((accMode === 'sharps') ? false : (chosen.fifths < 0 ? true : (chosen.fifths > 0 ? false : (songPreferFlats === true))))
        };
    }

    function formatAbcPitch(letter, octave) {
        if (octave >= 5) return letter.toLowerCase() + "'".repeat(octave - 5);
        if (octave === 4) return letter.toUpperCase();
        return letter.toUpperCase() + ','.repeat(Math.max(0, 4 - octave));
    }

    function accPrefixFromAlter(alter) {
        if (alter === 2) return '^^';
        if (alter === 1) return '^';
        if (alter === 0) return '=';
        if (alter === -1) return '_';
        if (alter === -2) return '__';
        return '';
    }

    function spellMidiInTargetKey(targetMidi, origLetterIdx, srcKey, dstKey, preferFlats) {
        if (!dstKey.isKeyless) {
            // 1. Έλεγχος αν ο φθόγγος υπάρχει διατονικά στη νέα κλίμακα
            for (let li = 0; li < 7; li++) {
                const L = LETTERS[li];
                const alt = dstKey.letterAcc[L] || 0;
                const pc = mod12(NATURAL_SEMI[L] + alt);
                if (pc === mod12(targetMidi)) {
                    const oct = Math.round((targetMidi - NATURAL_SEMI[L] - alt) / 12) - 1;
                    return { letter: L, oct, alter: alt };
                }
            }
            // 2. Χρωματικός φθόγγος: μετατόπιση βαθμίδας από το source key, αποφεύγοντας διπλές αλλοιώσεις αν γίνεται
            const stepDelta = ((dstKey.rootLetterIdx - srcKey.rootLetterIdx) % 7 + 7) % 7;
            const preferredIdx = (origLetterIdx + stepDelta) % 7;
            const prefL = LETTERS[preferredIdx];
            let bestOct = Math.round((targetMidi - NATURAL_SEMI[prefL]) / 12) - 1;
            let bestAlt = targetMidi - ((bestOct + 1) * 12 + NATURAL_SEMI[prefL]);
            if (Math.abs(bestAlt) <= 1) {
                return { letter: prefL, oct: bestOct, alter: bestAlt };
            }
            // Αναζήτηση εναρμονικής γραφής με μονή αλλοίωση (^ ή _), σεβόμενοι sharp/flat
            const preferFlat = !!dstKey.preferFlats || !!preferFlats;
            const tryList = [];
            for (let li = 0; li < 7; li++) {
                const L = LETTERS[li];
                for (const alt of (preferFlat ? [-1, 1, 0] : [1, -1, 0])) {
                    if (mod12(NATURAL_SEMI[L] + alt) === mod12(targetMidi)) {
                        const oct = Math.round((targetMidi - NATURAL_SEMI[L] - alt) / 12) - 1;
                        tryList.push({ letter: L, oct, alter: alt });
                    }
                }
            }
            if (tryList.length > 0) return tryList[0];
            return { letter: prefL, oct: bestOct, alter: bestAlt };
        }

        // Keyless (K:none ή χωρίς K:): απλός χρωματικός χάρτης χωρίς οπλισμό
        const pc = mod12(targetMidi);
        const SHARP_MAP = [
            ['C',0], ['C',1], ['D',0], ['D',1], ['E',0], ['F',0],
            ['F',1], ['G',0], ['G',1], ['A',0], ['A',1], ['B',0]
        ];
        const FLAT_MAP = [
            ['C',0], ['D',-1], ['D',0], ['E',-1], ['E',0], ['F',0],
            ['G',-1], ['G',0], ['A',-1], ['A',0], ['B',-1], ['B',0]
        ];
        const useFlat = (preferFlats !== null) ? !!preferFlats : !!dstKey.preferFlats;
        const [L, alt] = (useFlat ? FLAT_MAP : SHARP_MAP)[pc];
        const oct = Math.round((targetMidi - NATURAL_SEMI[L] - alt) / 12) - 1;
        return { letter: L, oct, alter: alt };
    }

    function transposeChordLiteral(text, shift, dstKey, accMode, preferFlats) {
        if (!text || text.startsWith('^') || text.startsWith('_') || text.startsWith('<') || text.startsWith('>') || text.startsWith('@')) {
            return text;
        }
        const getNoteFn = (typeof window !== 'undefined' && typeof window.getNote === 'function')
            ? window.getNote
            : null;
        if (getNoteFn) {
            const opts = {};
            if (accMode === 'sharps' || accMode === 'flats') {
                // default userSettings.accidentalMode or force
                if (typeof window.userSettings === 'undefined' || !window.userSettings || window.userSettings.accidentalMode !== accMode) {
                    opts.ignorePreferences = true;
                }
            } else {
                opts.ignorePreferences = true;
            }
            if (dstKey && dstKey.keyChordName && accMode !== 'sharps' && accMode !== 'flats') {
                opts.baseKey = dstKey.keyChordName;
                opts.keyTranspose = 0;
            }
            // Υποστήριξη multi-chord strings χωρισμένων με κενό π.χ. "Am G7" (αποφεύγει λέξεις όπως "Fine", "Da Capo")
            const chordTokenRx = /^([A-G][b#♭♯]?)(?:(?:maj|min|dim|aug|sus|add|m(?![a-z])|[0-9#b+\-°øΔ])[^\s\/]*)?(?:\/[A-G][b#♭♯]?)?$/;
            return text.split(/(\s+)/).map(tok => {
                if (!tok || /^\s+$/.test(tok)) return tok;
                if (!chordTokenRx.test(tok)) return tok;
                const cleanTok = tok.replace(/♭/g, 'b').replace(/♯/g, '#');
                if (accMode === 'flats' || (opts.ignorePreferences && preferFlats && !dstKey?.keyChordName)) {
                    const FLAT = (typeof NOTES_FLAT !== 'undefined') ? NOTES_FLAT : ['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'];
                    return cleanTok.replace(/([A-G][b#]?)/g, (part) => {
                        const p = parseNoteNamePc(part);
                        return p === null ? part : FLAT[mod12(p + shift)];
                    });
                }
                if (accMode === 'sharps') {
                    const SHARP = (typeof NOTES !== 'undefined') ? NOTES : ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
                    return cleanTok.replace(/([A-G][b#]?)/g, (part) => {
                        const p = parseNoteNamePc(part);
                        return p === null ? part : SHARP[mod12(p + shift)];
                    });
                }
                return getNoteFn(cleanTok, shift, opts);
            }).join('');
        }
        // Fallback χωρίς utils.getNote (π.χ. standalone Node unit test)
        const SHARP = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
        const FLAT  = ['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'];
        const scale = ((accMode === 'flats') || (accMode !== 'sharps' && dstKey && dstKey.preferFlats)) ? FLAT : SHARP;
        return text.replace(/([A-G][b#]?)/g, (part) => {
            const p = parseNoteNamePc(part);
            return p === null ? part : scale[mod12(p + shift)];
        });
    }

    window.transposeAbcScore = function (abcText, semitones, opts) {
        if (typeof abcText !== 'string' || !abcText) return abcText;
        const shift = parseInt(semitones, 10) || 0;
        if (shift === 0) return abcText;

        const o = opts || {};
        const accMode = o.accidentalMode ||
            (typeof window !== 'undefined' && typeof window.userSettings !== 'undefined' && window.userSettings && window.userSettings.accidentalMode) ||
            'scale';
        const songPreferFlats = resolveSongPreferFlats({
            accidentalMode: accMode,
            preferFlats: o.preferFlats,
            songKey: o.songKey,
            chordSemitones: (typeof o.chordSemitones === 'number') ? o.chordSemitones : shift
        });

        const eol = abcText.includes('\r\n') ? '\r\n' : '\n';
        const lines = abcText.split(/\r?\n/);

        // Κατάσταση ανά φωνή (voice), ξεκινώντας με default keyless
        const defaultSrc = parseAbcKeySpec('');
        const defaultDst = pickTargetKeySpec(defaultSrc, shift, songPreferFlats, accMode);
        const voiceStates = new Map();
        let headerKeyTemplate = null;
        const cloneKeyState = (tpl) => ({
            srcKey: { ...tpl.srcKey, letterAcc: { ...tpl.srcKey.letterAcc } },
            dstKey: { ...tpl.dstKey, letterAcc: { ...tpl.dstKey.letterAcc } },
            srcBarAcc: {},
            dstBarAcc: {}
        });
        const getVoiceState = (vid) => {
            if (!voiceStates.has(vid)) {
                const tpl = headerKeyTemplate || { srcKey: defaultSrc, dstKey: defaultDst };
                voiceStates.set(vid, cloneKeyState(tpl));
            }
            return voiceStates.get(vid);
        };
        let activeVoiceId = '1';
        let sawHeaderK = false;

        const setVoiceKey = (vs, rawKeySpec) => {
            vs.srcKey = parseAbcKeySpec(rawKeySpec);
            vs.dstKey = pickTargetKeySpec(vs.srcKey, shift, songPreferFlats, accMode);
            vs.srcBarAcc = {};
            vs.dstBarAcc = {};
            return vs.dstKey;
        };

        const transposeNoteToken = (vs, accStr, letter, octStr) => {
            const origUpper = letter.toUpperCase();
            const origLetterIdx = LETTERS.indexOf(origUpper);
            const baseOct = (letter === letter.toLowerCase()) ? 5 : 4;
            let octDelta = 0;
            for (const ch of (octStr || '')) {
                if (ch === "'") octDelta++;
                else if (ch === ',') octDelta--;
            }
            const origOct = baseOct + octDelta;
            const srcAccKey = `${origUpper}:${origOct}`;

            let origAlter;
            if (accStr) {
                origAlter = accStr === '^^' ? 2 : (accStr === '^' ? 1 : (accStr === '_' ? -1 : (accStr === '__' ? -2 : 0)));
                vs.srcBarAcc[srcAccKey] = origAlter;
            } else {
                origAlter = (srcAccKey in vs.srcBarAcc) ? vs.srcBarAcc[srcAccKey] : (vs.srcKey.letterAcc[origUpper] || 0);
            }

            const origMidi = (origOct + 1) * 12 + NATURAL_SEMI[origUpper] + origAlter;
            const targetMidi = origMidi + shift;
            const effPreferFlat = (songPreferFlats !== null) ? songPreferFlats : vs.dstKey.preferFlats;
            const spelled = spellMidiInTargetKey(targetMidi, origLetterIdx, vs.srcKey, vs.dstKey, effPreferFlat);

            const dstAccKey = `${spelled.letter}:${spelled.oct}`;
            const curBar = (dstAccKey in vs.dstBarAcc) ? vs.dstBarAcc[dstAccKey] : (vs.dstKey.letterAcc[spelled.letter] || 0);
            let outAcc = '';
            if (spelled.alter !== curBar) {
                outAcc = accPrefixFromAlter(spelled.alter);
                vs.dstBarAcc[dstAccKey] = spelled.alter;
            }
            return `${outAcc}${formatAbcPitch(spelled.letter, spelled.oct)}`;
        };

        const transposeMusicSegment = (seg) => {
            let out = '';
            let i = 0;
            const n = seg.length;
            const vs = () => getVoiceState(activeVoiceId);

            while (i < n) {
                const ch = seg[i];

                // Ενδογραμμικό σχόλιο %
                if (ch === '%') {
                    out += seg.slice(i);
                    break;
                }

                // Συγχορδία / Κείμενο "..."
                if (ch === '"') {
                    let j = i + 1;
                    while (j < n && seg[j] !== '"') {
                        if (seg[j] === '\\' && j + 1 < n) j++;
                        j++;
                    }
                    if (j < n) {
                        const inner = seg.slice(i + 1, j);
                        const cur = vs();
                        const effPreferFlat = (songPreferFlats !== null) ? songPreferFlats : cur.dstKey.preferFlats;
                        out += '"' + transposeChordLiteral(inner, shift, cur.dstKey, accMode, effPreferFlat) + '"';
                        i = j + 1;
                        continue;
                    }
                }

                // Διακόσμηση !...! ή +...+
                if (ch === '!' || ch === '+') {
                    const endIdx = seg.indexOf(ch, i + 1);
                    if (endIdx !== -1) {
                        out += seg.slice(i, endIdx + 1);
                        i = endIdx + 1;
                        continue;
                    }
                }

                // Inline πεδίο [K:...], [V:...], [M:...], κ.λπ.
                if (ch === '[') {
                    const closeIdx = seg.indexOf(']', i + 1);
                    if (closeIdx !== -1) {
                        const inside = seg.slice(i + 1, closeIdx);
                        const fieldMatch = inside.match(/^([A-Za-z]):([\s\S]*)$/);
                        if (fieldMatch) {
                            const fName = fieldMatch[1];
                            const fVal = fieldMatch[2];
                            if (fName === 'K') {
                                const dst = setVoiceKey(vs(), fVal);
                                out += `[K:${dst.text}]`;
                            } else if (fName === 'V') {
                                activeVoiceId = (fVal.trim().split(/\s+/)[0] || '1');
                                out += `[V:${fVal}]`;
                            } else {
                                out += seg.slice(i, closeIdx + 1);
                            }
                            i = closeIdx + 1;
                            continue;
                        }
                    }
                }

                // Διαστολή | (μηδενίζει τυχαίες αλλοιώσεις μέτρου)
                if (ch === '|') {
                    const cur = vs();
                    cur.srcBarAcc = {};
                    cur.dstBarAcc = {};
                    out += ch;
                    i++;
                    continue;
                }

                // Νότα ABC: προαιρετική αλλοίωση (^^, ^, __, _, =) + [A-Ga-g] + [,']*
                const rest = seg.slice(i);
                const noteMatch = rest.match(/^(\^\^|\^|__|_|=)?([A-Ga-g])([,']*)/);
                if (noteMatch) {
                    out += transposeNoteToken(vs(), noteMatch[1] || '', noteMatch[2], noteMatch[3] || '');
                    i += noteMatch[0].length;
                    continue;
                }

                // Οτιδήποτε άλλο (παύσεις z/Z/x/X, διάρκειες 2, /2, 3/2, αγκύλες [ ], ζευγάρια { }, (3, κενά)
                out += ch;
                i++;
            }
            return out;
        };

        const outLines = lines.map((line) => {
            const trimStart = line.trimStart();
            if (!trimStart) return line;
            if (trimStart.startsWith('%')) return line;

            // Γραμμή K:
            const kMatch = line.match(/^(\s*K\s*:)(.*)$/i);
            if (kMatch) {
                sawHeaderK = true;
                const val = kMatch[2];
                // Αν το K: έχει % σχόλιο στο τέλος, διατήρησέ το
                const commentIdx = val.indexOf('%');
                const spec = commentIdx !== -1 ? val.slice(0, commentIdx) : val;
                const comment = commentIdx !== -1 ? val.slice(commentIdx) : '';
                const curVs = getVoiceState(activeVoiceId);
                const dst = setVoiceKey(curVs, spec);
                if (!headerKeyTemplate) {
                    headerKeyTemplate = cloneKeyState(curVs);
                }
                return `${kMatch[1]}${spec.startsWith(' ') && !dst.text.startsWith(' ') ? ' ' : ''}${dst.text}${comment}`;
            }

            // Γραμμή V:
            const vMatch = line.match(/^\s*V\s*:\s*([^\s%]+)/i);
            if (vMatch) {
                activeVoiceId = vMatch[1];
                if (sawHeaderK && !voiceStates.has(activeVoiceId)) {
                    const tpl = headerKeyTemplate || voiceStates.values().next().value;
                    if (tpl) voiceStates.set(activeVoiceId, cloneKeyState(tpl));
                }
                return line;
            }

            // Λοιπές γραμμές κεφαλίδας / στίχων (X:, T:, M:, L:, Q:, C:, P:, w:, W:, H:, N:, κ.λπ.)
            if (/^\s*[A-Za-z+]\s*:/.test(line)) {
                return line;
            }

            return transposeMusicSegment(line);
        });

        return outLines.join(eol);
    };
})();

window.prepareAbcRender = function (abcText, semitones, opts) {
    const shift = parseInt(semitones, 10) || 0;
    if (!shift || typeof abcText !== 'string' || !abcText) {
        return { text: abcText, visualTranspose: 0 };
    }
    try {
        const transposed = window.transposeAbcScore(abcText, shift, opts);
        if (typeof transposed === 'string' && transposed.trim().length > 0) {
            return { text: transposed, visualTranspose: 0 };
        }
    } catch (err) {
        if (typeof console !== 'undefined' && console.warn) {
            console.warn('[ABC] Safe transpose fallback to visualTranspose:', err);
        }
    }
    return { text: abcText, visualTranspose: shift };
};

/**
 * Task 461: Ενιαία συνάρτηση υπολογισμού παραμέτρων απόδοσης ABC.
 * - Πεντάγραμμο: ΠΑΝΤΑ στον πραγματικό ήχο (att.transpose + songTranspose), ΠΟΤΕ μείον capo.
 * - Ταμπλατούρα: ακολουθεί το capo (tabOpts.capo = capo, ετικέτα «<όργανο> capo N» όταν capo > 0).
 */
window.buildAbcScoreRenderSpec = function (params) {
    const p = (params && typeof params === 'object') ? params : {};
    const savedVt = parseInt(p.savedVt, 10) || 0;
    const songTr = (p.songTranspose !== undefined && p.songTranspose !== null)
        ? (parseInt(p.songTranspose, 10) || 0)
        : ((typeof state !== 'undefined' && state) ? (parseInt(state.t, 10) || 0) : 0);
    const capoRaw = (p.capo !== undefined && p.capo !== null)
        ? (parseInt(p.capo, 10) || 0)
        : ((typeof state !== 'undefined' && state) ? (parseInt(state.c, 10) || 0) : 0);
    const capo = Math.max(0, capoRaw);
    const totalVt = savedVt + songTr;
    const songKey = p.songKey || '';
    return {
        savedVt,
        songTr,
        stageVt: songTr,
        capo,
        totalVt,
        songKey,
        prepOpts: { songKey, chordSemitones: songTr }
    };
};

window.resolveAbcTabLabel = function (instrument) {
    if (!instrument || instrument === 'custom') {
        return (typeof t === 'function' ? t('lbl_tab_inst_custom', 'Custom') : 'Custom');
    }
    const instLabels = {
        guitar: (typeof t === 'function' ? t('lbl_tab_inst_guitar', 'Guitar') : 'Guitar'),
        bass: (typeof t === 'function' ? t('lbl_tab_inst_bass', 'Bass') : 'Bass'),
        bouzouki3: (typeof t === 'function' ? t('lbl_tab_inst_bouzouki3', 'Bouzouki 3') : 'Bouzouki 3'),
        bouzouki4: (typeof t === 'function' ? t('lbl_tab_inst_bouzouki4', 'Bouzouki 4') : 'Bouzouki 4'),
        baglamas: (typeof t === 'function' ? t('lbl_tab_inst_baglamas', 'Baglamas') : 'Baglamas')
    };
    return instLabels[instrument] || instrument;
};

window.resolveAbcPaperColor = function (el, explicitPaper) {
    if (explicitPaper && typeof explicitPaper === 'string') return explicitPaper;
    try {
        let cur = el;
        while (cur && cur !== document.documentElement) {
            const bg = window.getComputedStyle(cur).backgroundColor;
            if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') {
                return bg;
            }
            cur = cur.parentElement;
        }
        const bodyBg = window.getComputedStyle(document.body).backgroundColor;
        if (bodyBg && bodyBg !== 'transparent' && bodyBg !== 'rgba(0, 0, 0, 0)') return bodyBg;
    } catch (_e) { /* fallback */ }
    return '#ffffff';
};

window.renderAbcWithTab = function (target, abcText, baseOpts, ctx) {
    if (typeof ABCJS === 'undefined' || typeof ABCJS.renderAbc !== 'function') return null;
    const el = (typeof target === 'string') ? document.getElementById(target) : target;
    if (!el) return null;
    const abc = String(abcText || '');
    const opts = Object.assign({}, baseOpts || {});
    const c = (ctx && typeof ctx === 'object') ? ctx : {};
    const capo = Math.max(0, parseInt(c.capo, 10) || 0);
    const AT = (typeof window.AbcTab !== 'undefined') ? window.AbcTab : null;
    const targetName = (typeof target === 'string') ? target : (el.id || el.className || el.tagName || 'element');

    // 484: Ακύρωση τυχόν προηγούμενης αναμονής finish/visibility στο ίδιο στοιχείο
    const token = (el._abcTabRenderToken || 0) + 1;
    el._abcTabRenderToken = token;
    if (el._abcTabCleanup) {
        try { el._abcTabCleanup(); } catch (_e) {}
        el._abcTabCleanup = null;
    }

    let tab = null;
    if (AT && typeof AT.getTab === 'function') {
        const rawDir = typeof AT.read === 'function' ? AT.read(abc) : null;
        const labelOpt = (c.label !== undefined)
            ? c.label
            : (rawDir && rawDir.instrument && rawDir.instrument !== 'custom'
                ? window.resolveAbcTabLabel(rawDir.instrument)
                : undefined);
        tab = AT.getTab(abc, labelOpt !== undefined ? { capo, label: labelOpt } : { capo });
    }
    if (tab && AT && typeof AT.abcjsOptions === 'function') {
        Object.assign(opts, AT.abcjsOptions(tab, opts));
    }

    // 484 (Βήμα 1): Όταν υπάρχει ταμπλατούρα, υπολογίζουμε ΠΑΝΤΑ αλλαγές γραμμής με βάση staffwidth & scale
    if (tab && AT && typeof AT.lineBreaks === 'function') {
        const prevWrap = opts.wrap;
        if (opts.wrap !== undefined) delete opts.wrap;
        const breaks = AT.lineBreaks(ABCJS, abc, opts);
        if (breaks) {
            opts.lineBreaks = breaks;
        } else if (prevWrap !== undefined) {
            opts.wrap = prevWrap;
        }
    }

    // 484 (Βήμα 3): Σε ":only" κρύβουμε προσωρινά ώστε να μη φαίνεται για λίγο πεντάγραμμο + TAB
    const isOnlyTab = Boolean(tab && tab.only);
    const savedVis = (el.dataset && el.dataset.abcOrigVis !== undefined)
        ? el.dataset.abcOrigVis
        : (el.style ? (el.style.visibility || '') : '');
    if (isOnlyTab && el.style) {
        if (el.dataset && el.dataset.abcOrigVis === undefined) {
            el.dataset.abcOrigVis = savedVis;
        }
        el.style.visibility = 'hidden';
    }
    const restoreVis = () => {
        if (!isOnlyTab || !el.style) return;
        const orig = (el.dataset && el.dataset.abcOrigVis !== undefined) ? el.dataset.abcOrigVis : savedVis;
        el.style.visibility = orig;
        if (el.dataset) delete el.dataset.abcOrigVis;
    };

    const visualObjArray = ABCJS.renderAbc(target, abc, opts);
    const tune = (visualObjArray && visualObjArray[0]) ? visualObjArray[0] : null;

    if (tab && tune && AT && typeof AT.finish === 'function') {
        const runFinish = () => {
            const svgs = Array.from(el.querySelectorAll('svg'));
            if (!svgs.length) return { ok: false, reason: 'no_svg' };
            const paper = window.resolveAbcPaperColor(el, c.paper);
            let allOk = true;
            for (let i = 0; i < svgs.length; i++) {
                const res = AT.finish(svgs[i], tune, abc, tab, { paper });
                if (res && res.headerOnly === true) {
                    // 497: SVG μόνο με τίτλο/λόγια (χωρίς πεντάγραμμο) δεν αποτελεί αποτυχία
                    continue;
                }
                if (!res || res.ok !== true) {
                    allOk = false;
                }
            }
            return allOk ? { ok: true, reason: '' } : { ok: false, reason: 'finish_returned_false' };
        };

        const isElementMeasurable = () => {
            if (!el.isConnected) return false;
            const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
            return !!(rect && rect.width > 0 && rect.height > 0);
        };

        let initialRes = { ok: false, reason: 'not_measurable' };
        if (isElementMeasurable()) {
            initialRes = runFinish();
        }

        if (initialRes.ok) {
            restoreVis();
        } else {
            // 484 (Βήμα 2): Επανάληψη finish μόλις το στοιχείο γίνει ορατό με πραγματικό μέγεθος
            let done = false;
            let ro = null;
            let io = null;
            let safetyTimer = null;

            const cleanup = () => {
                if (ro) { try { ro.disconnect(); } catch (_e) {} ro = null; }
                if (io) { try { io.disconnect(); } catch (_e) {} io = null; }
                if (safetyTimer) { clearTimeout(safetyTimer); safetyTimer = null; }
                if (el._abcTabCleanup === cleanup) el._abcTabCleanup = null;
            };
            el._abcTabCleanup = cleanup;

            const tryRetry = (fromTimeout) => {
                if (done || el._abcTabRenderToken !== token) {
                    cleanup();
                    return;
                }
                if (!el.isConnected) {
                    done = true;
                    cleanup();
                    return;
                }
                if (!fromTimeout && !isElementMeasurable()) return;
                done = true;
                cleanup();
                const retryRes = isElementMeasurable() ? runFinish() : { ok: false, reason: 'timeout_not_measurable' };
                restoreVis();
                if (!retryRes.ok && typeof console !== 'undefined' && console.warn) {
                    console.warn('[ABC-TAB] AbcTab.finish failed after retry:', targetName, retryRes.reason || initialRes.reason);
                }
            };

            if (typeof ResizeObserver !== 'undefined') {
                ro = new ResizeObserver(() => tryRetry(false));
                try { ro.observe(el); } catch (_e) {}
            }
            if (typeof IntersectionObserver !== 'undefined') {
                io = new IntersectionObserver((entries) => {
                    if (entries && entries.some(en => en.isIntersecting)) {
                        tryRetry(false);
                    }
                });
                try { io.observe(el); } catch (_e) {}
            }
            // Όριο ασφαλείας 1 s για να μην μείνει κρυφό το ":only" αν δεν γίνει ποτέ μετρήσιμο
            safetyTimer = setTimeout(() => tryRetry(true), 1000);
        }
    } else if (isOnlyTab) {
        restoreVis();
    }

    if (tune && AT && typeof AT.cleanWarnings === 'function') {
        tune.warnings = AT.cleanWarnings(tune.warnings);
    }
    return visualObjArray;
};

window.buildAbcTablatureOptions = function (renderText, capoInput) {
    const AT = _getAbcTab();
    if (!AT || typeof AT.getTab !== 'function' || typeof AT.abcjsOptions !== 'function') return null;
    const rawDir = typeof AT.read === 'function' ? AT.read(renderText) : null;
    if (!rawDir || !rawDir.tuning) return null;
    const capo = Math.max(0, parseInt(capoInput, 10) || 0);
    const labelOpt = (rawDir.instrument && rawDir.instrument !== 'custom')
        ? window.resolveAbcTabLabel(rawDir.instrument)
        : undefined;
    const tab = AT.getTab(renderText, labelOpt !== undefined ? { capo, label: labelOpt } : { capo });
    if (!tab) return null;
    return AT.abcjsOptions(tab, {}).tablature || null;
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        isPersonalOwnedSong: window.isPersonalOwnedSong,
        resolveImportedSongIdentities: window.resolveImportedSongIdentities,
        findImportTargetIndex: window.findImportTargetIndex,
        migrateOldDemoSongs: window.migrateOldDemoSongs,
        MNOTES_TAB_PRESETS: window.MNOTES_TAB_PRESETS,
        resolveTabTuning: window.resolveTabTuning,
        parseMnotesTab: window.parseMnotesTab,
        setMnotesTab: window.setMnotesTab,
        normalizeDbGroupId: window.normalizeDbGroupId,
        applyLibraryScope: window.applyLibraryScope,
        transposeAbcScore: window.transposeAbcScore,
        prepareAbcRender: window.prepareAbcRender,
        buildAbcScoreRenderSpec: window.buildAbcScoreRenderSpec,
        buildAbcTablatureOptions: window.buildAbcTablatureOptions
    };
}
