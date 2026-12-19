/**
 * mNotes Setlist Manager Module
 */

window.mNotes = window.mNotes || {};
window.mNotes.logic = window.mNotes.logic || {};
window.mNotes.logic.setlists = window.mNotes.logic.setlists || {};
window.mNotes.ui = window.mNotes.ui || {};
window.mNotes.ui.setlists = window.mNotes.ui.setlists || {};

(function(logic, ui) {

    // --- LOGIC SECTION ---

    logic.getStorageKeyForScope = function(scope) {
        return (!scope || scope === 'personal') ? 'mnotes_personal_setlists' : `mnotes_band_setlists_${scope}`;
    };

    logic.getStorageKey = function() {
        return logic.getStorageKeyForScope(currentGroupId);
    };

    logic.getDirtyKey = function(scope) {
        const s = scope || currentGroupId || 'personal';
        return `mnotes_setlists_dirty_${s}`;
    };

    logic.readDirtyMap = function(scope) {
        try {
            const raw = localStorage.getItem(logic.getDirtyKey(scope));
            const parsed = raw ? JSON.parse(raw) : {};
            return (parsed && typeof parsed === 'object') ? parsed : {};
        } catch (_) {
            return {};
        }
    };

    logic.writeDirtyMap = function(map, scope) {
        try {
            const key = logic.getDirtyKey(scope);
            if (!map || Object.keys(map).length === 0) {
                localStorage.removeItem(key);
            } else {
                const json = JSON.stringify(map);
                if (typeof safeSetLocal === 'function') safeSetLocal(key, json);
                else localStorage.setItem(key, json);
            }
        } catch (_) {}
    };

    logic.markDirty = function(name, action, scope) {
        if (!name) return;
        const s = scope || currentGroupId || 'personal';
        const map = logic.readDirtyMap(s);
        map[name] = { action: action === 'delete' ? 'delete' : 'upsert', ts: Date.now() };
        logic.writeDirtyMap(map, s);
    };

    logic.mergeSetlistsByDirty = function(cloudSetlists, localSetlists, dirtyMap) {
        const merged = (cloudSetlists && typeof cloudSetlists === 'object')
            ? JSON.parse(JSON.stringify(cloudSetlists))
            : {};
        const localObj = (localSetlists && typeof localSetlists === 'object') ? localSetlists : {};
        const dirty = (dirtyMap && typeof dirtyMap === 'object') ? dirtyMap : {};
        Object.keys(dirty).forEach(listName => {
            const meta = dirty[listName];
            if (!meta) return;
            const act = typeof meta === 'object' ? meta.action : 'upsert';
            if (act === 'delete') {
                delete merged[listName];
            } else if (Object.prototype.hasOwnProperty.call(localObj, listName)) {
                merged[listName] = JSON.parse(JSON.stringify(localObj[listName]));
            }
        });
        return merged;
    };

    logic.hasPendingSyncForScope = function(scope) {
        const s = scope || currentGroupId || 'personal';
        if (Object.keys(logic.readDirtyMap(s)).length > 0) return true;
        try {
            const q = JSON.parse(localStorage.getItem('mnotes_sync_queue') || '[]');
            return Array.isArray(q) && q.some(it => it && it.type === 'SAVE_SETLISTS' && it.data && String(it.data.scope) === String(s));
        } catch (_) {
            return false;
        }
    };

    logic.syncToCloudForScope = async function(scope, dirtyOverride) {
        const s = scope || currentGroupId || 'personal';
        if (typeof currentUser === 'undefined' || !currentUser || !navigator.onLine) {
            return { ok: false, offline: true };
        }
        const isPersonal = (s === 'personal');
        if (!isPersonal && (typeof roleCan !== 'function' || !roleCan('UPDATE_BAND_SETLIST'))) {
            return { ok: true, skipped: true };
        }
        const localKey = logic.getStorageKeyForScope(s);
        let localObj = {};
        try {
            localObj = (s === currentGroupId && typeof allSetlists === 'object' && allSetlists)
                ? allSetlists
                : (JSON.parse(localStorage.getItem(localKey) || '{}') || {});
        } catch (_) { localObj = {}; }

        const storedDirty = logic.readDirtyMap(s);
        const dirty = Object.assign({}, storedDirty, (dirtyOverride && typeof dirtyOverride === 'object') ? dirtyOverride : {});
        const dirtySnapshotTs = {};
        Object.keys(dirty).forEach(k => {
            dirtySnapshotTs[k] = (dirty[k] && typeof dirty[k] === 'object') ? (dirty[k].ts || 0) : 0;
        });

        let cloudObj = {};
        if (isPersonal) {
            const { data, error: selErr } = await supabaseClient.from('profiles').select('setlists').eq('id', currentUser.id).maybeSingle();
            if (selErr) throw selErr;
            cloudObj = (data && data.setlists && typeof data.setlists === 'object') ? data.setlists : {};
        } else {
            const { data, error: selErr } = await supabaseClient.from('groups').select('setlists').eq('id', s).maybeSingle();
            if (selErr) throw selErr;
            cloudObj = (data && data.setlists && typeof data.setlists === 'object') ? data.setlists : {};
        }

        const merged = Object.keys(dirty).length > 0
            ? logic.mergeSetlistsByDirty(cloudObj, localObj, dirty)
            : JSON.parse(JSON.stringify(localObj));

        if (!isPersonal && !merged["🗑️ Κάδος"]) {
            merged["🗑️ Κάδος"] = { type: 'local', songs: [] };
        }

        if (isPersonal) {
            const { error: updErr } = await supabaseClient.from('profiles').update({ setlists: merged }).eq('id', currentUser.id);
            if (updErr) throw updErr;
        } else {
            const { error: updErr } = await supabaseClient.from('groups').update({ setlists: merged }).eq('id', s);
            if (updErr) throw updErr;
        }

        // Clear only dirty entries that weren't modified again during the async write
        const afterDirty = logic.readDirtyMap(s);
        Object.keys(dirtySnapshotTs).forEach(k => {
            const curTs = (afterDirty[k] && typeof afterDirty[k] === 'object') ? (afterDirty[k].ts || 0) : 0;
            if (curTs <= dirtySnapshotTs[k]) delete afterDirty[k];
        });
        logic.writeDirtyMap(afterDirty, s);

        if (typeof safeSetLocal === 'function') safeSetLocal(localKey, JSON.stringify(merged));
        else localStorage.setItem(localKey, JSON.stringify(merged));
        if (s === currentGroupId && typeof allSetlists === 'object') {
            allSetlists = merged;
        }
        return { ok: true, merged };
    };

    logic.getActiveNameKey = function() {
        return currentGroupId === 'personal' ? 'mnotes_active_personal_setlist' : `mnotes_active_band_setlist_${currentGroupId}`;
    };

    logic.getActiveName = function() {
        const key = logic.getActiveNameKey();
        const raw = key ? localStorage.getItem(key) : null;
        if (typeof raw !== 'string' || !raw.trim() || raw === 'null' || raw === 'undefined') return null;
        if (typeof allSetlists !== 'object' || allSetlists === null || !Object.prototype.hasOwnProperty.call(allSetlists, raw)) return null;
        return raw;
    };

    logic.init = async function() {
        console.log(`[SETLISTS] Αρχικοποίηση λιστών για context: ${currentGroupId}`);
        const storageKey = logic.getStorageKey();
        
        allSetlists = JSON.parse(localStorage.getItem(storageKey)) || {};
        
        if (typeof currentUser !== 'undefined' && currentUser && navigator.onLine) {
            try {
                // Α4: Αν υπάρχουν εκκρεμείς τοπικές αλλαγές λιστών, ανέβασε πρώτα (merge με το cloud)
                // ώστε να μη σβηστούν ποτέ οι τοπικές αλλαγές.
                if (logic.hasPendingSyncForScope(currentGroupId)) {
                    const syncRes = await logic.syncToCloudForScope(currentGroupId);
                    if (syncRes && syncRes.ok && syncRes.merged) {
                        allSetlists = syncRes.merged;
                    }
                } else if (currentGroupId === 'personal') {
                    const { data } = await supabaseClient.from('profiles').select('setlists').eq('id', currentUser.id).maybeSingle();
                    if (data && data.setlists) {
                        let hasChanges = false;
                        const now = new Date();
                        for (const listName in data.setlists) {
                            const list = data.setlists[listName];
                            if (list.type === 'shared' && list.expires_at) {
                                if (new Date(list.expires_at) <= now) {
                                    delete data.setlists[listName];
                                    hasChanges = true;
                                    console.log(`[SETLISTS] Η shared λίστα ${listName} έληξε και διαγράφηκε.`);
                                }
                            }
                        }
                        allSetlists = data.setlists;
                        safeSetLocal(storageKey, JSON.stringify(allSetlists));
                        if (hasChanges) {
                            await supabaseClient.from('profiles').update({ setlists: allSetlists }).eq('id', currentUser.id);
                        }
                        console.log("[SETLISTS] Οι προσωπικές λίστες συγχρονίστηκαν από το Cloud.");
                    }
                } else {
                    const { data } = await supabaseClient.from('groups').select('setlists').eq('id', currentGroupId).maybeSingle();
                    if (data && data.setlists && Object.keys(data.setlists).length > 0) {
                        allSetlists = data.setlists;
                        // Διασφάλιση ότι ο Κάδος υπάρχει και είναι στη σωστή μορφή
                        if (!allSetlists["🗑️ Κάδος"]) allSetlists["🗑️ Κάδος"] = { type: 'local', songs: [] };
                        
                        safeSetLocal(storageKey, JSON.stringify(allSetlists));
                        console.log(`[SETLISTS] Οι λίστες της μπάντας (${currentGroupId}) συγχρονίστηκαν από το Cloud.`);
                        
                        // Επανεκτίμηση της ενεργής λίστας μετά το συγχρονισμό για αποφυγή του Κάδου
                        const activeNameKey = logic.getActiveNameKey();
                        let currentName = localStorage.getItem(activeNameKey);
                        if (!currentName || !allSetlists[currentName] || currentName === "🗑️ Κάδος") {
                             const keys = Object.keys(allSetlists);
                             currentName = keys.find(k => k !== "🗑️ Κάδος") || keys[0];
                             safeSetLocal(activeNameKey, currentName);
                        }
                    }
                }
            } catch (err) { 
                console.error("[SETLISTS] Σφάλμα κατά το συγχρονισμό:", err); 
            }
        }
            
        if (Object.keys(allSetlists).length === 0) { 
            allSetlists["Default Setlist"] = { type: 'local', songs: [] }; 
        }
            
        if (!window.activeGuestInvite && !allSetlists["🗑️ Κάδος"]) {
            allSetlists["🗑️ Κάδος"] = { type: 'local', songs: [] };
        }
        
        Object.keys(allSetlists).forEach(key => { 
            if (Array.isArray(allSetlists[key])) allSetlists[key] = { type: 'local', songs: allSetlists[key] }; 
        });
        
        const activeNameKey = logic.getActiveNameKey();
        var currentSetlistName = localStorage.getItem(activeNameKey);
        
        // Αν δεν υπάρχει αποθηκευμένη ή αν είναι ο Κάδος, προσπάθησε να βρεις μια άλλη
        if (!currentSetlistName || !Object.prototype.hasOwnProperty.call(allSetlists, currentSetlistName) || currentSetlistName === "🗑️ Κάδος") {
            const keys = Object.keys(allSetlists);
            currentSetlistName = keys.find(k => k !== "🗑️ Κάδος") || keys[0];
            if (currentSetlistName) safeSetLocal(activeNameKey, currentSetlistName);
        }
        
        let rawSongs = allSetlists[currentSetlistName].songs || [];
        liveSetlist = rawSongs.map(item => {
            if (typeof item === 'object' && item !== null) {
                return item.id;
            }
            return item; 
        }).filter(Boolean); 
        
        ui.updateDropdown();
    };

    logic.save = async function(activeName, opts) {
        const activeNameKey = logic.getActiveNameKey();
        var name = activeName || logic.getActiveName();
        if (name && Object.prototype.hasOwnProperty.call(allSetlists, name)) allSetlists[name].songs = liveSetlist;

        safeSetLocal(logic.getStorageKey(), JSON.stringify(allSetlists));
        if (activeName) safeSetLocal(activeNameKey, activeName);

        const canWriteCloud = typeof currentUser !== 'undefined' && currentUser &&
            (currentGroupId === 'personal' || roleCan('UPDATE_BAND_SETLIST'));
        if (!canWriteCloud) return;

        if (!(opts && opts.skipDirty) && name) {
            logic.markDirty(name, 'upsert', currentGroupId);
        }

        const dirtySnapshot = logic.readDirtyMap(currentGroupId);
        if (navigator.onLine) {
            try {
                await logic.syncToCloudForScope(currentGroupId, dirtySnapshot);
            } catch (error) {
                console.error("[SETLISTS] Cloud Setlist Update Error:", error);
                if (typeof addToSyncQueue === 'function') {
                    addToSyncQueue('SAVE_SETLISTS', { scope: currentGroupId, dirty: dirtySnapshot });
                }
            }
        } else if (typeof addToSyncQueue === 'function') {
            addToSyncQueue('SAVE_SETLISTS', { scope: currentGroupId, dirty: dirtySnapshot });
        }
    };

    logic.create = async function() {
        const isBandViewer = (currentGroupId !== 'personal' && !roleCan('CREATE_BAND_SETLIST'));
        if (isBandViewer) {
            showToast(t('msg_err_create_list_band'), "error");
            return;
        }

        if (currentGroupId === 'personal') {
            const customListsCount = Object.keys(allSetlists).length - 1; 
            if (typeof canUserPerform === 'function' && !canUserPerform('CREATE_SETLIST', customListsCount)) {
                if (typeof promptUpgrade === 'function') promptUpgrade(t('msg_create_multi_lists'));
                else if (window.mDialog) await window.mDialog.alert({ message: t('msg_err_max_lists'), tone: 'warning' });
                else alert(t('msg_err_max_lists'));
                return; 
            }
        }

        const rawName = window.mDialog
            ? await window.mDialog.prompt({
                title: t('btn_new_list_title', 'Νέα Λίστα'),
                message: t('msg_new_setlist_name'),
                defaultValue: '',
                okText: t('btn_save', 'Αποθήκευση')
            })
            : prompt(t('msg_new_setlist_name'));
        const name = rawName ? rawName.trim() : '';
        if (name && !allSetlists[name]) {
            allSetlists[name] = { type: 'local', songs: [] }; 
            liveSetlist = []; 
            ui.switch(name);
            logic.save(name);
            ui.updateDropdown();
        } else if (name && allSetlists[name]) {
            showToast(t('msg_err_list_exists'), 'warning');
        }
    };

    logic.rename = async function() {
        var currentSetlistName = logic.getActiveName();
        if (!currentSetlistName || currentSetlistName === "🗑️ Κάδος") {
            if (typeof showToast === 'function') showToast(t('msg_no_setlist_selected', 'Δεν υπάρχει ενεργή λίστα.'), 'error');
            return;
        }
        const rawNewName = window.mDialog
            ? await window.mDialog.prompt({
                title: t('btn_rename_title', 'Μετονομασία Λίστας'),
                message: t('msg_rename_setlist_prompt'),
                defaultValue: currentSetlistName || '',
                selectOnOpen: true,
                okText: t('btn_save', 'Αποθήκευση')
            })
            : prompt(t('msg_rename_setlist_prompt'), currentSetlistName);
        const newName = rawNewName ? rawNewName.trim() : '';
        if (newName && newName !== currentSetlistName && !allSetlists[newName]) {
            allSetlists[newName] = allSetlists[currentSetlistName]; 
            delete allSetlists[currentSetlistName];
            logic.markDirty(currentSetlistName, 'delete', currentGroupId);
            logic.markDirty(newName, 'upsert', currentGroupId);
            safeSetLocal(logic.getActiveNameKey(), newName); 
            logic.save(newName); 
            ui.updateDropdown();
        }
    };

    logic.delete = async function() {
        var currentSetlistName = logic.getActiveName();
        if (!currentSetlistName) {
            if (typeof showToast === 'function') showToast(t('msg_no_setlist_selected', 'Δεν υπάρχει ενεργή λίστα για διαγραφή.'), 'error');
            return;
        }
        if (currentSetlistName === "🗑️ Κάδος") {
            if (typeof showToast === 'function') showToast(t('msg_pick_valid_list', 'Επιλέξτε μια έγκυρη λίστα.'), 'warning');
            return;
        }
        if (Object.keys(allSetlists).length <= 1) { 
            showToast(t('msg_err_delete_last_list')); 
            return; 
        }
        const msg = t('msg_confirm_delete_list').replace('{name}', currentSetlistName);
        const confirmed = window.mDialog && typeof window.mDialog.dangerConfirm === 'function'
            ? await window.mDialog.dangerConfirm({
                title: t('btn_delete_title', 'Διαγραφή Λίστας'),
                message: msg,
                dangerText: t('btn_delete', 'Διαγραφή')
            })
            : (typeof mConfirm === 'function' ? await mConfirm(msg, true) : false);
        if (confirmed) {
            delete allSetlists[currentSetlistName]; 
            logic.markDirty(currentSetlistName, 'delete', currentGroupId);
            const keys = Object.keys(allSetlists);
            const fallbackName = keys.find(k => k !== "🗑️ Κάδος") || keys[0];
            ui.switch(fallbackName); 
            logic.save(fallbackName, { skipDirty: true }); 
            ui.updateDropdown();
        }
    };

    logic.toggleSong = function(e, id) { 
        if (e) e.stopPropagation(); 
        
        if (isSetlistLocked) {
            showToast(t('msg_setlist_locked'), "warning");
            return;
        }
        
        const isBandViewer = (currentGroupId !== 'personal' && !roleCan('EDIT_BAND_SETLIST'));
        if (isBandViewer) {
            showToast(t('msg_err_edit_list_band'), "error");
            return;
        }

        var i = liveSetlist.indexOf(id);
        if (i > -1) {
            const sel = document.getElementById('selSetlistName');
            if (sel && sel.value === '🗑️ Κάδος' && typeof window.canRestoreFromTrash === 'function' && !window.canRestoreFromTrash(id)) {
                return;
            }
            liveSetlist.splice(i, 1);
        } else {
            liveSetlist.push(id);
        }
        logic.save();
        renderSidebar();
        // Ανανεώνεται πάντα, όχι μόνο σε προβολή λίστας: το μενού ρυθμίζει και
        // την κατάσταση των κουμπιών (διαγραφή, μετονομασία, μοίρασμα) μέσω του
        // updateButtons, που πρέπει να ακολουθεί την τρέχουσα λίστα.
        ui.updateDropdown();
    };

    logic.toggleLock = function() {
        isSetlistLocked = !isSetlistLocked;
        const menuBtn = document.getElementById('btnSetlistMenu');
        
        if (isSetlistLocked) {
            if (menuBtn) menuBtn.classList.add('is-locked');
            showToast(t('msg_setlist_locked_on'));
        } else {
            if (menuBtn) menuBtn.classList.remove('is-locked');
            showToast(t('msg_setlist_locked_off'));
        }
        ui.updateButtons();
        renderSidebar();
    };

    logic.generateInvite = async function() {
        if (typeof currentUser === 'undefined' || !currentUser || window.activeGuestInvite) {
            showToast(t('msg_account_needed_to_invite', 'Πρέπει να έχετε δημιουργήσει λογαριασμό (τουλάχιστον solo_free) για να προσκαλέσετε άτομα.'), 'error');
            return;
        }

        const activeGroupId = (typeof currentGroupId !== 'undefined' && currentGroupId) ? currentGroupId : 'personal';
        if (activeGroupId === 'personal') {
            showToast(t('msg_share_requires_band', 'Η κοινοποίηση γίνεται από λίστα μπάντας — στείλε πρώτα τη λίστα στη μπάντα με ✈.'), 'warning');
            return;
        }

        const canShareBand = (typeof roleCan === 'function')
            ? (roleCan('EDIT_BAND_SETLIST') && roleCan('SHARE_SETLIST'))
            : false;
        if (!canShareBand) {
            showToast(t('msg_err_share_only_admins', 'Μόνο owner, maestro ή admin μπορεί να κοινοποιήσει λίστα της μπάντας.'), 'error');
            return;
        }

        if (!navigator.onLine) {
            showToast(t('msg_req_internet', 'Απαιτείται σύνδεση στο Internet'), 'error');
            return;
        }
        
        var currentSetlistName = logic.getActiveName();
        if (!currentSetlistName || currentSetlistName === "🗑️ Κάδος") {
            showToast(t('msg_pick_valid_list', 'Επιλέξτε μια έγκυρη λίστα.'), 'warning');
            return;
        }

        // Αυστηρά 48 ώρες για Guest Singers (Πρόσκληση Παρέας)
        let expiresAt = new Date();
        expiresAt.setHours(expiresAt.getHours() + 48);

        const btn = document.getElementById('btnSetlistMenu');
        if (btn) btn.classList.add('pulse-anim');

        try {
            const inviteData = {
                setlist_name: currentSetlistName,
                group_id: activeGroupId,
                created_by: currentUser.id,
                expires_at: expiresAt.toISOString()
            };

            const { data, error } = await supabaseClient
                .from('setlist_invites')
                .insert([inviteData])
                .select('id')
                .single();

            if (error) throw error;

            const inviteId = data.id;
            const inviteUrl = new URL('index.html?invite=' + encodeURIComponent(inviteId), window.location.href).href;
            const qrUrl = 'https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=' + encodeURIComponent(inviteUrl);

            document.getElementById('inviteSetlistName').innerText = currentSetlistName;
            document.getElementById('inviteLinkInput').value = inviteUrl;
            document.getElementById('inviteQrImage').src = qrUrl;
            document.getElementById('setlistInviteModal').style.display = 'flex';
        } catch (err) {
            console.error('Error generating invite:', err);
            const errMsg = String(err?.message || '');
            const isPermOrRls = err?.status === 403
                || String(err?.code || '') === '42501'
                || /row-level security|permission|forbidden|not authorized/i.test(errMsg);
            const msg = isPermOrRls
                ? t('msg_err_share_only_admins', 'Μόνο owner, maestro ή admin μπορεί να κοινοποιήσει λίστα της μπάντας.')
                : (t('msg_err_invite_create', 'Σφάλμα κατά τη δημιουργία πρόσκλησης') + (errMsg ? `: ${errMsg}` : ''));
            showToast(msg, 'error');
        } finally {
            if (btn) btn.classList.remove('pulse-anim');
        }
    };

    logic.navigate = function(dir) {
        if (!visiblePlaylist || visiblePlaylist.length === 0) { 
            showToast(t('msg_list_empty_toast')); 
            return; 
        }
        let currentIndex = visiblePlaylist.findIndex(s => s.id === currentSongId);
        let newIndex = currentIndex + dir;
        
        if (newIndex >= 0 && newIndex < visiblePlaylist.length) { 
            loadSong(visiblePlaylist[newIndex].id); 
        } else { 
            showToast(dir > 0 ? t('msg_list_end') : t('msg_list_start')); 
        }
    };

    // --- UI SECTION ---

    ui.updateDropdown = function() {
        const sel = document.getElementById('selSetlistName'); 
        if(!sel) return; 
        sel.innerHTML = "";
        
        var currentSetlistName = logic.getActiveName();
        Object.keys(allSetlists).forEach(name => {
            const opt = document.createElement('option'); opt.value = name;
            const isTrashEntry = (name === "🗑️ Κάδος");
            let icon = isTrashEntry ? '🗑️' : ((currentGroupId !== 'personal') ? '👥' : '📝');
            // Χωρίς πλήθος δίπλα στο όνομα. Το πλήθος υπάρχει ήδη στην κορυφή,
            // και τα δύο νούμερα μετρούσαν ΔΙΑΦΟΡΕΤΙΚΑ πράγματα: εδώ τα ωμά
            // αναγνωριστικά της λίστας, εκεί όσα τραγούδια πραγματικά
            // εμφανίζονται. Όταν η λίστα κρατούσε αναγνωριστικό τραγουδιού που
            // δεν υπάρχει πια, τα δύο διαφωνούσαν — και το «λάθος» ήταν εδώ.
            opt.innerText = isTrashEntry ? ('🗑️ ' + t('lbl_trash_name', 'Trash')) : `${icon} ${name}`;
            if(name === currentSetlistName) opt.selected = true;
            sel.appendChild(opt);
        });
        if (!currentSetlistName) sel.selectedIndex = -1;
        const activeIsTrash = (currentSetlistName === "🗑️ Κάδος");
        sel.title = activeIsTrash ? ('🗑️ ' + t('lbl_trash_name', 'Trash')) : (currentSetlistName || '');
        ui.updateButtons();

        const btnEmptyTrash = document.getElementById('btnEmptyTrash');
        const btnEmptyTrashDrawer = document.getElementById('btnEmptyTrashDrawer');
        const setlistArea = document.getElementById('setlist-controls');
        const isTrash = (viewMode === 'setlist' && currentSetlistName === "🗑️ Κάδος");
        if (btnEmptyTrash) btnEmptyTrash.style.display = isTrash ? 'inline-flex' : 'none';
        if (btnEmptyTrashDrawer) btnEmptyTrashDrawer.style.display = isTrash ? 'flex' : 'none';
        if (setlistArea) {
            if (isTrash) setlistArea.classList.add('trash-mode');
            else setlistArea.classList.remove('trash-mode');
        }
    };

    ui.getMenuItems = function() {
        const currentSetlistName = logic.getActiveName();
        const isTrash = (currentSetlistName === "🗑️ Κάδος");
        const isBand = (typeof currentGroupId !== 'undefined' && currentGroupId !== 'personal');
        const isSolo = (typeof window.currentEdition === 'function'
            ? window.currentEdition() === 'solo'
            : window.MNOTES_EDITION === 'solo');
        const canCreate = !isBand || (typeof roleCan === 'function' && roleCan('CREATE_BAND_SETLIST'));
        const canEdit = !isBand || (typeof roleCan === 'function' && roleCan('EDIT_BAND_SETLIST'));
        const canShare = isBand && (typeof roleCan === 'function'
            ? (roleCan('EDIT_BAND_SETLIST') && roleCan('SHARE_SETLIST'))
            : false);

        const items = [
            {
                id: 'new',
                icon: 'fas fa-plus',
                label: t('menu_setlist_new', 'Νέα λίστα'),
                disabled: !canCreate,
                reason: !canCreate ? t('msg_err_create_list_band', 'Δεν έχετε δικαίωμα δημιουργίας λίστας στη μπάντα.') : '',
                action: () => { if (typeof createSetlist === 'function') createSetlist(); }
            },
            {
                id: 'rename',
                icon: 'fas fa-edit',
                label: t('menu_setlist_rename', 'Μετονομασία'),
                hidden: isTrash,
                disabled: !canEdit,
                reason: !canEdit ? t('msg_err_edit_list_band', 'Δεν έχετε δικαίωμα επεξεργασίας λίστας στη μπάντα.') : '',
                action: () => { if (typeof renameSetlist === 'function') renameSetlist(); }
            },
            {
                id: 'lock',
                icon: isSetlistLocked ? 'fas fa-lock' : 'fas fa-lock-open',
                label: isSetlistLocked
                    ? t('menu_setlist_unlock', 'Ξεκλείδωμα')
                    : t('menu_setlist_lock', 'Κλείδωμα'),
                action: () => { if (typeof toggleSetlistLock === 'function') toggleSetlistLock(); }
            },
            {
                id: 'share',
                icon: 'fas fa-share-alt',
                label: t('menu_setlist_share', 'Κοινοποίηση'),
                hidden: isSolo || isTrash || !isBand || !canShare,
                disabled: !canShare,
                reason: !canShare ? t('msg_err_share_only_admins', 'Μόνο owner, maestro ή admin μπορεί να κοινοποιήσει λίστα της μπάντας.') : '',
                action: () => { if (typeof window.generateSetlistInvite === 'function') window.generateSetlistInvite(); }
            },
            {
                id: 'pdf',
                icon: 'fas fa-file-pdf',
                label: t('menu_setlist_pdf', 'Εξαγωγή PDF'),
                locked: (typeof currentEdition === 'function' && currentEdition() === 'solo' && typeof canUserPerform === 'function' && !canUserPerform('PRINT')),
                action: () => { if (typeof printSetlistPDF === 'function') printSetlistPDF(); }
            },
            {
                id: 'transfer',
                icon: 'fas fa-paper-plane',
                label: isBand
                    ? t('menu_setlist_to_personal', 'Αποστολή στα προσωπικά')
                    : t('menu_setlist_to_band', 'Αποστολή στη μπάντα'),
                hidden: isSolo || isTrash,
                disabled: !canEdit,
                reason: !canEdit ? t('msg_err_edit_list_band', 'Δεν έχετε δικαίωμα επεξεργασίας λίστας στη μπάντα.') : '',
                action: () => { if (typeof showTransferSetlistModal === 'function') showTransferSetlistModal(); }
            },
            { divider: true, hidden: isTrash },
            {
                id: 'delete',
                icon: 'fas fa-trash',
                label: t('menu_setlist_delete', 'Διαγραφή'),
                danger: true,
                hidden: isTrash,
                disabled: !canEdit,
                reason: !canEdit ? t('msg_err_edit_list_band', 'Δεν έχετε δικαίωμα επεξεργασίας λίστας στη μπάντα.') : '',
                action: () => { if (typeof deleteSetlist === 'function') deleteSetlist(); }
            }
        ];
        return items.filter(it => !it.hidden);
    };

    ui.renderMenu = function() {
        const dropdown = document.getElementById('setlistMenuDropdown');
        if (!dropdown) return;
        const items = ui.getMenuItems();
        dropdown.innerHTML = '';

        items.forEach(item => {
            if (item.divider) {
                const sep = document.createElement('div');
                sep.className = 'setlist-menu-divider';
                sep.setAttribute('role', 'separator');
                dropdown.appendChild(sep);
                return;
            }
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'setlist-menu-item'
                + (item.danger ? ' is-danger' : '')
                + (item.disabled ? ' is-disabled' : '')
                + (item.locked ? ' is-locked' : '');
            btn.setAttribute('role', 'menuitem');
            btn.dataset.menuAction = item.id;
            if (item.disabled) {
                btn.setAttribute('aria-disabled', 'true');
                if (item.reason) btn.title = item.reason;
            }
            const iconEl = document.createElement('i');
            iconEl.className = item.icon;
            iconEl.setAttribute('aria-hidden', 'true');
            const labelEl = document.createElement('span');
            labelEl.textContent = item.label;
            btn.appendChild(iconEl);
            btn.appendChild(labelEl);
            if (item.locked) {
                const lockEl = document.createElement('i');
                lockEl.className = 'fas fa-lock setlist-menu-lock';
                lockEl.setAttribute('aria-hidden', 'true');
                lockEl.style.cssText = 'margin-left:auto; opacity:0.75; font-size:0.8em;';
                btn.appendChild(lockEl);
            }

            btn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                if (item.disabled) {
                    if (item.reason && typeof showToast === 'function') showToast(item.reason, 'warning');
                    return;
                }
                ui.closeMenu();
                item.action();
            });
            dropdown.appendChild(btn);
        });
    };

    ui.closeMenu = function() {
        const dropdown = document.getElementById('setlistMenuDropdown');
        const btn = document.getElementById('btnSetlistMenu');
        if (dropdown) dropdown.hidden = true;
        if (btn) btn.setAttribute('aria-expanded', 'false');
    };

    ui.toggleMenu = function(e) {
        if (e) e.stopPropagation();
        const dropdown = document.getElementById('setlistMenuDropdown');
        const btn = document.getElementById('btnSetlistMenu');
        if (!dropdown || !btn) return;
        const willOpen = dropdown.hidden;
        if (willOpen) {
            ui.renderMenu();
            dropdown.hidden = false;
            btn.setAttribute('aria-expanded', 'true');
        } else {
            ui.closeMenu();
        }
    };

    if (!window._setlistMenuListenersBound) {
        window._setlistMenuListenersBound = true;
        document.addEventListener('click', (e) => {
            const wrap = document.querySelector('.setlist-menu-wrap');
            if (wrap && !wrap.contains(e.target)) ui.closeMenu();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') ui.closeMenu();
        });
    }

    ui.updateButtons = function() {
        const menuBtn = document.getElementById('btnSetlistMenu');
        if (menuBtn) {
            menuBtn.classList.toggle('is-locked', !!isSetlistLocked);
        }
        const dropdown = document.getElementById('setlistMenuDropdown');
        if (dropdown && !dropdown.hidden) {
            ui.renderMenu();
        }
    };

    ui.switch = function(name) {
        if(!allSetlists[name]) return;
        let rawSongs = allSetlists[name].songs || [];
        liveSetlist = rawSongs.map(item => {
            if (typeof item === 'object' && item !== null) {
                return item.id;
            }
            return item;
        }).filter(Boolean);
        safeSetLocal(logic.getActiveNameKey(), name);
        const sel = document.getElementById('selSetlistName');
        if (sel && sel.value !== name) sel.value = name;
        if (typeof renderSidebar === 'function') renderSidebar(); 
        ui.updateButtons();
    };

    ui.switchTab = function(mode) {
        viewMode = mode;
        if (typeof saveAppState === 'function') saveAppState(null, null, mode);
        document.querySelectorAll('.sidebar-tabs .tab-btn').forEach(b => b.classList.remove('active'));
        const tabBtn = document.getElementById(`tab-${mode}`);
        if(tabBtn) tabBtn.classList.add('active');
        
        const libCtrl = document.getElementById('library-controls');
        const setCtrl = document.getElementById('setlist-controls');
        const btnEmptyTrash = document.getElementById('btnEmptyTrash');
        const btnEmptyTrashDrawer = document.getElementById('btnEmptyTrashDrawer');

        if (mode === 'setlist') {
            if(libCtrl) libCtrl.style.display = 'none';
            if(setCtrl) { setCtrl.style.display = 'flex'; ui.updateDropdown(); }
            const sInp = document.getElementById('setlistSearchInp');
            const lInp = document.getElementById('searchInp');
            if (sInp && lInp && sInp.value !== lInp.value) sInp.value = lInp.value;
            if (typeof window.toggleClearSearchBtn === 'function') window.toggleClearSearchBtn();
        } else {
            if(libCtrl) libCtrl.style.display = 'flex';
            if(setCtrl) setCtrl.style.display = 'none';
            if (btnEmptyTrash) btnEmptyTrash.style.display = 'none';
            if (btnEmptyTrashDrawer) btnEmptyTrashDrawer.style.display = 'none';
        }
        renderSidebar();
    };

    // --- Aliases for backward compatibility ---
    window.initSetlists = logic.init;
    window.getActiveSetlistName = logic.getActiveName;
    window.updateSetlistDropdown = ui.updateDropdown;
    window.updateSetlistButtons = ui.updateButtons;
    window.switchSetlist = ui.switch;
    window.createSetlist = logic.create;
    window.renameSetlist = logic.rename;
    window.deleteSetlist = logic.delete;
    window.saveSetlists = logic.save;
    window.toggleSetlistSong = logic.toggleSong;
    window.toggleSetlistLock = logic.toggleLock;
    window.switchSidebarTab = ui.switchTab;
    window.navSetlist = logic.navigate;
    window.generateSetlistInvite = logic.generateInvite;
    window.toggleSetlistMenu = ui.toggleMenu;
    window.closeSetlistMenu = ui.closeMenu;

    function showTransferProgress(cur, total) {
        let pill = document.getElementById('mnotesTransferProgress');
        if (!pill) {
            pill = document.createElement('div');
            pill.id = 'mnotesTransferProgress';
            pill.className = 'mtransfer-progress-pill';
            pill.setAttribute('role', 'status');
            pill.setAttribute('aria-live', 'polite');
            const label = document.createElement('div');
            label.className = 'mtransfer-progress-label';
            const track = document.createElement('div');
            track.className = 'mtransfer-progress-track';
            const fill = document.createElement('div');
            fill.className = 'mtransfer-progress-fill';
            track.appendChild(fill);
            pill.appendChild(label);
            pill.appendChild(track);
            document.body.appendChild(pill);
        }
        const msg = t('msg_transfer_copy_progress', 'Αντιγραφή τραγουδιών: {cur}/{total}…')
            .replace('{cur}', String(cur))
            .replace('{total}', String(total));
        const lbl = pill.querySelector('.mtransfer-progress-label');
        const fillEl = pill.querySelector('.mtransfer-progress-fill');
        if (lbl) lbl.textContent = msg;
        if (fillEl) {
            const pct = total > 0 ? Math.min(100, Math.round((cur / total) * 100)) : 0;
            fillEl.style.width = `${pct}%`;
        }
    }

    function hideTransferProgress() {
        const pill = document.getElementById('mnotesTransferProgress');
        if (pill && pill.parentNode) pill.parentNode.removeChild(pill);
    }

    function validateBatchTransferQuotaAndPerms(isPersonalTarget, dbTargetGroupId, targetSongs, missingPairs) {
        if (isPersonalTarget) {
            if (typeof roleCan === 'function' && !roleCan('CLONE_SONG')) {
                return { ok: false, msg: t('msg_err_viewer_no_edit', 'Οι επισκέπτες δεν έχουν αυτό το δικαίωμα.'), tone: 'error' };
            }
        } else {
            const bandEntry = (typeof myGroups !== 'undefined' && Array.isArray(myGroups))
                ? myGroups.find(g => g && g.group_id === dbTargetGroupId)
                : null;
            const targetRole = bandEntry ? bandEntry.role : null;
            if (!targetRole || !['owner', 'admin', 'maestro'].includes(targetRole)) {
                return { ok: false, msg: t('msg_err_no_band_write_perm', 'Δεν έχετε δικαίωμα εγγραφής στη βιβλιοθήκη αυτής της μπάντας.'), tone: 'error' };
            }
        }

        const limits = (typeof getUserLimits === 'function') ? getUserLimits() : { maxSongs: 40, maxGuestSongs: 5 };
        const hasUser = (typeof currentUser !== 'undefined' && currentUser);
        const maxAllowed = hasUser ? limits.maxSongs : limits.maxGuestSongs;
        if (typeof maxAllowed === 'number' && Number.isFinite(maxAllowed)) {
            const activeDest = (targetSongs || []).filter(s => s && !s.is_deleted && !String(s.id || '').includes('demo'));
            const missingSources = missingPairs.map(p => p.sourceSong);
            const curCount = (typeof window.countDistinctSongs === 'function')
                ? window.countDistinctSongs(activeDest)
                : activeDest.length;
            const projectedCount = (typeof window.countDistinctSongs === 'function')
                ? window.countDistinctSongs(activeDest.concat(missingSources))
                : (curCount + missingSources.length);
            if (projectedCount > maxAllowed) {
                const limitMsg = t('msg_transfer_limit_exceeded', 'Το όριο τραγουδιών ({max}) δεν επαρκεί για μεταφορά {k} επιπλέον τραγουδιών (υπάρχουν ήδη {cur}).')
                    .replace('{max}', String(maxAllowed))
                    .replace('{k}', String(missingSources.length))
                    .replace('{cur}', String(curCount));
                return { ok: false, msg: limitMsg, tone: 'warning' };
            }
        }
        return { ok: true };
    }

    logic.transferSetlist = async function(targetGroupId, action) {
        if (!canUserPerform('USE_SUPABASE')) {
            if(typeof promptUpgrade === 'function') promptUpgrade(t('msg_share_band', 'Κοινοποίηση σε Μπάντα'));
            return;
        }

        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            showToast(t('msg_transfer_offline', "Η μεταφορά λίστας απαιτεί σύνδεση στο διαδίκτυο (καμία αλλαγή δεν έγινε)."), "error");
            return;
        }

        const currentSetlistName = logic.getActiveName();
        if (!currentSetlistName || currentSetlistName === 'Default' || currentSetlistName === '🗑️ Κάδος' || !allSetlists[currentSetlistName]) {
            showToast(t('msg_no_setlist_selected', "Δεν υπάρχει ενεργό Setlist για μεταφορά."), "error");
            return;
        }

        const sourceList = allSetlists[currentSetlistName];
        if (!sourceList.songs || sourceList.songs.length === 0) {
            showToast(t('msg_transfer_empty', "Το Setlist είναι άδειο."), "warning");
            return;
        }

        const dbTargetGroupId = (typeof window.normalizeDbGroupId === 'function')
            ? window.normalizeDbGroupId(targetGroupId)
            : (!targetGroupId || targetGroupId === 'personal' ? null : targetGroupId);
        const isPersonalTarget = (dbTargetGroupId === null);
        const uid = (typeof currentUser !== 'undefined' && currentUser) ? currentUser.id : null;

        if (isPersonalTarget && !uid) {
            showToast(t('msg_login_required', "Απαιτείται σύνδεση χρήστη για μεταφορά στα Προσωπικά."), "error");
            return;
        }

        const targetLabel = isPersonalTarget
            ? t('lbl_personal_library', 'Προσωπική Βιβλιοθήκη')
            : ((typeof myGroups !== 'undefined' && Array.isArray(myGroups) && myGroups.find(g => g.group_id === dbTargetGroupId)?.groups?.name) || t('lbl_band', 'Μπάντα'));
        const isPersonalSource = typeof currentGroupId === 'undefined' || !currentGroupId || currentGroupId === 'personal';
        const sourceLabel = isPersonalSource
            ? t('lbl_personal_library', 'Προσωπική Βιβλιοθήκη')
            : ((typeof myGroups !== 'undefined' && Array.isArray(myGroups) && myGroups.find(g => g.group_id === currentGroupId)?.groups?.name) || t('lbl_band', 'Μπάντα'));

        // --- Βήμα 1: Συλλογή πληροφοριών για τα τραγούδια του Setlist (καμία εγγραφή ακόμα) ---
        const missingPairs = [];
        const missingSeenIds = new Set();
        const outOfSyncSongs = [];
        const pendingContentCheck = [];
        const resolvedSlots = [];

        let songsQuery = supabaseClient
            .from('songs')
            .select('id, parent_id, title, artist, updated_at, migrated_from')
            .or('is_deleted.is.null,is_deleted.eq.false');

        songsQuery = (typeof window.applyLibraryScope === 'function')
            ? window.applyLibraryScope(songsQuery, dbTargetGroupId, uid)
            : (isPersonalTarget ? songsQuery.is('group_id', null).eq('user_id', uid) : songsQuery.eq('group_id', dbTargetGroupId));

        const { data: targetSongs, error: fetchErr } = await songsQuery;

        if (fetchErr || !Array.isArray(targetSongs)) {
            const detail = fetchErr ? (fetchErr.message || fetchErr.code || 'Cloud') : 'Κενή απάντηση βάσης';
            showToast(`${t('msg_transfer_fetch_err', 'Αποτυχία ελέγχου τραγουδιών στον προορισμό')} (${targetLabel}): ${detail}`, "error");
            return;
        }

        for (const rawItem of sourceList.songs) {
            const songId = typeof rawItem === 'object' ? rawItem.id : rawItem;
            const sourceSong = library.find(s => s.id === songId);

            if (!sourceSong) continue; // Αν λείπει τοπικά, το προσπερνάμε απλά

            // --- Βήμα 2: Εύρεση στον προορισμό (DNA / migrated_from / Fallback τίτλου+καλλιτέχνη) ---
            let match = (typeof window.matchSongPair === 'function')
                ? window.matchSongPair(sourceSong, targetSongs)
                : null;
            if (!match && typeof window.matchSongPair !== 'function') {
                const masterId = sourceSong.parent_id || sourceSong.id;
                const migratedOrigId = sourceSong.migrated_from && sourceSong.migrated_from.original_song_id;
                match = targetSongs.find(ts =>
                    ts.id === masterId ||
                    ts.parent_id === masterId ||
                    (migratedOrigId && (ts.id === migratedOrigId || ts.parent_id === migratedOrigId)) ||
                    (ts.migrated_from && (ts.migrated_from.original_song_id === masterId || ts.migrated_from.original_song_id === sourceSong.id))
                );
                if (!match && sourceSong.title) {
                    const sTitle = sourceSong.title.trim().toLowerCase();
                    const sArtist = (sourceSong.artist || '').trim().toLowerCase();
                    match = targetSongs.find(ts =>
                        String(ts.title || '').trim().toLowerCase() === sTitle &&
                        String(ts.artist || '').trim().toLowerCase() === sArtist
                    ) || targetSongs.find(ts =>
                        String(ts.title || '').trim().toLowerCase() === sTitle &&
                        (!sArtist || !String(ts.artist || '').trim())
                    );
                }
            }

            if (!match) {
                if (!missingSeenIds.has(sourceSong.id)) {
                    missingSeenIds.add(sourceSong.id);
                    missingPairs.push({ sourceSong });
                }
                resolvedSlots.push({ sourceSong, match: null });
                continue;
            }

            // --- Βήμα 3: Έλεγχος Συγχρονισμού ---
            const sourceDate = new Date(sourceSong.updated_at).getTime();
            const targetDate = new Date(match.updated_at).getTime();

            if (Number.isFinite(sourceDate) && Number.isFinite(targetDate) && Math.abs(sourceDate - targetDate) > 5000) {
                pendingContentCheck.push({ sourceSong, match });
            }

            resolvedSlots.push({ sourceSong, match });
        }

        // --- Βήμα 4α: Ενιαίος έλεγχος περιεχομένου για ζεύγη με |Δt| > 5 s ---
        if (pendingContentCheck.length > 0) {
            const checkIds = [...new Set(pendingContentCheck.map(p => p.match.id))];
            let contentQuery = supabaseClient
                .from('songs')
                .select('id, title, artist, body, intro, interlude')
                .in('id', checkIds);
            contentQuery = (typeof window.applyLibraryScope === 'function')
                ? window.applyLibraryScope(contentQuery, dbTargetGroupId, uid)
                : (isPersonalTarget ? contentQuery.is('group_id', null).eq('user_id', uid) : contentQuery.eq('group_id', dbTargetGroupId));

            const { data: contentRows, error: contentErr } = await contentQuery;
            if (contentErr || !Array.isArray(contentRows)) {
                const detail = contentErr ? (contentErr.message || contentErr.code || 'Cloud') : 'Κενή απάντηση βάσης';
                showToast(`${t('msg_transfer_fetch_err', 'Αποτυχία ελέγχου τραγουδιών στον προορισμό')} (${targetLabel}): ${detail}`, "error");
                return;
            }

            const byId = new Map(contentRows.map(r => [r.id, r]));
            const cmpFn = (typeof window.songContentEquivalent === 'function') ? window.songContentEquivalent : null;
            for (const pair of pendingContentCheck) {
                const dstFull = byId.get(pair.match.id);
                if (!dstFull || !cmpFn || !cmpFn(pair.sourceSong, dstFull)) {
                    outOfSyncSongs.push(pair.sourceSong.title);
                }
            }
        }

        // Προτεραιότητα: συγκρούσεις περιεχομένου ΠΑΝΤΑ πριν από μεταφορά (0 εγγραφές, ακόμα κι αν λείπουν τραγούδια)
        if (outOfSyncSongs.length > 0) {
            const count = outOfSyncSongs.length;
            const leadTpl = count === 1
                ? t('msg_transfer_conflict_lead_one', '1 τραγούδι διαφέρει ανάμεσα σε {src} και {dst}:')
                : t('msg_transfer_conflict_lead_many', '{n} τραγούδια διαφέρουν ανάμεσα σε {src} και {dst}:');
            const lead = leadTpl
                .replace('{n}', String(count))
                .replace('{src}', sourceLabel)
                .replace('{dst}', targetLabel);
            let explain = t('msg_transfer_conflict_explain', 'Ελέγξτε ποια έκδοση θέλετε να κρατήσετε πριν τη μεταφορά της λίστας (δεν έγινε καμία αλλαγή).');
            if (missingPairs.length > 0) {
                explain += ' ' + t('msg_transfer_also_missing', '(Επιπλέον, {k} τραγούδια λείπουν από τον προορισμό.)').replace('{k}', String(missingPairs.length));
            }
            const isProMStudio = (typeof canUserPerform === 'function') ? !!canUserPerform('USE_MSTUDIO') : false;

            if (typeof mDialog !== 'undefined' && mDialog && typeof mDialog.transferConflict === 'function') {
                await mDialog.transferConflict({
                    title: t('msg_transfer_not_completed_title', 'Η λίστα δεν μεταφέρθηκε'),
                    lead,
                    items: outOfSyncSongs,
                    maxVisible: 8,
                    hint: explain,
                    showMStudioBtn: isProMStudio,
                    onOpenMStudio: () => {
                        if (typeof window.openMStudioSafe === 'function') {
                            const handoffBandId = isPersonalTarget ? currentGroupId : dbTargetGroupId;
                            const handoffSongIds = (sourceList.songs || [])
                                .map(raw => (typeof raw === 'object' ? raw.id : raw))
                                .filter(Boolean);
                            window.openMStudioSafe({
                                view: 'auditor',
                                tab: 'bandsync',
                                setlistId: currentSetlistName,
                                handoff: {
                                    setlistName: currentSetlistName,
                                    bandId: handoffBandId,
                                    songIds: handoffSongIds
                                }
                            });
                        } else if (typeof openMStudio === 'function') {
                            openMStudio({ view: 'auditor', tab: 'bandsync', setlistId: currentSetlistName });
                        } else {
                            window.open('mstudio.html?view=auditor&tab=bandsync', '_blank');
                        }
                    }
                });
            } else if (typeof window.mAlert === 'function') {
                const shown = outOfSyncSongs.slice(0, 8);
                const extra = outOfSyncSongs.length - shown.length;
                const extraLine = extra > 0 ? `\n${t('msg_transfer_and_more', 'και {n} ακόμη').replace('{n}', String(extra))}` : '';
                await window.mAlert(`${t('msg_transfer_not_completed_title', 'Η λίστα δεν μεταφέρθηκε')}\n\n${lead}\n• ${shown.join('\n• ')}${extraLine}\n\n${explain}`);
            } else {
                showToast(`${lead} ${outOfSyncSongs.slice(0, 3).join(', ')}`, "warning");
            }
            return;
        }

        // --- Βήμα 4β-4γ: Τραγούδια που λείπουν (0 συγκρούσεις): έλεγχος δικαιωμάτων/ορίων + επιβεβαίωση + αντιγραφή ---
        const newIdBySourceId = new Map();
        let copiedCount = 0;

        if (missingPairs.length > 0) {
            const precheck = validateBatchTransferQuotaAndPerms(isPersonalTarget, dbTargetGroupId, targetSongs, missingPairs);
            if (!precheck.ok) {
                showToast(precheck.msg, precheck.tone || 'warning');
                return;
            }

            const missingTitles = missingPairs.map(p => p.sourceSong.title);
            const missLeadTpl = missingTitles.length === 1
                ? t('msg_transfer_missing_confirm_one', '1 τραγούδι δεν υπάρχει στον/στην {dst}:')
                : t('msg_transfer_missing_confirm_many', '{n} τραγούδια δεν υπάρχουν στον/στην {dst}:');
            const missLead = missLeadTpl
                .replace('{n}', String(missingTitles.length))
                .replace('{dst}', targetLabel);
            const missHint = t('msg_transfer_missing_confirm_hint', 'Θα αντιγραφούν μαζί με τη λίστα.');

            let confirmedCopy = false;
            if (typeof mDialog !== 'undefined' && mDialog && typeof mDialog.transferMissingConfirm === 'function') {
                confirmedCopy = await mDialog.transferMissingConfirm({
                    title: t('lbl_transfer_setlist', 'Μεταφορά Setlist'),
                    lead: missLead,
                    items: missingTitles,
                    maxVisible: 8,
                    hint: missHint,
                    okText: t('btn_transfer_songs_and_list', 'Μεταφορά τραγουδιών και λίστας'),
                    cancelText: t('btn_cancel', 'Ακύρωση')
                });
            } else if (typeof window.mConfirm === 'function') {
                confirmedCopy = await window.mConfirm(`${missLead}\n• ${missingTitles.slice(0, 8).join('\n• ')}\n\n${missHint}`);
            }
            if (!confirmedCopy) return;

            if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                showToast(t('msg_transfer_offline', "Η μεταφορά λίστας απαιτεί σύνδεση στο διαδίκτυο (καμία αλλαγή δεν έγινε)."), "error");
                return;
            }

            const copiedTitles = [];
            const singleTransferAction = isPersonalTarget ? 'transfer_personal' : 'transfer_band';
            const copyFn = (typeof window.transferSong === 'function')
                ? window.transferSong
                : (typeof transferSong === 'function' ? transferSong : null);

            if (!copyFn) {
                showToast(t('msg_err_transfer', "Αποτυχία μεταφοράς τραγουδιού (καμία αλλαγή δεν αποθηκεύτηκε)"), "error");
                return;
            }

            for (let i = 0; i < missingPairs.length; i++) {
                const pair = missingPairs[i];
                showTransferProgress(i + 1, missingPairs.length);
                let res = null;
                try {
                    res = await copyFn(targetGroupId, singleTransferAction, {
                        sourceSong: pair.sourceSong,
                        skipConflictPrompt: true,
                        silent: true
                    });
                } catch (copyErr) {
                    res = { ok: false, error: copyErr };
                }

                if (!res || !res.ok || !res.id) {
                    hideTransferProgress();
                    const notCopied = missingPairs.slice(i).map(p => p.sourceSong.title);
                    if (typeof mDialog !== 'undefined' && mDialog && typeof mDialog.transferPartialResult === 'function') {
                        await mDialog.transferPartialResult({
                            title: t('msg_transfer_not_completed_title', 'Η λίστα δεν μεταφέρθηκε'),
                            copied: copiedTitles,
                            notCopied,
                            hint: t('msg_transfer_partial_hint', 'Όσα τραγούδια αντιγράφηκαν παραμένουν στον προορισμό. Ξαναπατήστε μεταφορά για να συνεχίσετε.')
                        });
                    } else {
                        showToast(`${t('msg_transfer_not_completed_title', 'Η λίστα δεν μεταφέρθηκε')} (${copiedTitles.length}/${missingPairs.length})`, "error");
                    }
                    return;
                }

                copiedTitles.push(pair.sourceSong.title);
                newIdBySourceId.set(pair.sourceSong.id, res.id);
            }
            hideTransferProgress();
            copiedCount = copiedTitles.length;
        }

        const targetSongIds = resolvedSlots
            .map(slot => slot.match ? slot.match.id : newIdBySourceId.get(slot.sourceSong.id))
            .filter(Boolean);

        // --- Βήμα 5: Ατομική ενημέρωση setlists στον προορισμό (rollback σε μνήμη/cache αν αποτύχει η βάση) ---
        let stage = 'read';
        try {
            let targetSetlists = {};
            if (isPersonalTarget) {
                const { data: pData, error: pErr } = await supabaseClient.from('profiles').select('setlists').eq('id', uid).maybeSingle();
                if (pErr) throw pErr;
                if (pData && pData.setlists) targetSetlists = pData.setlists;
            } else {
                const { data: gData, error: gErr } = await supabaseClient.from('groups').select('setlists').eq('id', dbTargetGroupId).maybeSingle();
                if (gErr) throw gErr;
                if (gData && gData.setlists) targetSetlists = gData.setlists;
            }

            const nextTargetSetlists = Object.assign({}, targetSetlists, {
                [currentSetlistName]: {
                    type: 'local',
                    songs: targetSongIds
                }
            });

            stage = 'write';
            if (isPersonalTarget) {
                const { error: updErr } = await supabaseClient.from('profiles').update({ setlists: nextTargetSetlists }).eq('id', uid);
                if (updErr) throw updErr;
            } else {
                const { error: updErr } = await supabaseClient.from('groups').update({ setlists: nextTargetSetlists }).eq('id', dbTargetGroupId);
                if (updErr) throw updErr;
            }

            // Ενημέρωση τοπικού cache προορισμού ΜΟΝΟ αφού πετύχει η βάση
            const targetCacheKey = isPersonalTarget ? 'mnotes_personal_setlists' : `mnotes_band_setlists_${dbTargetGroupId}`;
            safeSetLocal(targetCacheKey, JSON.stringify(nextTargetSetlists));

            // Ανανέωση βιβλιοθήκης προορισμού αν ο χρήστης βλέπει ήδη το target context
            if (copiedCount > 0 && typeof currentGroupId !== 'undefined') {
                const isViewingDest = isPersonalTarget ? currentGroupId === 'personal' : currentGroupId === dbTargetGroupId;
                if (isViewingDest && typeof loadContextData === 'function') {
                    await loadContextData({ showToast: false });
                }
            }

            let succMsg;
            if (copiedCount === 0) {
                succMsg = t('msg_setlist_transfer_done', 'Ολοκληρώθηκε η μεταφορά της λίστας.');
            } else if (copiedCount === 1) {
                succMsg = t('msg_setlist_transfer_done_one', 'Ολοκληρώθηκε η μεταφορά της λίστας. Αντιγράφηκε 1 νέο τραγούδι.');
            } else {
                succMsg = t('msg_setlist_transfer_done_many', 'Ολοκληρώθηκε η μεταφορά της λίστας. Αντιγράφηκαν {k} νέα τραγούδια.')
                    .replace('{k}', String(copiedCount));
            }
            showToast(succMsg, "success");
        } catch (err) {
            const reason = (err && (err.message || err.code)) ? (err.message || err.code) : 'άγνωστο σφάλμα';
            const stepDesc = stage === 'read'
                ? t('msg_transfer_read_err', "Αποτυχία ανάγνωσης λιστών προορισμού")
                : t('msg_transfer_write_err', "Αποτυχία αποθήκευσης λίστας στον προορισμό (καμία αλλαγή δεν αποθηκεύτηκε)");
            showToast(`${stepDesc} (${targetLabel}): ${reason}`, "error");
        }
    };

    window.transferSetlist = logic.transferSetlist;

})(window.mNotes.logic.setlists, window.mNotes.ui.setlists);
