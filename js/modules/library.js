/**
 * mNotes Library & Sidebar Module
 */

window.mNotes = window.mNotes || {};
window.mNotes.ui = window.mNotes.ui || {};
window.mNotes.ui.library = window.mNotes.ui.library || {};

(function(libraryMod) {

    function getTrashIds() {
        return (typeof allSetlists !== 'undefined' && allSetlists["🗑️ Κάδος"])
            ? (allSetlists["🗑️ Κάδος"].songs || [])
            : [];
    }

    function songBelongsToCurrentContext(s, trashList, opts) {
        if (!s || s.is_deleted) return false;
        const excludeTrash = !opts || opts.excludeTrash !== false;
        if (excludeTrash && trashList && trashList.includes(s.id)) return false;

        const ctxGroupId = (typeof currentGroupId !== 'undefined' && currentGroupId) ? currentGroupId : 'personal';
        const curUid = (typeof currentUser !== 'undefined' && currentUser) ? currentUser.id : null;

        if (ctxGroupId === 'personal') {
            if (!s.group_id) return true;
            const known = (typeof groupsKnown !== 'undefined')
                ? groupsKnown
                : (typeof myGroups !== 'undefined' && myGroups.length > 0);
            if (!known) return false;
            return !myGroups.some(g => g.group_id === s.group_id);
        }

        if (s.is_clone && s.user_id !== curUid) return false;
        if (s.group_id === ctxGroupId) return true;

        // Hybrid View: προσωπικός κλώνος τραγουδιού μπάντας (group_id: null) με parent στην τρέχουσα μπάντα
        if (s.is_clone && s.user_id === curUid && !s.group_id && s.parent_id && Array.isArray(library)) {
            let curr = s;
            let safety = 0;
            while (curr && curr.parent_id && curr.parent_id !== curr.id && safety < 10) {
                const parent = library.find(x => x && x.id === curr.parent_id);
                if (!parent) break;
                if (parent.group_id === ctxGroupId) return !parent.is_deleted;
                curr = parent;
                safety++;
            }
        }
        return false;
    }

    function computeLibraryEntries(opts) {
        const trashList = (opts && opts.trashList) ? opts.trashList : getTrashIds();
        const excludeTrash = !opts || opts.excludeTrash !== false;
        const applySearchFilter = !!(opts && opts.applyFilters && opts.matchesSearch && opts.matchesTag);
        const listArr = Array.isArray(library) ? library : [];

        const candidates = listArr.filter(s => {
            if (!s || s.is_deleted) return false;
            if (excludeTrash && trashList.includes(s.id)) return false;

            const ctxGroupId = (typeof currentGroupId !== 'undefined' && currentGroupId) ? currentGroupId : 'personal';
            if (ctxGroupId === 'personal') {
                if (!songBelongsToCurrentContext(s, trashList, { excludeTrash })) return false;
            } else {
                if (s.group_id !== ctxGroupId) return false;
                if (s.is_clone && s.user_id !== currentUser?.id) return false;
            }

            if (!applySearchFilter) return true;
            return opts.matchesSearch(s) && opts.matchesTag(s);
        });

        const groups = {};
        candidates.forEach(s => {
            let masterId = s.id;
            if (typeof window.normalizeSongForEdition !== 'function') {
                let curr = s;
                let safety = 0;
                while (curr && curr.parent_id && curr.parent_id !== curr.id && safety < 10) {
                    masterId = curr.parent_id;
                    const next = listArr.find(x => x && x.id === masterId);
                    if (!next) break;
                    curr = next;
                    safety++;
                }
            }
            if (!groups[masterId]) groups[masterId] = [];
            groups[masterId].push(s);
        });

        const entries = Object.values(groups).map(group => {
            const representative = group.find(s => !s.parent_id && !s.is_clone) ||
                group.sort((a, b) => window.getCreationTimeFromId(a.id) - window.getCreationTimeFromId(b.id))[0];
            representative._versionCount = group.length;
            return representative;
        });

        const sortSel = document.getElementById('sortFilter');
        const sortMethod = sortSel ? sortSel.value : 'modified';

        const getCreationTime = (s) => {
            if (s.created_at) return new Date(s.created_at).getTime();
            if (typeof window.getCreationTimeFromId === 'function') return window.getCreationTimeFromId(s.id);
            return 0;
        };
        const getModifiedTime = (s) => (s.updated_at || s.updatedAt) ? new Date(s.updated_at || s.updatedAt).getTime() : getCreationTime(s);
        const getLastEditTime = (s) => Math.max(getCreationTime(s), getModifiedTime(s));
        const getLastViewedTime = (s) => s.last_viewed || getLastEditTime(s);

        if (sortMethod === 'alpha') {
            entries.sort((a, b) => String(a.title).localeCompare(String(b.title), 'el', { sensitivity: 'base' }));
        } else if (sortMethod === 'created') {
            entries.sort((a, b) => getCreationTime(b) - getCreationTime(a));
        } else if (sortMethod === 'modified') {
            entries.sort((a, b) => getLastEditTime(b) - getLastEditTime(a));
        } else if (sortMethod === 'viewed') {
            entries.sort((a, b) => getLastViewedTime(b) - getLastViewedTime(a));
        }
        return entries;
    }

    function findPlayableSongById(id, trashList) {
        if (!id) return null;
        const listArr = Array.isArray(library) ? library : [];
        let s = listArr.find(x => x && x.id === id);
        if (s) {
            return songBelongsToCurrentContext(s, trashList, { excludeTrash: true }) ? s : null;
        }
        if (Array.isArray(window.visiblePlaylist)) {
            s = window.visiblePlaylist.find(x => x && x.id === id);
            if (s && !s.is_deleted && !(trashList && trashList.includes(s.id))) return s;
        }
        return null;
    }

    function hasRenderedStageContent(expectedSong) {
        const headerEl = document.querySelector('.player-header-container');
        const fixedEl = document.getElementById('fixed-container');
        const hasEmptyMarker = !!(fixedEl && fixedEl.querySelector('#emptyLibraryStage, #emptyFilterStage, [data-empty-stage="1"]'));
        if (hasEmptyMarker) return false;
        const playerHdr = headerEl ? headerEl.querySelector('.player-header') : null;
        if (!playerHdr) return false;

        const titleEl = document.getElementById('mainAppTitle');
        if (!titleEl) return false;
        const norm = (str) => String(str || '').replace(/\s+/g, ' ').trim();
        const titleText = norm(titleEl.innerText || titleEl.textContent);
        if (!titleText) return false;

        const expectedTitle = norm(expectedSong && expectedSong.title);
        const mySongsLbl = norm(typeof t === 'function' ? t('lbl_my_songs', 'mNotes - Τα Τραγούδια μου') : 'mNotes - Τα Τραγούδια μου');
        const placeholders = new Set(['mNotes', 'mNotes - Τα Τραγούδια μου', 'mNotes - My Songs', mySongsLbl].filter(Boolean));
        if (placeholders.has(titleText) && titleText !== expectedTitle) return false;
        if (expectedTitle && !titleText.includes(expectedTitle)) return false;

        return true;
    }

    libraryMod.ensureStageNotEmpty = function() {
        if (document.getElementById('view-editor')?.classList.contains('active-view')) {
            return false;
        }

        const trashList = getTrashIds();
        const curId = (typeof currentSongId !== 'undefined' && currentSongId)
            ? currentSongId
            : window.currentSongId;
        const curSong = curId ? findPlayableSongById(curId, trashList) : null;

        if (curSong && hasRenderedStageContent(curSong)) {
            window.__autoLoadLastTarget = null;
            return true;
        }

        let targetSong = curSong;
        if (!targetSong) {
            let lastSavedId = null;
            try { lastSavedId = localStorage.getItem('mnotes_last_song'); } catch (_) {}
            targetSong = lastSavedId ? findPlayableSongById(lastSavedId, trashList) : null;
        }
        if (!targetSong && Array.isArray(window.visiblePlaylist)) {
            for (const item of window.visiblePlaylist) {
                const candidate = item && findPlayableSongById(item.id, trashList);
                if (candidate) {
                    targetSong = candidate;
                    break;
                }
            }
        }
        if (!targetSong) {
            const libEntries = computeLibraryEntries({ applyFilters: false, excludeTrash: true, trashList });
            if (libEntries.length > 0) targetSong = libEntries[0];
        }

        if (targetSong) {
            const targetId = targetSong.id;
            if (window.__autoLoadLastTarget === targetId) {
                if (!window.__autoLoadLoopReported) {
                    window.__autoLoadLoopReported = true;
                    console.warn('⚠️ [EnsureStage] ΒΡΟΧΟΣ — σταμάτησε στον στόχο:', targetId);
                }
                return false;
            }
            window.__autoLoadLastTarget = targetId;
            console.log('🛡️ [EnsureStage] Φόρτωση τραγουδιού στη σκηνή:', targetId);
            if (typeof loadSong === 'function') loadSong(targetId, false, true);
            return true;
        }

        window.__autoLoadLastTarget = null;
        if (typeof window.renderEmptyStage === 'function') {
            window.renderEmptyStage();
        }
        return false;
    };

    libraryMod.openLibraryFromEmptySetlist = function() {
        if (typeof switchSidebarTab === 'function') switchSidebarTab('library');
        if (typeof isMobileView === 'function' && isMobileView()) {
            if (typeof switchMobileTab === 'function') switchMobileTab('library');
            if (typeof window.syncDrawerAccordionToCurrentView === 'function') {
                window.syncDrawerAccordionToCurrentView('library');
            }
        }
    };

    libraryMod.renderSidebar = function() {
        var list = document.getElementById('songList');
        if(!list) return;
        
        list.innerHTML = "";
        window.visiblePlaylist = [];

        const myCloneParentIds = library
            .filter(s => s.group_id === currentGroupId && s.is_clone && s.user_id === currentUser?.id)
            .map(s => s.parent_id);

        const trashList = (typeof allSetlists !== 'undefined' && allSetlists["🗑️ Κάδος"]) ? allSetlists["🗑️ Κάδος"].songs || [] : [];
        // ✅ Fix: χρησιμοποιούμε το σωστό module API αντί για ανύπαρκτο global
        const _setlistsLogic = window.mNotes?.logic?.setlists;
        const _activeNameKey = (_setlistsLogic?.getActiveNameKey) ? _setlistsLogic.getActiveNameKey() : null;
        const currentSetlistName = (_setlistsLogic?.getActiveName)
            ? _setlistsLogic.getActiveName()
            : (_activeNameKey ? localStorage.getItem(_activeNameKey) : null);
        const isViewingTrash = (viewMode === 'setlist' && currentSetlistName === "🗑️ Κάδος");
        const activeSetlistObj = (currentSetlistName && allSetlists[currentSetlistName]) ? allSetlists[currentSetlistName] : null;

        const rawTxt = document.getElementById('searchInp') ? document.getElementById('searchInp').value : "";
        const cleanQuery = rawTxt.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/ς/g, 'σ');
        const searchTokens = cleanQuery.split(/\s+/).filter(t => t.length > 0);
        var tag = document.getElementById('tagFilter') ? document.getElementById('tagFilter').value : "";
        
        const normalizeForSearch = (str) => {
            if (!str) return "";
            let norm = String(str).normalize('NFD').replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/ς/g, 'σ');
            const mapPhonetic = {'α':'a','β':'v','γ':'g','δ':'d','ε':'e','ζ':'z','η':'i','θ':'th','ι':'i','κ':'k','λ':'l','μ':'m','ν':'n','ξ':'x','ο':'o','π':'p','ρ':'r','σ':'s','τ':'t','υ':'i','φ':'f','χ':'x','ψ':'ps','ω':'o'};
            const mapVisual = {'α':'a','β':'b','γ':'g','δ':'d','ε':'e','ζ':'z','η':'h','θ':'th','ι':'i','κ':'k','λ':'l','μ':'m','ν':'n','ξ':'x','ο':'o','π':'p','ρ':'r','σ':'s','τ':'t','υ':'y','φ':'f','χ':'ch','ψ':'ps','ω':'w'};
            let phonetic = "", visual = "";
            for(let i=0; i<norm.length; i++) {
                phonetic += mapPhonetic[norm[i]] || norm[i];
                visual += mapVisual[norm[i]] || norm[i];
            }
            return norm + " " + phonetic + " " + visual;
        };

        // Αφαιρεί inline δείκτες συγχορδιών ([Am], !G!, !G) ώστε λέξεις όπως ρ!Gόδο να βρίσκονται κανονικά
        const stripChordsForSearch = (body) => {
            if (!body) return "";
            return String(body)
                .replace(/!strum:[^\n!]*!?/gi, ' ')
                .replace(/!score\s+[^\n!]*!\//gi, ' ')
                .replace(/\[([A-G][b#]?[a-zA-Z0-9#\/+-]*|[a-g][b#]?)\]/g, ' ')
                .replace(/!([A-G][b#]?[a-zA-Z0-9#\/+-]*|[a-g][b#]?)!/g, '')
                .replace(/!([A-G][b#]?[a-zA-Z0-9#\/+-]*)(?![a-z])/g, '');
        };

        const bodySearchCache = (window._libBodySearchCache = window._libBodySearchCache || new WeakMap());
        const getBodySearchable = (s) => {
            if (!s || !s.body) return "";
            const rawBody = String(s.body);
            const cached = bodySearchCache.get(s);
            if (cached && cached.raw === rawBody) return cached.searchable;
            const cleaned = stripChordsForSearch(rawBody);
            const searchable = cleaned !== rawBody
                ? (normalizeForSearch(cleaned) + " " + normalizeForSearch(rawBody))
                : normalizeForSearch(rawBody);
            bodySearchCache.set(s, { raw: rawBody, searchable });
            return searchable;
        };

        const matchesSearch = (s) => {
            if (searchTokens.length === 0) return true;
            const titleSearchable = normalizeForSearch(s.title);
            const artistSearchable = normalizeForSearch(s.artist);
            const bodySearchable = getBodySearchable(s);
            // Η αναζήτηση κοιτά την τονικότητα που ακούει ο χρήστης, όχι την
            // αποθηκευμένη: αν έχει μεταφέρει το τραγούδι, το βρίσκει στη νέα
            // τονικότητα και ΟΧΙ πια στην παλιά.
            const effKey = (typeof getEffectiveKey === 'function') ? getEffectiveKey(s) : s.key;
            const keyNorm = effKey ? String(effKey).toLowerCase() : "";

            return searchTokens.every(token => {
                if (token.startsWith('key:')) {
                    const targetKey = token.substring(4);
                    return keyNorm === targetKey;
                }
                return titleSearchable.includes(token) || 
                       artistSearchable.includes(token) || 
                       bodySearchable.includes(token) ||
                       keyNorm === token;
            });
        };

        const matchesTag = (s) => {
            if (!tag) return true;
            let sTags = Array.isArray(s.tags) ? s.tags : (typeof s.tags === 'string' ? s.tags.split(',').map(t=>t.trim()) : []);
            if (sTags.length === 0 && s.playlists) {
                sTags = Array.isArray(s.playlists) ? s.playlists : [];
            }
            return sTags.includes(tag);
        };

        if (viewMode === 'setlist') {
            let seqCounter = 1;
            liveSetlist.forEach(id => {
                var s = library.find(x => x.id === id);
                
                // [NEW] Εξαγωγή τραγουδιών για τα Shared Setlists κατευθείαν από το αντικείμενο της λίστας
                if (!s && activeSetlistObj && activeSetlistObj.type === 'shared') {
                    s = activeSetlistObj.songs.find(x => typeof x === 'object' && x.id === id);
                }

                if (s && (!trashList.includes(s.id) || isViewingTrash)) {
                    s._originalSeq = seqCounter++;
                    if (matchesSearch(s) && matchesTag(s)) {
                        window.visiblePlaylist.push(s);
                    }
                }
            });
            // Πόσα τραγούδια έχει πραγματικά η λίστα, πριν το φίλτρο.
            window.setlistTotalCount = seqCounter - 1;
        } else {
            window.setlistTotalCount = 0;
            window.visiblePlaylist = computeLibraryEntries({
                applyFilters: true,
                excludeTrash: !isViewingTrash,
                trashList,
                matchesSearch,
                matchesTag
            });
        }

        const countEl = document.getElementById('songCount');
        if (countEl) {
            countEl.innerText = (typeof window.formatEditionSongCount === 'function')
                ? window.formatEditionSongCount(window.visiblePlaylist.length)
                : String(window.visiblePlaylist.length);
        }
        if (window.PlayedSet && typeof window.PlayedSet.paintCounters === 'function') {
            window.PlayedSet.paintCounters();
        }

        /* Το πεδίο αναζήτησης δεν φαίνεται στην καρτέλα Setlist, αλλά το
           φίλτρο εξακολουθεί να ισχύει. Χωρίς αυτή την ένδειξη ο χρήστης
           βλέπει μερική λίστα και νομίζει ότι έχασε τραγούδια — η ακριβής
           σύγχυση που αναφέρθηκε στις 05/09/2026. */
            const setlistInp = document.getElementById('setlistSearchInp');
            if (setlistInp && document.getElementById('searchInp') && setlistInp.value !== rawTxt) {
                setlistInp.value = rawTxt;
            }
            const clearSetBtn = document.getElementById('btnClearSetlistSearch');
            if (clearSetBtn) clearSetBtn.style.display = rawTxt.length > 0 ? 'inline-flex' : 'none';
            const notice = document.getElementById('setlistFilterNotice');
            if (notice) {
                const total = window.setlistTotalCount || 0;
                const shown = window.visiblePlaylist.length;
                const hiding = (viewMode === 'setlist' && (searchTokens.length > 0 || tag !== '' || (total > 0 && shown < total)));
                notice.style.display = hiding ? 'flex' : 'none';
                const txt = document.getElementById('setlistFilterText');
                if (txt && hiding) {
                    const tpl = typeof t === 'function' ? t('lbl_filter_count', '🔍 {shown} από {total}') : '🔍 {shown} από {total}';
                    txt.innerText = tpl.replace('{shown}', shown).replace('{total}', total);
                }
            }

        const contextLibEntries = (viewMode === 'setlist' && !isViewingTrash && window.setlistTotalCount === 0)
            ? computeLibraryEntries({ applyFilters: false, excludeTrash: true, trashList })
            : [];

        if (window.visiblePlaylist.length === 0 && !library.some(s => s && !s.is_deleted)) {
            const emptyLi = document.createElement('li');
            emptyLi.className = 'empty-library-card';
            const titleTxt = typeof t === 'function' ? t('empty_lib_title', 'Η βιβλιοθήκη σας είναι άδεια') : 'Η βιβλιοθήκη σας είναι άδεια';
            const newTxt = typeof t === 'function' ? t('btn_new_song', 'Νέο Τραγούδι') : 'Νέο Τραγούδι';
            const demoTxt = typeof t === 'function' ? t('btn_load_demo', 'Φόρτωση Δοκιμαστικών') : 'Φόρτωση Δοκιμαστικών';
            emptyLi.innerHTML = `<div class="empty-library-card-title">${titleTxt}</div><div class="empty-library-card-actions"><button type="button" class="mbtn mbtn-primary" onclick="if(typeof createNewSong==='function') createNewSong()"><i class="fas fa-plus"></i> ${newTxt}</button><button type="button" class="mbtn mbtn-secondary" onclick="if(typeof loadSampleSongs==='function') loadSampleSongs()">${demoTxt}</button></div>`;
            list.appendChild(emptyLi);
        }

        if (viewMode === 'setlist' && !isViewingTrash && window.setlistTotalCount === 0 && contextLibEntries.length > 0) {
            const isSoloEd = (typeof window.currentEdition === 'function' ? window.currentEdition() === 'solo' : window.MNOTES_EDITION === 'solo');
            const isBandCtx = !isSoloEd && typeof currentGroupId !== 'undefined' && currentGroupId !== 'personal';
            const canEditBandList = (typeof roleCan === 'function')
                ? (roleCan('EDIT_BAND_SETLIST') && !roleCan('RESTRICTED_TO_READING'))
                : true;
            const listLocked = (typeof isSetlistLocked !== 'undefined' && !!isSetlistLocked) || !!window.isBandLocked;
            const canEditList = isBandCtx ? (canEditBandList && !listLocked) : !listLocked;

            const emptySetlistLi = document.createElement('li');
            emptySetlistLi.className = 'empty-setlist-card';
            const sTitleTxt = typeof t === 'function' ? t('msg_setlist_empty_title', 'Η λίστα είναι άδεια') : 'Η λίστα είναι άδεια';
            let cardHtml = `
                <i class="fas fa-list-ul empty-setlist-card-icon" aria-hidden="true"></i>
                <div class="empty-setlist-card-title">${sTitleTxt}</div>
            `;
            if (canEditList) {
                const sHintTxt = typeof t === 'function' ? t('msg_setlist_empty_hint', 'Πρόσθεσε τραγούδια από τη Βιβλιοθήκη: πάτησε τον κύκλο (○) δίπλα σε κάθε τραγούδι.') : 'Πρόσθεσε τραγούδια από τη Βιβλιοθήκη: πάτησε τον κύκλο (○) δίπλα σε κάθε τραγούδι.';
                const sBtnTxt = typeof t === 'function' ? t('btn_open_library', 'Άνοιγμα Βιβλιοθήκης') : 'Άνοιγμα Βιβλιοθήκης';
                cardHtml += `
                    <div class="empty-setlist-card-hint">${sHintTxt}</div>
                    <button type="button" class="mbtn mbtn-primary" onclick="if(typeof openLibraryFromEmptySetlist==='function') openLibraryFromEmptySetlist()">${sBtnTxt}</button>
                `;
            }
            emptySetlistLi.innerHTML = cardHtml;
            list.appendChild(emptySetlistLi);
        }

        if (window.visiblePlaylist.length === 0 && (rawTxt.trim() !== '' || tag !== '') && library.some(s => s && !s.is_deleted) && (viewMode !== 'setlist' || (window.setlistTotalCount || 0) > 0)) {
            const filterLi = document.createElement('li');
            filterLi.className = 'empty-filter-notice';
            filterLi.style.cssText = 'list-style:none; padding:18px 12px; text-align:center; color:var(--text-muted);';
            const filterMsg = typeof t === 'function' ? t('msg_no_songs_filter', 'Κανένα τραγούδι με αυτό το φίλτρο') : 'Κανένα τραγούδι με αυτό το φίλτρο';
            const clearLbl = typeof t === 'function' ? t('btn_clear_filter', 'Καθαρισμός φίλτρου') : 'Καθαρισμός φίλτρου';
            filterLi.innerHTML = `<div style="margin-bottom:10px; font-size:0.9rem;">${filterMsg}</div><button type="button" class="modal-btn accent" style="padding:6px 12px; font-size:0.85rem;" onclick="if(typeof clearLibraryFilters==='function') clearLibraryFilters()"><i class="fas fa-times"></i> ${clearLbl}</button>`;
            list.appendChild(filterLi);
        }

        window.visiblePlaylist.forEach(s => {
            var li = document.createElement('li');
            
            let originClass = '';
            if (s.is_proposal) {
                originClass = 'proposal-item'; 
            } else if (s.group_id) {
                originClass = 'band-cloud';    
            } else {
                originClass = 'personal-cloud'; 
            }

            let isNew = (typeof lastImportedIds !== 'undefined' && lastImportedIds.has(s.id));
            let isPlayed = (window.PlayedSet && window.PlayedSet.has(s.id));
            let itemClass = `song-item ${currentSongId === s.id ? 'active' : ''} ${originClass} ${isNew ? 'new-import' : ''} ${isPlayed ? 'song-played' : ''}`;
            
            li.className = itemClass;
            li.setAttribute('data-id', s.id);

            // 🖍️ Long-press (500ms) ΜΟΝΟ στον τίτλο (.song-title) για άμεσο μαρκάρισμα χωρίς άνοιγμα του τραγουδιού
            let pressTimer = null;
            let startX = 0, startY = 0;

            const cancelLongPress = () => {
                if (pressTimer) {
                    clearTimeout(pressTimer);
                    pressTimer = null;
                }
            };

            const startLongPress = (clientX, clientY) => {
                cancelLongPress();
                startX = clientX;
                startY = clientY;
                pressTimer = setTimeout(() => {
                    pressTimer = null;
                    li.dataset.longPressTriggered = '1';
                    if (window.PlayedSet) {
                        window.PlayedSet.toggle(s.id);
                        if (navigator.vibrate) {
                            try { navigator.vibrate(40); } catch (_) {}
                        }
                    }
                }, 500);
            };

            const isTitleTarget = (target) => {
                if (!target || typeof target.closest !== 'function') return false;
                if (target.closest('.song-handle, .song-action, .song-key-badge, button')) return false;
                return !!target.closest('.song-title');
            };

            li.addEventListener('contextmenu', (e) => {
                if (isTitleTarget(e.target)) e.preventDefault();
            });

            li.addEventListener('touchstart', (e) => {
                if (!isTitleTarget(e.target)) return;
                if (e.touches && e.touches.length === 1) {
                    startLongPress(e.touches[0].clientX, e.touches[0].clientY);
                }
            }, { passive: true });

            li.addEventListener('touchmove', (e) => {
                if (pressTimer && e.touches && e.touches.length === 1) {
                    const dx = Math.abs(e.touches[0].clientX - startX);
                    const dy = Math.abs(e.touches[0].clientY - startY);
                    if (dx > 10 || dy > 10) {
                        cancelLongPress();
                    }
                }
            }, { passive: true });

            li.addEventListener('touchend', cancelLongPress, { passive: true });
            li.addEventListener('touchcancel', cancelLongPress, { passive: true });

            li.addEventListener('mousedown', (e) => {
                if (e.button === 0) {
                    if (!isTitleTarget(e.target)) return;
                    startLongPress(e.clientX, e.clientY);
                }
            });
            li.addEventListener('mousemove', (e) => {
                if (pressTimer) {
                    const dx = Math.abs(e.clientX - startX);
                    const dy = Math.abs(e.clientY - startY);
                    if (dx > 10 || dy > 10) {
                        cancelLongPress();
                    }
                }
            });
            li.addEventListener('mouseup', cancelLongPress);
            li.addEventListener('mouseleave', cancelLongPress);

            li.onclick = (e) => {
                if (li.dataset.longPressTriggered === '1') {
                    delete li.dataset.longPressTriggered;
                    return;
                }
                if(e.target.classList.contains('song-action') || e.target.classList.contains('song-key-badge')) return;
                
                const isEditorOpen = document.getElementById('view-editor')?.classList.contains('active-view');
                if (isEditorOpen && currentSongId !== s.id) {
                    if (typeof exitEditor === 'function') exitEditor({ keepDraft: true });
                }

                // 🔖 Αν είναι αποθηκευμένη επιλεγμένη έκδοση γι'αυτό το τραγούδι, φόρτωσέ την
                let targetId = s.id;
                if (typeof window.getVersionGroup === 'function') {
                    const group = window.getVersionGroup(s.id);
                    if (group.length > 1) {
                        const masterId = group[0].id;
                        const activeVersions = JSON.parse(localStorage.getItem('mnotes_active_version') || '{}');
                        const rememberedId = activeVersions[masterId];
                        if (rememberedId && library.find(x => x.id === rememberedId)) {
                            targetId = rememberedId;
                        }
                    }
                }

                if (typeof loadSong === 'function') loadSong(targetId);
                                    
                if(isMobileView()) {
                    
                    const rightDrawer = document.getElementById('rightDrawer');
                    if(rightDrawer && rightDrawer.classList.contains('open') && typeof toggleRightDrawer === 'function') {
                        toggleRightDrawer();
                    }
                }
            };

            // 🔖 [V2.1.7] Εύρεση της ΕΝΕΡΓΗΣ έκδοσης για την εμφάνιση (για το αστεράκι και την τονικότητα)
            let activeVersionId = s.id;
            if (typeof window.getVersionGroup === 'function') {
                const group = window.getVersionGroup(s.id);
                if (group.length > 1) {
                    const masterId = group[0].id;
                    const activeVersions = JSON.parse(localStorage.getItem('mnotes_active_version') || '{}');
                    const rememberedId = activeVersions[masterId];
                    if (rememberedId) activeVersionId = rememberedId;
                }
            }
            const activeSongObj = library.find(x => x.id === activeVersionId) || s;
            const isActiveMaster = (!activeSongObj.parent_id && !activeSongObj.is_clone);
            const totalVersions = s._versionCount || (typeof window.getVersionGroup === 'function' ? window.getVersionGroup(s.id).length : 1);

            var displayTitle = s.title;
            let seqNumBadge = "";
            if (viewMode === 'setlist' && s._originalSeq) {
                seqNumBadge = `<span class="song-seq-num">${s._originalSeq}</span>`;
            }

            if (isActiveMaster && totalVersions > 1) {
                displayTitle = `<span style="color:var(--accent); margin-right:5px; font-weight:bold;">★</span>` + displayTitle;
            }

            if (s._versionCount > 1) {
                displayTitle += ` <span class="version-count-badge">+${s._versionCount - 1}</span>`;
            }

            // 🔖 Η τονικότητα που ακούει ο χρήστης — για ΚΑΘΕ τραγούδι, όχι μόνο
            // για το ανοιχτό. Παλιότερα η μεταφορά φαινόταν μόνο στο τρέχον, οπότε
            // μόλις άλλαζες τραγούδι η λίστα ξαναέδειχνε την παλιά τονικότητα.
            var displayKey = (typeof getEffectiveKey === 'function')
                ? (getEffectiveKey(activeSongObj) || "-")
                : (activeSongObj.key || "-");

            var actionIcon = "far fa-circle";
            if (viewMode === 'setlist') {
                actionIcon = "fas fa-minus-circle"; 
            } else if (liveSetlist.includes(s.id)) {
                actionIcon = "fas fa-check-circle in-setlist"; 
            }

            let badgesHTML = '';

            if (!String(s.id).includes('demo')) {
                 if (s.group_id || (typeof canUserPerform === 'function' && canUserPerform('CLOUD_SYNC'))) {
                      badgesHTML += `<i class="fas fa-cloud badge-cloud" title="${t('title_in_cloud')}" style="margin-left:8px; font-size:0.75rem; opacity:0.4;"></i>`;
                 }
            }
            if (s.personal_transpose && s.personal_transpose !== 0) {
                badgesHTML += `<i class="fas fa-music" title="${t('title_changed_key')}" style="margin-left:8px; font-size:0.75rem; color:var(--accent);"></i>`;
            }
            /* ΜΟΝΟ πραγματικοί κλώνοι. Το parent_id εδώ έπιανε και τα μεταφερμένα
               τραγούδια της μπάντας που είναι masters. (11/09/2026) */
            if (s.is_clone && typeof currentGroupId !== 'undefined' && currentGroupId !== 'personal') {
                badgesHTML += `<i class="fas fa-user-edit" title="${t('title_personal_clone')}" style="margin-left:8px; font-size:0.75rem; color:#ff4444;"></i>`;
            }
            if (s._diverged_bands && s._diverged_bands.length > 0) {
                const bandCount = s._diverged_bands.length;
                const tipText = bandCount === 1
                    ? t('title_diverged_one', 'Αποκλίνει από τη μπάντα — η έκδοσή σας διαφέρει')
                    : t('title_diverged_many', `Αποκλίνει από ${bandCount} μπάντες`);
                badgesHTML += `<span class="badge-diverged" title="${tipText}">⚠️${bandCount > 1 ? ' ' + bandCount : ''}</span>`;
            }

            if (s._versionCount && s._versionCount > 1) {
                badgesHTML += `<span title="${s._versionCount} ${t('lbl_versions', 'εκδόσεις')}" style="margin-left:8px; font-size:0.65rem; background: var(--accent); color: white; padding: 1px 4px; border-radius: 4px; display: inline-flex; align-items:center; gap:3px;">
                    <i class="fas fa-layers"></i>${s._versionCount}
                </span>`;
            }

            const isSetlistFiltered = (viewMode === 'setlist') && (searchTokens.length > 0 || Boolean(tag));
            const playedDot = isPlayed ? '<span class="played-dot" aria-hidden="true">✓</span>' : '';
            const reorderDisabled = Boolean(isSetlistLocked || isSetlistFiltered);
            const handleTitle = isSetlistFiltered
                ? ` title="${t('ttl_clear_search_reorder', 'Καθάρισε την αναζήτηση για αλλαγή σειράς')}"`
                : '';
            const setlistHandle = viewMode === 'setlist'
                ? `<span class="song-handle${isSetlistFiltered ? ' is-filter-disabled' : ''}"${handleTitle} aria-hidden="${reorderDisabled ? 'true' : 'false'}">⠿</span>`
                : '';

            li.innerHTML = `
                <i class="${actionIcon} song-action" onclick="toggleSetlistSong(event, '${s.id}')"></i>
                <div class="song-info">
                    <div class="song-title" style="display:flex; align-items:center; gap:4px;">
                         ${playedDot}<span style="flex-grow:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${seqNumBadge}${displayTitle}</span>
                         <span style="white-space:nowrap;">${badgesHTML}</span>${setlistHandle}
                    </div>
                    <div class="song-meta-row">
                        <span class="song-artist">${s.artist || "-"}</span>
                        <span class="song-key-badge" onclick="filterByKey(event, '${displayKey}')">${displayKey}</span>
                    </div>
                </div>
            `;
            list.appendChild(li);  
        });

        if (window.sortableInstance) window.sortableInstance.destroy();
        const isSetlistFilteredGlobal = (viewMode === 'setlist') && (searchTokens.length > 0 || Boolean(tag));
        if(typeof Sortable !== 'undefined') {
            const isBandViewer = (typeof currentGroupId !== 'undefined' && currentGroupId !== 'personal' && !roleCan('REORDER_BAND_SETLIST'));
            window.sortableInstance = new Sortable(list, {
                animation: 150,
                handle: '.song-handle', 
                delay: 200,
                delayOnTouchOnly: true,
                disabled: (viewMode !== 'setlist' || isSetlistLocked || isBandViewer || isSetlistFilteredGlobal), 
                onEnd: function (evt) {
                    if (viewMode !== 'setlist' || isSetlistFilteredGlobal) {
                        libraryMod.renderSidebar();
                        return;
                    }

                    const items = list.querySelectorAll('.song-item');
                    const newOrder = Array.from(items).map(item => item.getAttribute('data-id'));

                    /* Το DOM περιέχει ΜΟΝΟ τα ορατά. Κρύβονται όσα κόβει το
                       φίλτρο, όσα είναι στον κάδο, και όσα δεν έχουν
                       συγχρονιστεί ακόμα. Το παλιό
                       `liveSetlist.splice(0, liveSetlist.length, ...newOrder)`
                       τα έσβηνε όλα αυτά μόνιμα, και στο Supabase.
                       Τώρα μετακινούνται μόνο τα ορατά, μέσα στις θέσεις που
                       ήδη κατείχαν· τα κρυμμένα μένουν ακίνητα. (05/09/2026) */
                    const visible = new Set(newOrder);
                    const slots = [];
                    liveSetlist.forEach((id, idx) => { if (visible.has(id)) slots.push(idx); });

                    if (slots.length !== newOrder.length) {
                        // Ποτέ σιωπηλή αποτυχία.
                        console.error('[Setlist] Αναδιάταξη ακυρώθηκε — ασυμφωνία:',
                            'θέσεις', slots.length, 'ορατά', newOrder.length);
                        libraryMod.renderSidebar();
                        return;
                    }

                    slots.forEach((pos, i) => { liveSetlist[pos] = newOrder[i]; });

                    if (typeof saveSetlists === 'function') saveSetlists();
                    setTimeout(() => { libraryMod.renderSidebar(); }, 50);
                }
            });
        }

        // --- AUTO-LOAD LOGIC (Integrated decorator) ---
        setTimeout(() => {
            if (window.visiblePlaylist.length > 0) {
                const isEditing = document.getElementById('view-editor')?.classList.contains('active-view');
                const isCurrentVisible = window.visiblePlaylist.some(s => {
                    if (s.id === currentSongId) return true;
                    // 🔖 [V2.1.7] Αν είναι έκδοση, θεωρείται ορατό αν το Master του είναι στη λίστα
                    if (typeof window.getVersionGroup === 'function') {
                        const group = window.getVersionGroup(s.id);
                        return group.some(v => v.id === currentSongId);
                    }
                    return false;
                });
                
                if (!isEditing && (!currentSongId || !isCurrentVisible)) {
                    const lastSavedId = localStorage.getItem('mnotes_last_song');
                    const isLastSavedVisible = lastSavedId ? window.visiblePlaylist.find(s => s.id === lastSavedId) : null;
                    const targetId = isLastSavedVisible ? lastSavedId : window.visiblePlaylist[0].id;

                    // ⚠️ ΦΡΑΓΜΑ ΑΤΕΡΜΟΝΟΥ ΒΡΟΧΟΥ — ΜΗΝ ΤΟ ΑΦΑΙΡΕΣΕΙΣ.
                    // Η loadSong καλεί renderPlayer -> renderSidebar -> ξανά εδώ. Αν μετά τη
                    // φόρτωση το currentSongId ΕΞΑΚΟΛΟΥΘΕΙ να μη θεωρείται ορατό, ο κύκλος
                    // δεν σταματά ποτέ: παρατηρήθηκε 31/08 να τρέχει επ' άπειρον και να
                    // ξαναζωγραφίζει τους δαχτυλισμούς εκατοντάδες φορές.
                    // Δεύτερη φορά για τον ΙΔΙΟ στόχο σημαίνει ότι η φόρτωση δεν έλυσε το
                    // πρόβλημα — άρα σταματάμε και το αναφέρουμε αντί να επιμένουμε.
                    if (window.__autoLoadLastTarget === targetId) {
                        if (!window.__autoLoadLoopReported) {
                            window.__autoLoadLoopReported = true;
                            const cs = library.find(x => x.id === currentSongId);
                            const grp = (typeof window.getVersionGroup === 'function')
                                ? window.getVersionGroup(currentSongId).map(v => v.id) : [];
                            console.warn(
                                '⚠️ [Auto-Load] ΒΡΟΧΟΣ — σταμάτησε.' +
                                '\n  στόχος:        ' + targetId +
                                '\n  currentSongId: ' + currentSongId +
                                '\n  στη library:   ' + !!cs +
                                '\n  is_clone:      ' + (cs ? cs.is_clone : '—') +
                                '\n  parent_id:     ' + (cs ? cs.parent_id : '—') +
                                '\n  context:       ' + (typeof currentGroupId !== 'undefined' ? currentGroupId : '—') +
                                '\n  αντιπρόσωποι:  ' + window.visiblePlaylist.length +
                                '\n  ομάδα εκδόσεων:' + JSON.stringify(grp)
                            );
                        }
                        return;
                    }
                    window.__autoLoadLastTarget = targetId;

                    console.log("🛡️ [Auto-Load] Αναγκαστική φόρτωση τραγουδιού στη σκηνή.");
                    if (typeof loadSong === 'function') loadSong(targetId, false, true);
                } else {
                    const curIdForStage = (typeof currentSongId !== 'undefined' && currentSongId) ? currentSongId : window.currentSongId;
                    const curSongForStage = curIdForStage ? findPlayableSongById(curIdForStage, trashList) : null;
                    if (!isEditing && !hasRenderedStageContent(curSongForStage)) {
                        libraryMod.ensureStageNotEmpty();
                    } else {
                        // Όλα καλά — καθαρίζουμε το φράγμα ώστε να ξαναλειτουργήσει η
                        // αυτόματη φόρτωση αργότερα, αν χρειαστεί πραγματικά.
                        window.__autoLoadLastTarget = null;
                    }
                }
            } else {
                libraryMod.ensureStageNotEmpty();
            }
        }, 200);

        setTimeout(() => {
            const activeItem = list.querySelector('.song-item.active');
            if (activeItem) {
                activeItem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
        }, 100); 
    };

    window.clearLibraryFilters = function() {
        const sInp = document.getElementById('searchInp');
        const tSel = document.getElementById('tagFilter');
        if (sInp) sInp.value = '';
        if (tSel) tSel.value = '';
        if (typeof applyFilters === 'function') applyFilters();
    };

    libraryMod.saveData = function() {
        if (Array.isArray(library)) {
            const isPersonal = typeof currentGroupId !== 'undefined' ? currentGroupId === 'personal' : true;
            const storageKey = isPersonal ? 'mnotes_data' : 'mnotes_band_' + currentGroupId;
            const dataToSave = isPersonal ? library : library.filter(s => s.group_id === currentGroupId);
            localStorage.setItem(storageKey, JSON.stringify(dataToSave));
            console.log(`💾 LocalStorage (${storageKey}) Updated. Songs count:`, dataToSave.length);
        }
    };

    libraryMod.filterByTag = function(e, tag) { 
        e.stopPropagation(); 
        const tagSelect = document.getElementById('tagFilter'); 
        if(tagSelect) { 
            tagSelect.value = tag; 
            if (typeof switchSidebarTab === 'function') switchSidebarTab('library');
            if (typeof applyFilters === 'function') applyFilters(); 
            showToast(t('msg_filter_tag') + tag); 
            if (isMobileView() && typeof switchDrawerTab === 'function') {
                switchDrawerTab('library');
            }
        }
    };

    libraryMod.filterByKey = function(e, key) { 
        e.stopPropagation(); 
        var inp = document.getElementById('searchInp'); 
        if(inp) { 
            inp.value = 'key:' + key; 
            if (typeof applyFilters === 'function') applyFilters(); 
            showToast(t('msg_filter_key') + key); 
        } 
    };

    libraryMod.splitBody = function(body) {
        if (!body) return { fixed: "", scroll: "" };
        
        // 🚀 [V2.1.8] Ephemeral split view override check
        let disableSplit = typeof userSettings !== 'undefined' ? userSettings.disableSplit : false;
        if (window.songSplitOverride === 'force_single') {
            disableSplit = true;
        } else if (window.songSplitOverride === 'force_split') {
            disableSplit = false;
        }

        if (disableSplit) return { fixed: "", scroll: body }; 
        
        const stanzas = body.split(/\n\s*\n/);
        let splitIndex = -1;
        for (let i = 0; i < stanzas.length; i++) {
            if (stanzas[i].includes('[') || stanzas[i].includes('!')) splitIndex = i;
        }

        if (splitIndex === -1 || splitIndex === stanzas.length - 1) return { fixed: "", scroll: body };

        // Ensure that if splitIndex falls inside an unclosed section, extend it to the closing tag
        let openChorus = false;
        let openTab = false;
        for (let i = 0; i <= splitIndex; i++) {
            if (/!(?:cho|soc)\b!?|\{(?:soc|start_of_chorus)\}/i.test(stanzas[i])) openChorus = true;
            if (/!\/|!(?:eoc)\b!?|\{(?:eoc|end_of_chorus)\}/i.test(stanzas[i])) openChorus = false;
            if (/!(?:tab|sot)\b!?|\{(?:sot|start_of_tab)\}/i.test(stanzas[i])) openTab = true;
            if (/!\/|!(?:eot)\b!?|\{(?:eot|end_of_tab)\}/i.test(stanzas[i])) openTab = false;
        }
        if (openChorus || openTab) {
            for (let i = splitIndex + 1; i < stanzas.length; i++) {
                if (openChorus && (/!\/|!(?:eoc)\b!?|\{(?:eoc|end_of_chorus)\}/i.test(stanzas[i]))) {
                    openChorus = false;
                    splitIndex = i;
                }
                if (openTab && (/!\/|!(?:eot)\b!?|\{(?:eot|end_of_tab)\}/i.test(stanzas[i]))) {
                    openTab = false;
                    splitIndex = i;
                }
                if (!openChorus && !openTab) break;
            }
        }
        
        const fixedPart = stanzas.slice(0, splitIndex + 1).join('\n\n');
        const scrollPart = stanzas.slice(splitIndex + 1).join('\n\n');
        return { fixed: fixedPart.trim(), scroll: scrollPart.trim() };
    };

    libraryMod.refreshHeader = function() {
        const titleEl = document.getElementById('mainAppTitle'); 
        if (!titleEl) return;

        // Μην αντικαθιστάς τον τίτλο τραγουδιού με το γενικό header όταν υπάρχει αποδοσμένο τραγούδι στη Σκηνή
        const headerContainer = document.querySelector('.player-header-container');
        const hasSongHeader = !!(headerContainer && headerContainer.querySelector('.player-header'));
        const curId = (typeof currentSongId !== 'undefined' && currentSongId) ? currentSongId : window.currentSongId;
        if (hasSongHeader && curId) return;

        if (currentGroupId === 'personal') {
            titleEl.innerText = t('lbl_my_songs');
            titleEl.style.color = "var(--accent)"; 
        } else {
            const group = (typeof myGroups !== 'undefined') ? myGroups.find(g => g.group_id === currentGroupId) : null;
            titleEl.innerText = group?.groups?.name || t('lbl_band_workspace');
            titleEl.style.color = "#ff9800"; 
        }
    };

    libraryMod.toEditor = function() { if (typeof switchToEditor === 'function') switchToEditor(); };
    
    libraryMod.toViewer = function(shouldLoad = true, opts) { 
        const discardDraft = !!(opts && opts.discardDraft);
        if (typeof exitEditor === 'function') exitEditor({ keepDraft: !discardDraft }); 
        if (isMobileView()) {
            document.querySelectorAll('#rightDrawer .acc-group').forEach(grp => {
                grp.classList.toggle('is-current-view', grp.dataset.sec === 'stage');
            });
        }
    };

    libraryMod.switchDrawerTab = function(tabName) {
        if (!isMobileView()) return;
        
        if (tabName === 'stage') {
            libraryMod.ensureStageNotEmpty();
        }
        
        if (typeof switchMobileTab === 'function') switchMobileTab(tabName);
        if (typeof window.syncDrawerAccordionToCurrentView === 'function') {
            window.syncDrawerAccordionToCurrentView(tabName);
        }
        if (typeof toggleRightDrawer === 'function') toggleRightDrawer(false);
    };

    // --- Aliases ---
    window.ensureStageNotEmpty = libraryMod.ensureStageNotEmpty;
    window.openLibraryFromEmptySetlist = libraryMod.openLibraryFromEmptySetlist;
    window.renderSidebar = libraryMod.renderSidebar;
    window.saveData = libraryMod.saveData;
    window.filterByTag = libraryMod.filterByTag;
    window.filterByKey = libraryMod.filterByKey;
    window.splitSongBody = libraryMod.splitBody;
    window.refreshHeaderUI = libraryMod.refreshHeader;
    window.toEditor = libraryMod.toEditor;
    window.toViewer = libraryMod.toViewer;
    window.switchDrawerTab = libraryMod.switchDrawerTab;

    window.toggleClearSearchBtn = function () {
        const inp = document.getElementById('searchInp');
        const btn = document.getElementById('btnClearSearch');
        const sBtn = document.getElementById('btnClearSetlistSearch');
        const hasVal = !!(inp && inp.value.length > 0);
        if (btn) btn.style.display = hasVal ? 'inline-flex' : 'none';
        if (sBtn) sBtn.style.display = hasVal ? 'inline-flex' : 'none';
    };

    window.clearSearchInput = function () {
        const inp = document.getElementById('searchInp');
        if (inp) inp.value = '';
        const sInp = document.getElementById('setlistSearchInp');
        if (sInp) sInp.value = '';
        window.toggleClearSearchBtn();
        if (typeof applyFilters === 'function') applyFilters();
    };

    window.toggleSetlistSearch = function (forceOpen) {
        const row = document.getElementById('setlistSearchRow');
        const btn = document.getElementById('btnToggleSetlistSearch');
        const sInp = document.getElementById('setlistSearchInp');
        const lInp = document.getElementById('searchInp');
        if (!row) return;
        const willOpen = typeof forceOpen === 'boolean' ? forceOpen : !row.classList.contains('is-open');
        row.classList.toggle('is-open', willOpen);
        row.style.display = willOpen ? 'flex' : 'none';
        if (btn) {
            btn.classList.toggle('is-open', willOpen);
            btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
        }
        if (willOpen && sInp) {
            if (lInp && sInp.value !== lInp.value) sInp.value = lInp.value;
            window.toggleClearSearchBtn();
            setTimeout(() => { try { sInp.focus(); } catch (_) {} }, 20);
        }
    };

    window.onSetlistSearchInput = function (val) {
        const lInp = document.getElementById('searchInp');
        if (lInp && lInp.value !== val) lInp.value = val;
        window.toggleClearSearchBtn();
        if (typeof applyFilters === 'function') applyFilters();
    };

    /* Καθαρίζει ΚΑΘΕ φίλτρο και ξαναζωγραφίζει. Καλείται από το ✕ της
       ένδειξης, που είναι ο μόνος τρόπος να ξεμπλοκάρει ο χρήστης όσο τα
       χειριστήρια είναι κρυμμένα στην καρτέλα Setlist. (05/09/2026) */
    window.clearSetlistFilter = function () {
        const inp = document.getElementById('searchInp');
        if (inp) inp.value = '';
        const sInp = document.getElementById('setlistSearchInp');
        if (sInp) sInp.value = '';
        window.toggleClearSearchBtn();
        const tag = document.getElementById('tagFilter');
        if (tag) tag.value = '';
        if (typeof applyFilters === 'function') applyFilters();
    };

})(window.mNotes.ui.library);
