/**
 * mNotes Solo — Local Assets Policy & IndexedDB Storage (Phase 3)
 *
 * Manages local score attachments (images & PDFs) in IndexedDB ('MNotesSoloAssetsDB')
 * without any cloud/Supabase dependency. Loaded only in Solo builds.
 */
(function (root) {
    'use strict';

    const DB_NAME = 'MNotesSoloAssetsDB';
    const DB_VERSION = 1;
    const STORE_NAME = 'assets';
    const INDEX_CREATED = 'by_created';

    const MAX_IMAGE_DIM = 1600;
    const IMAGE_QUALITY = 0.80;
    const IMAGE_OUTPUT_MIME = 'image/jpeg';

    const MAX_IMAGE_INPUT_BYTES = 25 * 1024 * 1024; // 25 MB
    const MAX_PDF_BYTES = 10 * 1024 * 1024;         // 10 MB
    const MAX_ABC_BYTES = 2 * 1024 * 1024;          // 2 MB
    const MAX_ATTACHMENTS_PER_SONG = 5;
    const MAX_SONGS_WITH_MEDIA_FREE = 3;

    const LOCAL_URI_PREFIX = 'local://asset/';
    const SOLO_ACCEPT_ATTR = '.pdf, application/pdf, .png, .jpg, .jpeg, .webp, image/png, image/jpeg, image/webp, .abc, text/vnd.abc, text/x-abc';
    const ORPHAN_GRACE_MS = 5 * 60 * 1000;

    const QUOTA_ERROR_MSG = 'Ο διαθέσιμος χώρος αποθήκευσης της συσκευής/φυλλομετρητή γέμισε. Δεν αποθηκεύτηκε το αρχείο. Διαγράψτε παλιά συνημμένα ή ελευθερώστε χώρο στη συσκευή.';

    let customDbAdapter = null;
    let customImageCompressor = null;
    let persistRequested = false;
    const activeObjectUrls = new Map();

    function tr(key, fallback) {
        if (typeof root.t === 'function') return root.t(key, fallback || '');
        return fallback || '';
    }

    function notify(msg, type) {
        if (typeof root.showToast === 'function') {
            root.showToast(msg, type || 'info');
        }
    }

    function songHasMedia(song) {
        if (!song || typeof song !== 'object' || song.is_deleted) return false;
        const hasAtt = Array.isArray(song.attachments) && song.attachments.length > 0;
        const hasRec = Array.isArray(song.recordings) && song.recordings.length > 0;
        return hasAtt || hasRec;
    }

    function countSongsWithMedia(songsPool) {
        const pool = Array.isArray(songsPool) ? songsPool : (Array.isArray(root.library) ? root.library : []);
        let count = 0;
        for (const s of pool) {
            if (songHasMedia(s)) count++;
        }
        return count;
    }

    function isFullSoloEdition() {
        if (typeof root.getUserLimits === 'function') {
            const lim = root.getUserLimits();
            if (lim && typeof lim.maxSongs === 'number') return lim.maxSongs >= 999;
        }
        const prof = root.userProfile;
        if (prof && (prof.subscription_tier === 'edition_solo_paid' || prof.tier === 'edition_solo_paid')) return true;
        if (root.SoloAccount && typeof root.SoloAccount.getActiveGiftLicense === 'function' && root.SoloAccount.getActiveGiftLicense()) {
            return true;
        }
        return false;
    }

    function canSongAddMedia(songOrId, songsPool) {
        const pool = Array.isArray(songsPool) ? songsPool : (Array.isArray(root.library) ? root.library : []);
        const used = countSongsWithMedia(pool);
        if (isFullSoloEdition()) {
            return { allowed: true, used, max: Infinity, isPaid: true, songAlreadyCounted: true };
        }
        let song = null;
        if (songOrId && typeof songOrId === 'object') {
            song = songOrId;
        } else if (songOrId != null && songOrId !== '') {
            song = pool.find(s => s && String(s.id) === String(songOrId)) || null;
        }
        const songAlreadyCounted = Boolean(song && songHasMedia(song));
        const allowed = songAlreadyCounted || used < MAX_SONGS_WITH_MEDIA_FREE;
        return {
            allowed,
            used,
            max: MAX_SONGS_WITH_MEDIA_FREE,
            isPaid: false,
            songAlreadyCounted
        };
    }

    function isAbcFileCandidate(file) {
        if (!file) return false;
        const fileName = String(file.name || '');
        const ext = fileName.includes('.') ? fileName.split('.').pop().toLowerCase() : '';
        const mime = String(file.type || '').toLowerCase().trim();
        return ext === 'abc' || mime === 'text/vnd.abc' || mime === 'text/x-abc';
    }

    async function readFileAsText(file) {
        if (typeof file === 'string') return file;
        if (file && typeof file.content === 'string') return file.content;
        if (file && typeof file.text === 'function') return await file.text();
        if (file && typeof file.arrayBuffer === 'function') {
            const buf = await file.arrayBuffer();
            if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(buf);
            if (typeof Buffer !== 'undefined') return Buffer.from(buf).toString('utf8');
        }
        if (file && (file instanceof ArrayBuffer || ArrayBuffer.isView(file))) {
            if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(file);
            if (typeof Buffer !== 'undefined') return Buffer.from(file).toString('utf8');
        }
        if (typeof FileReader !== 'undefined') {
            return await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
                reader.onerror = () => reject(reader.error || new Error('Failed to read file'));
                reader.readAsText(file, 'utf-8');
            });
        }
        return '';
    }

    function isValidAbcText(text) {
        if (typeof text !== 'string') return false;
        const trimmed = text.trim();
        if (!trimmed) return false;
        if (/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(trimmed)) return false;
        return /^\s*(?:X|K)\s*:/m.test(trimmed);
    }

    async function validateSoloUploadFile(file) {
        if (!file) {
            throw new Error(tr('solo_err_unsupported_file', 'Μη υποστηριζόμενη μορφή αρχείου. Επιλέξτε εικόνα (PNG, JPG, WebP), PDF ή παρτιτούρα ABC (.abc).'));
        }
        const fileName = String(file.name || 'file');
        const ext = fileName.includes('.') ? fileName.split('.').pop().toLowerCase() : '';
        const mime = String(file.type || '').toLowerCase();
        const isPdf = ext === 'pdf' || mime === 'application/pdf';
        const isImage = ['png', 'jpg', 'jpeg', 'webp'].includes(ext) || mime.startsWith('image/');
        const isAbc = isAbcFileCandidate(file);

        if (!isPdf && !isImage && !isAbc) {
            throw new Error(tr('solo_err_unsupported_file', 'Μη υποστηριζόμενη μορφή αρχείου. Επιλέξτε εικόνα (PNG, JPG, WebP), PDF ή παρτιτούρα ABC (.abc).'));
        }
        if (isPdf) {
            if (file.size > MAX_PDF_BYTES) {
                const mb = (file.size / (1024 * 1024)).toFixed(1);
                throw new Error(`Το αρχείο PDF είναι πολύ μεγάλο (${mb} MB). Το μέγιστο επιτρεπτό μέγεθος είναι 10 MB.`);
            }
            return { kind: 'pdf' };
        }
        if (isImage) {
            if (file.size > MAX_IMAGE_INPUT_BYTES) {
                const mb = (file.size / (1024 * 1024)).toFixed(1);
                throw new Error(`Η εικόνα είναι πολύ μεγάλη (${mb} MB). Το μέγιστο επιτρεπτό μέγεθος εισόδου είναι 25 MB.`);
            }
            return { kind: 'image' };
        }
        if (file.size > MAX_ABC_BYTES) {
            const mb = (file.size / (1024 * 1024)).toFixed(1);
            throw new Error(`Το αρχείο ABC είναι πολύ μεγάλο (${mb} MB). Το μέγιστο επιτρεπτό μέγεθος είναι 2 MB.`);
        }
        const abcText = await readFileAsText(file);
        if (!isValidAbcText(abcText)) {
            throw new Error(tr('solo_err_invalid_abc', 'Το αρχείο .abc δεν περιέχει έγκυρη παρτιτούρα ABC (λείπει η κεφαλίδα X: ή K:).'));
        }
        return { kind: 'abc', abcText };
    }

    function isSupabaseUrl(url) {
        return /\.supabase\.co\b/i.test(String(url || ''));
    }

    function isLocalAssetUrl(url) {
        return typeof url === 'string' && url.startsWith(LOCAL_URI_PREFIX);
    }

    function extractAssetId(url) {
        if (!isLocalAssetUrl(url)) return null;
        const id = url.slice(LOCAL_URI_PREFIX.length).trim();
        return id || null;
    }

    function isQuotaError(err) {
        if (!err) return false;
        const name = String(err.name || '');
        const msg = String(err.message || '');
        return name === 'QuotaExceededError' ||
            name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
            err.code === 22 ||
            err.code === 1014 ||
            /quota/i.test(msg);
    }

    function generateAssetId() {
        const rand = Math.random().toString(36).slice(2, 7);
        return `att_${Date.now()}_${rand}`;
    }

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function escapeJsStr(str) {
        return String(str || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    }

    // --- IndexedDB Adapter ---

    function openBrowserDb() {
        return new Promise((resolve, reject) => {
            if (typeof indexedDB === 'undefined') {
                reject(new Error('IndexedDB is not supported in this environment.'));
                return;
            }
            const req = indexedDB.open(DB_NAME, DB_VERSION);
            req.onupgradeneeded = function (e) {
                const db = e.target.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
                    store.createIndex(INDEX_CREATED, 'created_at', { unique: false });
                }
            };
            req.onsuccess = function (e) {
                resolve(e.target.result);
            };
            req.onerror = function (e) {
                reject(e.target.error || new Error('Failed to open IndexedDB'));
            };
        });
    }

    const browserDbAdapter = {
        async put(record) {
            const db = await openBrowserDb();
            return new Promise((resolve, reject) => {
                const tx = db.transaction([STORE_NAME], 'readwrite');
                tx.oncomplete = () => { db.close(); resolve(record); };
                tx.onerror = (e) => {
                    const err = (tx.error || (e && e.target && e.target.error) || new Error('IDB write error'));
                    db.close();
                    reject(err);
                };
                tx.onabort = () => {
                    const err = tx.error || new Error('IDB transaction aborted');
                    db.close();
                    reject(err);
                };
                try {
                    tx.objectStore(STORE_NAME).put(record);
                } catch (err) {
                    db.close();
                    reject(err);
                }
            });
        },
        async get(id) {
            const db = await openBrowserDb();
            return new Promise((resolve, reject) => {
                const tx = db.transaction([STORE_NAME], 'readonly');
                const req = tx.objectStore(STORE_NAME).get(id);
                req.onsuccess = () => { db.close(); resolve(req.result || null); };
                req.onerror = () => { const err = req.error; db.close(); reject(err); };
            });
        },
        async delete(id) {
            const db = await openBrowserDb();
            return new Promise((resolve, reject) => {
                const tx = db.transaction([STORE_NAME], 'readwrite');
                tx.oncomplete = () => { db.close(); resolve(true); };
                tx.onerror = () => { const err = tx.error; db.close(); reject(err); };
                tx.objectStore(STORE_NAME).delete(id);
            });
        },
        async getAll() {
            const db = await openBrowserDb();
            return new Promise((resolve, reject) => {
                const tx = db.transaction([STORE_NAME], 'readonly');
                const req = tx.objectStore(STORE_NAME).getAll();
                req.onsuccess = () => { db.close(); resolve(req.result || []); };
                req.onerror = () => { const err = req.error; db.close(); reject(err); };
            });
        },
        async getAllKeys() {
            const db = await openBrowserDb();
            return new Promise((resolve, reject) => {
                const tx = db.transaction([STORE_NAME], 'readonly');
                const req = tx.objectStore(STORE_NAME).getAllKeys();
                req.onsuccess = () => { db.close(); resolve(req.result || []); };
                req.onerror = () => { const err = req.error; db.close(); reject(err); };
            });
        }
    };

    function getDb() {
        return customDbAdapter || browserDbAdapter;
    }

    function setDbAdapter(adapter) {
        customDbAdapter = adapter;
    }

    function resetDbAdapter() {
        customDbAdapter = null;
    }

    function setImageCompressor(fn) {
        customImageCompressor = fn;
    }

    function resetImageCompressor() {
        customImageCompressor = null;
    }

    // --- Image Compression (1600px, JPEG 0.80, White Background) ---

    function compressImageBrowser(file, opts) {
        const maxDim = (opts && opts.maxDim) || MAX_IMAGE_DIM;
        const quality = (opts && opts.quality) || IMAGE_QUALITY;

        return new Promise((resolve, reject) => {
            if (typeof Image === 'undefined' || typeof document === 'undefined') {
                reject(new Error('Canvas/Image API unavailable.'));
                return;
            }

            const reader = new FileReader();
            reader.onerror = () => reject(new Error('Αποτυχία ανάγνωσης αρχείου εικόνας.'));
            reader.onload = function (e) {
                const img = new Image();
                img.onerror = () => reject(new Error('Το αρχείο εικόνας είναι κατεστραμμένο ή μη έγκυρο.'));
                img.onload = function () {
                    const srcW = img.naturalWidth || img.width;
                    const srcH = img.naturalHeight || img.height;
                    if (!srcW || !srcH) {
                        reject(new Error('Μη έγκυρες διαστάσεις εικόνας.'));
                        return;
                    }

                    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
                    const targetW = Math.max(1, Math.round(srcW * scale));
                    const targetH = Math.max(1, Math.round(srcH * scale));

                    const canvas = document.createElement('canvas');
                    canvas.width = targetW;
                    canvas.height = targetH;
                    const ctx = canvas.getContext('2d');
                    if (!ctx) {
                        canvas.width = 0;
                        canvas.height = 0;
                        reject(new Error('Αποτυχία δημιουργίας canvas context.'));
                        return;
                    }

                    // Λευκό φόντο πριν το drawImage για διάφανα PNG/WebP
                    ctx.fillStyle = '#FFFFFF';
                    ctx.fillRect(0, 0, targetW, targetH);
                    ctx.drawImage(img, 0, 0, targetW, targetH);

                    canvas.toBlob(function (blob) {
                        canvas.width = 0;
                        canvas.height = 0;
                        if (!blob) {
                            reject(new Error('Αποτυχία συμπίεσης εικόνας (canvas.toBlob null).'));
                            return;
                        }
                        resolve({
                            blob,
                            mime: IMAGE_OUTPUT_MIME,
                            ext: 'jpg',
                            width: targetW,
                            height: targetH,
                            size: blob.size
                        });
                    }, IMAGE_OUTPUT_MIME, quality);
                };
                img.src = e.target.result;
            };
            reader.readAsDataURL(file);
        });
    }

    async function compressImage(file, opts) {
        if (typeof customImageCompressor === 'function') {
            return customImageCompressor(file, opts || { maxDim: MAX_IMAGE_DIM, quality: IMAGE_QUALITY });
        }
        return compressImageBrowser(file, opts);
    }

    async function ensurePersistentStorage() {
        if (persistRequested) return;
        persistRequested = true;
        try {
            if (typeof navigator !== 'undefined' && navigator.storage &&
                typeof navigator.storage.persisted === 'function' &&
                typeof navigator.storage.persist === 'function') {
                const already = await navigator.storage.persisted();
                if (!already) {
                    await navigator.storage.persist();
                }
            }
        } catch (_) { /* best-effort */ }
    }

    // --- Core Save with Limits & Atomic Rollback ---

    async function saveLocalAttachmentForSong(params) {
        const { file, name, song, saveSongFn, validatedKind } = params || {};
        if (!song) throw new Error('Επιλέξτε τραγούδι πρώτα!');
        if (!file) throw new Error('Δεν επιλέχθηκε αρχείο.');

        const mediaCheck = canSongAddMedia(song);
        if (!mediaCheck.allowed) {
            const err = new Error(tr('solo_media_limit_reached', 'Έφτασες το όριο αρχείων & ηχογραφήσεων (3 τραγούδια) της δωρεάν έκδοσης.'));
            err.code = 'SOLO_MEDIA_LIMIT';
            err.mediaCheck = mediaCheck;
            throw err;
        }

        const currentAttachments = Array.isArray(song.attachments) ? song.attachments : [];
        if (currentAttachments.length >= MAX_ATTACHMENTS_PER_SONG) {
            throw new Error(`Έχετε φτάσει το μέγιστο όριο των ${MAX_ATTACHMENTS_PER_SONG} συνημμένων ανά τραγούδι.`);
        }

        const fileName = String(file.name || 'file');
        const validated = validatedKind || await validateSoloUploadFile(file);

        let recordBlob;
        let recordMime;
        let recordExt;
        let recordSize;
        let recordWidth = null;
        let recordHeight = null;

        if (validated.kind === 'pdf') {
            recordBlob = file;
            recordMime = 'application/pdf';
            recordExt = 'pdf';
            recordSize = file.size;
        } else if (validated.kind === 'abc') {
            const bytes = (typeof TextEncoder !== 'undefined')
                ? new TextEncoder().encode(validated.abcText)
                : Buffer.from(validated.abcText, 'utf8');
            recordBlob = (typeof Blob !== 'undefined')
                ? new Blob([bytes], { type: 'text/vnd.abc' })
                : bytes;
            recordMime = 'text/vnd.abc';
            recordExt = 'abc';
            recordSize = (recordBlob && recordBlob.size != null) ? recordBlob.size : bytes.length;
        } else {
            const compressed = await compressImage(file, { maxDim: MAX_IMAGE_DIM, quality: IMAGE_QUALITY });
            recordBlob = compressed.blob;
            recordMime = compressed.mime || IMAGE_OUTPUT_MIME;
            recordExt = compressed.ext || 'jpg';
            recordSize = compressed.size != null ? compressed.size : (recordBlob.size || 0);
            recordWidth = compressed.width || null;
            recordHeight = compressed.height || null;
        }

        await ensurePersistentStorage();

        const id = generateAssetId();
        const nowIso = new Date().toISOString();
        const displayName = (name && String(name).trim()) || fileName.replace(/\.[^/.]+$/, '') || 'Untitled Asset';

        const record = {
            id,
            name: displayName,
            mime: recordMime,
            ext: recordExt,
            size: recordSize,
            width: recordWidth,
            height: recordHeight,
            created_at: nowIso,
            blob: recordBlob
        };

        const db = getDb();
        try {
            await db.put(record);
        } catch (err) {
            if (isQuotaError(err)) {
                throw new Error(QUOTA_ERROR_MSG);
            }
            throw err;
        }

        const assetUri = `${LOCAL_URI_PREFIX}${id}`;
        const attachmentMeta = {
            id: Date.now(),
            asset_id: id,
            name: displayName,
            url: assetUri,
            type: recordMime,
            size: recordSize,
            date: Date.now(),
            origin: 'private'
        };
        if (validated.kind === 'abc') {
            attachmentMeta.category = 'score';
        }

        if (!Array.isArray(song.attachments)) song.attachments = [];
        song.attachments.push(attachmentMeta);

        try {
            const saveFn = saveSongFn || root.saveSong;
            if (typeof saveFn === 'function') {
                const res = await saveFn(song);
                if (res === false) {
                    throw new Error('Αποτυχία αποθήκευσης τραγουδιού.');
                }
            }
        } catch (err) {
            // Rollback: τίποτα μισό
            song.attachments = song.attachments.filter(a => a.asset_id !== id && a.url !== assetUri);
            try { await db.delete(id); } catch (_) { /* ignore cleanup error */ }
            if (isQuotaError(err)) {
                throw new Error(QUOTA_ERROR_MSG);
            }
            throw err;
        }

        return { record, attachment: attachmentMeta };
    }

    // --- Reference Counting & Cleanup ---

    function collectReferencedAssetIds(songs) {
        const refs = new Set();
        (songs || []).forEach(song => {
            if (!song) return;
            ['attachments', 'recordings'].forEach(field => {
                const list = song[field];
                if (!Array.isArray(list)) return;
                list.forEach(att => {
                    if (!att) return;
                    const id = att.asset_id || extractAssetId(att.url);
                    if (id) refs.add(id);
                });
            });
        });
        return refs;
    }

    async function cleanupUnreferencedAssets(assetIdsToCheck, remainingLibrary) {
        const ids = (assetIdsToCheck || []).filter(Boolean);
        if (ids.length === 0) return [];

        const refs = collectReferencedAssetIds(remainingLibrary);
        const db = getDb();
        const deleted = [];
        for (const id of ids) {
            if (!refs.has(id)) {
                try {
                    await db.delete(id);
                    revokeCachedUrl(id);
                    deleted.push(id);
                } catch (_) { /* ignore */ }
            }
        }
        return deleted;
    }

    async function soloCleanupSongAssets(removedSongs, remainingLibrary) {
        const candidateIds = Array.from(collectReferencedAssetIds(removedSongs));
        if (candidateIds.length === 0) {
            soloUpdateMediaLimitUI();
            return [];
        }
        const lib = remainingLibrary || (Array.isArray(root.library) ? root.library : []);
        const deleted = await cleanupUnreferencedAssets(candidateIds, lib);
        soloUpdateMediaLimitUI();
        return deleted;
    }

    async function soloOnDetachAttachment(removedItem, remainingLibrary) {
        if (!removedItem) {
            soloUpdateMediaLimitUI();
            return [];
        }
        const id = removedItem.asset_id || extractAssetId(removedItem.url);
        if (!id) {
            soloUpdateMediaLimitUI();
            return [];
        }
        const lib = remainingLibrary || (Array.isArray(root.library) ? root.library : []);
        const deleted = await cleanupUnreferencedAssets([id], lib);
        soloUpdateMediaLimitUI();
        return deleted;
    }

    async function soloPruneOrphanAssets(options) {
        const opts = options || {};
        const lib = opts.library || (Array.isArray(root.library) ? root.library : []);
        const refs = collectReferencedAssetIds(lib);
        const db = getDb();
        const all = await db.getAll();
        const now = typeof opts.now === 'number' ? opts.now : Date.now();
        const deleted = [];

        for (const rec of all) {
            if (!rec || !rec.id) continue;
            if (refs.has(rec.id)) continue;
            const createdMs = rec.created_at ? Date.parse(rec.created_at) : 0;
            if (!opts.force && createdMs && (now - createdMs) < ORPHAN_GRACE_MS) {
                continue;
            }
            try {
                await db.delete(rec.id);
                revokeCachedUrl(rec.id);
                deleted.push(rec.id);
            } catch (_) { /* ignore */ }
        }
        return deleted;
    }

    // --- Blocking supabase.co & Resolving local://asset/<id> ---

    function revokeCachedUrl(id) {
        const cached = activeObjectUrls.get(id);
        if (cached && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
            try { URL.revokeObjectURL(cached); } catch (_) {}
        }
        activeObjectUrls.delete(id);
    }

    function beforeOpenAttachmentUrl(url, name) {
        if (isSupabaseUrl(url)) {
            const label = name || 'αρχείο';
            notify(`Η παρτιτούρα "${label}" είναι αποθηκευμένη στο Cloud της έκδοσης mNotes Pro. Για να εμφανίζεται στη Solo, προσθέστε το αρχείο τοπικά.`, 'warning');
            return false;
        }
        return true;
    }

    async function resolveAttachmentUrl(url, name, opts) {
        if (!beforeOpenAttachmentUrl(url, name)) {
            return null;
        }
        if (!isLocalAssetUrl(url)) {
            return { url, isLocal: false };
        }
        const id = extractAssetId(url);
        const db = getDb();
        const record = id ? await db.get(id) : null;
        if (!record || !record.blob) {
            if (!(opts && opts.silent)) {
                const label = name || id || 'αρχείο';
                notify(`Το αρχείο "${label}" δεν βρέθηκε σε αυτή τη συσκευή (τα αρχεία .mnote περιέχουν μόνο τους στίχους και τις συγχορδίες, όχι τις παρτιτούρες).`, 'warning');
            }
            return null;
        }
        let objectUrl = activeObjectUrls.get(id);
        if (!objectUrl && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
            objectUrl = URL.createObjectURL(record.blob);
            activeObjectUrls.set(id, objectUrl);
        }
        return {
            url: objectUrl || url,
            mime: record.mime,
            blob: record.blob,
            name: record.name,
            isLocal: true
        };
    }

    async function readRecordArrayBuffer(record) {
        const data = record && record.blob;
        if (!data) return null;
        if (typeof data.arrayBuffer === 'function') {
            return data.arrayBuffer();
        }
        if (data instanceof ArrayBuffer) {
            return data;
        }
        if (ArrayBuffer.isView(data)) {
            return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
        }
        if (typeof data === 'string' && typeof TextEncoder !== 'undefined') {
            return new TextEncoder().encode(data).buffer;
        }
        return null;
    }

    async function soloGetLocalAssetArrayBuffer(url) {
        if (!isLocalAssetUrl(url)) return null;
        const id = extractAssetId(url);
        if (!id) return null;
        const record = await getDb().get(id);
        if (!record || !record.blob) return null;
        return readRecordArrayBuffer(record);
    }

    async function soloGetLocalAssetText(url) {
        if (!isLocalAssetUrl(url)) return '';
        const id = extractAssetId(url);
        if (!id) return '';
        const record = await getDb().get(id);
        if (!record || !record.blob) return '';
        const data = record.blob;
        if (typeof data === 'string') return data;
        if (typeof data.text === 'function') {
            return data.text();
        }
        const buf = await readRecordArrayBuffer(record);
        if (!buf) return '';
        if (typeof TextDecoder !== 'undefined') {
            return new TextDecoder('utf-8').decode(buf);
        }
        if (typeof Buffer !== 'undefined') {
            return Buffer.from(buf).toString('utf8');
        }
        return '';
    }

    // --- UI Hooks for js/modules/assets.js & js/modules/settings.js ---

    function soloOpenAssetManager(type) {
        const targetType = type || 'visuals';
        if (targetType === 'visuals' && root.currentSongId) {
            const mediaCheck = canSongAddMedia(root.currentSongId);
            if (!mediaCheck.allowed) {
                if (typeof root.onSongLimitReached === 'function') {
                    root.onSongLimitReached('media_limit', mediaCheck);
                } else {
                    notify(tr('solo_media_limit_reached', 'Έφτασες το όριο αρχείων & ηχογραφήσεων (3 τραγούδια) της δωρεάν έκδοσης.'), 'warning');
                }
                return;
            }
        }
        const assetsMod = root.mNotes && root.mNotes.ui && root.mNotes.ui.assets;
        if (assetsMod) {
            if (typeof assetsMod.resetManagerUiForSolo === 'function') {
                assetsMod.resetManagerUiForSolo(targetType);
            } else {
                assetsMod.currentType = targetType;
            }
        }
        const typeInp = document.getElementById('assetManagerCurrentType');
        if (typeInp) typeInp.value = targetType;

        const uploadInp = document.getElementById('inpGlobalUpload');
        if (uploadInp) uploadInp.setAttribute('accept', SOLO_ACCEPT_ATTR);

        const tabs = document.getElementById('assetManagerTabs');
        if (tabs) tabs.style.display = 'none';

        const modal = document.getElementById('assetManagerModal');
        if (modal) modal.style.display = 'flex';

        soloLoadUserAssets(targetType);
    }

    async function soloLoadUserAssets(type) {
        const listContainer = document.getElementById('assetManagerList');
        if (!listContainer) return;

        const uploadSection = document.getElementById('assetUploadSection');
        if (uploadSection) uploadSection.style.display = 'block';

        try {
            const allRaw = await getDb().getAll();
            const all = (type === 'visuals')
                ? allRaw.filter(asset => {
                    if (!asset) return false;
                    const mimeLower = String(asset.mime || '').toLowerCase();
                    const idStr = String(asset.id || '');
                    return !mimeLower.startsWith('audio/') && !idStr.startsWith('rec_');
                })
                : allRaw;
            all.sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0));

            const assetsMod = root.mNotes && root.mNotes.ui && root.mNotes.ui.assets;
            if (assetsMod && typeof assetsMod.renderManagerList === 'function') {
                const mapped = all.map(asset => {
                    const extLower = String(asset.ext || '').toLowerCase();
                    const mimeLower = String(asset.mime || '').toLowerCase();
                    const isImg = mimeLower.startsWith('image/');
                    const isAbc = extLower === 'abc' || mimeLower.includes('abc') || /\.abc$/i.test(String(asset.name || ''));
                    return {
                        id: asset.id,
                        custom_name: asset.name,
                        file_url: `${LOCAL_URI_PREFIX}${asset.id}`,
                        file_type: isImg ? 'image' : (isAbc ? 'score' : 'document'),
                        mime: asset.mime || '',
                        ext: asset.ext || '',
                        size: asset.size || 0,
                        created_at: asset.created_at || '',
                        is_local_solo: true
                    };
                });
                assetsMod.renderManagerList(mapped);
                return;
            }

            if (all.length === 0) {
                const emptyMsg = typeof t === 'function' ? t('solo_local_no_files', 'Δεν βρέθηκαν τοπικές παρτιτούρες.') : 'Δεν βρέθηκαν τοπικές παρτιτούρες.';
                listContainer.innerHTML = `<div class="empty-state">${escapeHtml(emptyMsg)}</div>`;
                return;
            }

            listContainer.innerHTML = all.map(asset => {
                const extLower = String(asset.ext || '').toLowerCase();
                const mimeLower = String(asset.mime || '').toLowerCase();
                const isImg = mimeLower.startsWith('image/');
                const isAbc = extLower === 'abc' || mimeLower.includes('abc') || /\.abc$/i.test(String(asset.name || ''));
                const iconClass = isImg ? 'fas fa-image' : (isAbc ? 'fas fa-file-code' : 'fas fa-file-pdf');
                const uri = `${LOCAL_URI_PREFIX}${asset.id}`;
                const safeNameJs = escapeJsStr(asset.name);
                const safeUriJs = escapeJsStr(uri);
                const safeIdJs = escapeJsStr(asset.id);
                const ttlDl = escapeHtml(typeof t === 'function' ? t('btn_download', 'Λήψη') : 'Λήψη');
                const ttlAtt = escapeHtml(typeof t === 'function' ? t('solo_attach_to_song', 'Σύνδεση με το τραγούδι') : 'Σύνδεση με το τραγούδι');
                const ttlDel = escapeHtml(typeof t === 'function' ? t('btn_delete_permanent', 'Οριστική Διαγραφή') : 'Οριστική Διαγραφή');

                return `
                    <div class="modal-row">
                        <span class="am-row-icon"><i class="${iconClass}"></i></span>
                        <span class="am-row-name">${escapeHtml(asset.name)}</span>
                        <div class="am-row-actions">
                            <button onclick="downloadAssetLocal('${safeUriJs}', '${safeNameJs}')" class="play-mini-btn" title="${ttlDl}" style="color: #28a745; border-color: #28a745;">
                                <i class="fas fa-download"></i>
                            </button>
                            <button onclick="attachExistingAsset('${safeNameJs}', '${safeUriJs}')" class="add-mini-btn" title="${ttlAtt}">
                                <i class="fas fa-link"></i>
                            </button>
                            <button onclick="deleteAssetFromLibrary('${safeIdJs}', '${safeUriJs}', '${safeNameJs}')" class="play-mini-btn" style="color: #dc3545; border-color: #dc3545;" title="${ttlDel}">
                                <i class="fas fa-trash"></i>
                            </button>
                        </div>
                    </div>
                `;
            }).join('');
        } catch (err) {
            const errLbl = escapeHtml(typeof t === 'function' ? t('lbl_error', 'Σφάλμα:') : 'Σφάλμα:');
            listContainer.innerHTML = `<div class="empty-state" style="color:red;">${errLbl} ${escapeHtml(err.message)}</div>`;
        }
    }

    async function soloHandleUpload(inputElement) {
        const file = inputElement && inputElement.files && inputElement.files[0];
        if (!file) return;

        const targetSongId = root.currentSongId;
        const lib = Array.isArray(root.library) ? root.library : [];
        const targetSong = lib.find(s => s.id === targetSongId);
        if (!targetSong) {
            notify('Επιλέξτε τραγούδι πρώτα! / Select a song first!', 'warning');
            inputElement.value = '';
            return;
        }

        const mediaCheck = canSongAddMedia(targetSong, lib);
        if (!mediaCheck.allowed) {
            inputElement.value = '';
            if (root.mNotes && root.mNotes.ui && root.mNotes.ui.assets &&
                typeof root.mNotes.ui.assets.closeManager === 'function') {
                root.mNotes.ui.assets.closeManager();
            }
            if (typeof root.onSongLimitReached === 'function') {
                root.onSongLimitReached('media_limit', mediaCheck);
            } else {
                notify(tr('solo_media_limit_reached', 'Έφτασες το όριο αρχείων & ηχογραφήσεων (3 τραγούδια) της δωρεάν έκδοσης.'), 'warning');
            }
            return;
        }

        const currentAttachments = Array.isArray(targetSong.attachments) ? targetSong.attachments : [];
        if (currentAttachments.length >= MAX_ATTACHMENTS_PER_SONG) {
            notify(`Έχετε φτάσει το μέγιστο όριο των ${MAX_ATTACHMENTS_PER_SONG} συνημμένων ανά τραγούδι.`, 'error');
            inputElement.value = '';
            return;
        }

        let validatedKind;
        try {
            validatedKind = await validateSoloUploadFile(file);
        } catch (valErr) {
            notify(valErr.message || 'Μη έγκυρο αρχείο.', 'error');
            inputElement.value = '';
            return;
        }

        const defaultName = file.name.replace(/\.[^/.]+$/, '');
        let customName = defaultName;
        if (typeof root.mPrompt === 'function') {
            customName = await root.mPrompt('Όνομα Αρχείου / File Name:', defaultName);
            if (customName === null) {
                inputElement.value = '';
                return;
            }
        }
        if (String(customName).trim() === '') customName = 'Untitled Asset';

        try {
            const saveRes = await saveLocalAttachmentForSong({
                file,
                name: customName,
                song: targetSong,
                saveSongFn: root.saveSong,
                validatedKind
            });

            if (root.currentSongId === targetSongId && typeof root.renderAttachmentsList === 'function') {
                root.renderAttachmentsList(targetSong.attachments);
            }
            if (saveRes && saveRes.attachment && validatedKind.kind === 'abc' &&
                typeof root.onScoreAttachmentAdded === 'function') {
                root.onScoreAttachmentAdded(targetSongId, saveRes.attachment);
            }
            if (root.mNotes && root.mNotes.ui && root.mNotes.ui.assets &&
                typeof root.mNotes.ui.assets.closeManager === 'function') {
                root.mNotes.ui.assets.closeManager();
            }
            soloUpdateMediaLimitUI();
            notify(`Επιτυχία! Το '${customName}' αποθηκεύτηκε τοπικά.`, 'success');
        } catch (err) {
            if (err && err.code === 'SOLO_MEDIA_LIMIT' && typeof root.onSongLimitReached === 'function') {
                root.onSongLimitReached('media_limit', err.mediaCheck);
            } else {
                notify(err.message || 'Αποτυχία αποθήκευσης αρχείου.', 'error');
            }
        } finally {
            inputElement.value = '';
        }
    }

    async function soloDeleteFromLibrary(assetId, fileUrl, assetName) {
        const msg = `Οριστική διαγραφή του "${assetName || assetId}" από τη συσκευή;`;
        const confirmed = typeof root.mConfirm === 'function'
            ? await root.mConfirm(msg, true)
            : (typeof confirm === 'function' ? confirm(msg) : false);
        if (!confirmed) return;

        try {
            await getDb().delete(assetId);
            revokeCachedUrl(assetId);

            const targetUri = fileUrl || `${LOCAL_URI_PREFIX}${assetId}`;
            const lib = Array.isArray(root.library) ? root.library : [];
            let changed = false;
            lib.forEach(song => {
                if (!song || !Array.isArray(song.attachments)) return;
                const before = song.attachments.length;
                song.attachments = song.attachments.filter(a => a && a.asset_id !== assetId && a.url !== targetUri);
                if (song.attachments.length !== before) {
                    changed = true;
                    if (typeof root.saveSong === 'function') root.saveSong(song);
                }
            });

            if (changed && root.currentSongId) {
                const cur = lib.find(s => s.id === root.currentSongId);
                if (cur && typeof root.renderAttachmentsList === 'function') {
                    root.renderAttachmentsList(cur.attachments || []);
                }
            }

            soloUpdateMediaLimitUI();
            notify('Το αρχείο διαγράφηκε.', 'success');
            soloLoadUserAssets('visuals');
        } catch (err) {
            notify('Αποτυχία διαγραφής.', 'error');
        }
    }

    async function soloDownloadAsset(fileUrl, fileName) {
        if (!fileUrl) return;
        if (!beforeOpenAttachmentUrl(fileUrl, fileName)) return;
        if (!isLocalAssetUrl(fileUrl)) return;

        try {
            const id = extractAssetId(fileUrl);
            const record = id ? await getDb().get(id) : null;
            if (!record || !record.blob) {
                notify(`Το αρχείο "${fileName || id}" δεν βρέθηκε σε αυτή τη συσκευή.`, 'warning');
                return;
            }
            const ext = record.ext ? `.${record.ext}` : '';
            const base = fileName || record.name || 'attachment';
            const finalName = base.endsWith(ext) ? base : `${base}${ext}`;

            const blobUrl = URL.createObjectURL(record.blob);
            const a = document.createElement('a');
            a.style.display = 'none';
            a.href = blobUrl;
            a.download = finalName;
            document.body.appendChild(a);
            a.click();
            setTimeout(() => {
                URL.revokeObjectURL(blobUrl);
                if (a.parentNode) a.parentNode.removeChild(a);
            }, 100);
        } catch (err) {
            notify('Αποτυχία λήψης αρχείου.', 'error');
        }
    }

    async function soloGetAssetsStats() {
        try {
            const all = await getDb().getAll();
            let totalBytes = 0;
            for (const rec of all) {
                totalBytes += Number(rec && rec.size) || 0;
            }
            return { count: all.length, totalBytes };
        } catch (_) {
            return { count: 0, totalBytes: 0 };
        }
    }

    async function soloUpdateSettingsAssetsStatus(el) {
        if (!el) return;
        const stats = await soloGetAssetsStats();
        const mb = (stats.totalBytes / 1048576).toFixed(1);
        const existing = el.querySelector('.solo-assets-stat');
        const label = ` · Παρτιτούρες: ${stats.count} αρχεία (${mb} MB)`;
        if (existing) {
            existing.textContent = label;
        } else {
            const span = document.createElement('span');
            span.className = 'solo-assets-stat';
            span.textContent = label;
            el.appendChild(span);
        }
    }

    function ensureStatusEl(id, parent, insertBeforeEl, insertAfterEl) {
        if (typeof document === 'undefined') return null;
        let el = document.getElementById(id);
        if (!el && parent) {
            el = document.createElement('div');
            el.id = id;
            el.className = 'solo-media-limit-status';
            if (insertBeforeEl && insertBeforeEl.parentNode === parent) {
                parent.insertBefore(el, insertBeforeEl);
            } else if (insertAfterEl && insertAfterEl.parentNode === parent) {
                parent.insertBefore(el, insertAfterEl.nextSibling);
            } else {
                parent.appendChild(el);
            }
        }
        return el;
    }

    function setVisualsButtonLockUi(btnVis, locked) {
        if (!btnVis) return;
        let badge = btnVis.querySelector('.solo-lock-badge');
        if (locked) {
            btnVis.classList.add('solo-media-locked');
            btnVis.setAttribute('data-solo-locked', '1');
            if (!badge) {
                badge = document.createElement('span');
                badge.className = 'solo-lock-badge';
                badge.setAttribute('aria-hidden', 'true');
                badge.textContent = '🔒 ';
                btnVis.insertBefore(badge, btnVis.firstChild);
            }
            const lbl = tr('ttl_visuals_locked_free', 'Παρτιτούρες & Αρχεία (Όριο δωρεάν έκδοσης: 3 τραγούδια)');
            btnVis.setAttribute('title', lbl);
            btnVis.setAttribute('aria-label', lbl);
        } else {
            btnVis.classList.remove('solo-media-locked');
            btnVis.removeAttribute('data-solo-locked');
            if (badge) badge.remove();
            btnVis.removeAttribute('title');
            btnVis.removeAttribute('aria-label');
        }
    }

    function setRecordButtonLockUi(btnRec, locked) {
        if (!btnRec) return;
        let lockEl = btnRec.querySelector('.solo-rec-lock');
        if (locked) {
            btnRec.classList.add('solo-media-locked');
            btnRec.setAttribute('data-solo-locked', '1');
            if (!lockEl) {
                lockEl = document.createElement('span');
                lockEl.className = 'solo-rec-lock';
                lockEl.setAttribute('aria-hidden', 'true');
                lockEl.textContent = '🔒';
                btnRec.appendChild(lockEl);
            }
            const lbl = tr('ttl_rec_locked_free', 'Εγγραφή (Όριο δωρεάν έκδοσης: 3 τραγούδια)');
            btnRec.setAttribute('title', lbl);
            btnRec.setAttribute('aria-label', lbl);
        } else {
            btnRec.classList.remove('solo-media-locked');
            btnRec.removeAttribute('data-solo-locked');
            if (lockEl) lockEl.remove();
            const normLbl = tr('ttl_rec_start', 'Εγγραφή');
            btnRec.setAttribute('title', normLbl);
            btnRec.setAttribute('aria-label', normLbl);
        }
    }

    function soloUpdateMediaLimitUI() {
        if (typeof document === 'undefined' || !document.body) return;
        const btnVis = document.getElementById('btnAddVisuals');
        const visParent = btnVis ? btnVis.parentNode : null;
        const statusVis = ensureStatusEl('soloMediaLimitStatus', visParent, btnVis, null);

        const btnRec = document.getElementById('btnRecord');
        const audioGroup = document.querySelector('#drawerAudioHub .rec-compact-content');
        const recPlate = audioGroup ? audioGroup.querySelector('.rec-organ-plate') : null;
        const statusAudio = ensureStatusEl('soloAudioLimitStatus', audioGroup, null, recPlate);

        const isSoloEd = (typeof root.currentEdition === 'function')
            ? root.currentEdition() === 'solo'
            : (root.MNOTES_EDITION === 'solo');
        if (!isSoloEd) {
            if (statusVis) statusVis.style.display = 'none';
            if (statusAudio) statusAudio.style.display = 'none';
            setVisualsButtonLockUi(btnVis, false);
            setRecordButtonLockUi(btnRec, false);
            return;
        }

        const state = canSongAddMedia(root.currentSongId);
        if (state.isPaid) {
            if (statusVis) statusVis.style.display = 'none';
            if (statusAudio) statusAudio.style.display = 'none';
            setVisualsButtonLockUi(btnVis, false);
            setRecordButtonLockUi(btnRec, false);
            return;
        }

        const statusText = tr('solo_media_limit_status', 'Αρχεία & ηχογραφήσεις: {used} από {max} τραγούδια')
            .replace('{used}', String(state.used))
            .replace('{max}', String(state.max));

        if (statusVis) {
            statusVis.textContent = statusText;
            statusVis.style.display = '';
        }
        if (statusAudio) {
            statusAudio.textContent = statusText;
            statusAudio.style.display = '';
        }

        const locked = !state.allowed;
        setVisualsButtonLockUi(btnVis, locked);
        setRecordButtonLockUi(btnRec, locked);
    }

    // Export hooks onto root (window) and CommonJS
    const api = {
        DB_NAME,
        DB_VERSION,
        STORE_NAME,
        MAX_IMAGE_DIM,
        IMAGE_QUALITY,
        IMAGE_OUTPUT_MIME,
        MAX_IMAGE_INPUT_BYTES,
        MAX_PDF_BYTES,
        MAX_ABC_BYTES,
        MAX_ATTACHMENTS_PER_SONG,
        MAX_SONGS_WITH_MEDIA_FREE,
        LOCAL_URI_PREFIX,
        QUOTA_ERROR_MSG,
        isSupabaseUrl,
        isLocalAssetUrl,
        extractAssetId,
        isQuotaError,
        songHasMedia,
        countSongsWithMedia,
        isFullSoloEdition,
        canSongAddMedia,
        isValidAbcText,
        validateSoloUploadFile,
        setDbAdapter,
        getDbAdapter: () => customDbAdapter || browserDbAdapter,
        resetDbAdapter,
        setImageCompressor,
        resetImageCompressor,
        compressImage,
        saveLocalAttachmentForSong,
        collectReferencedAssetIds,
        cleanupUnreferencedAssets,
        soloCleanupSongAssets,
        soloOnDetachAttachment,
        soloPruneOrphanAssets,
        beforeOpenAttachmentUrl,
        resolveAttachmentUrl,
        soloGetLocalAssetArrayBuffer,
        soloGetLocalAssetText,
        soloOpenAssetManager,
        soloLoadUserAssets,
        soloHandleUpload,
        soloDeleteFromLibrary,
        soloDownloadAsset,
        soloGetAssetsStats,
        soloUpdateSettingsAssetsStatus,
        soloUpdateMediaLimitUI
    };

    root.SoloLocalAssets = api;
    root.beforeOpenAttachmentUrl = beforeOpenAttachmentUrl;
    root.resolveAttachmentUrl = resolveAttachmentUrl;
    root.soloGetLocalAssetArrayBuffer = soloGetLocalAssetArrayBuffer;
    root.soloGetLocalAssetText = soloGetLocalAssetText;
    root.soloOpenAssetManager = soloOpenAssetManager;
    root.soloLoadUserAssets = soloLoadUserAssets;
    root.soloHandleUpload = soloHandleUpload;
    root.soloDeleteFromLibrary = soloDeleteFromLibrary;
    root.soloOnDetachAttachment = soloOnDetachAttachment;
    root.soloDownloadAsset = soloDownloadAsset;
    root.soloCleanupSongAssets = soloCleanupSongAssets;
    root.soloPruneOrphanAssets = soloPruneOrphanAssets;
    root.soloGetAssetsStats = soloGetAssetsStats;
    root.soloUpdateSettingsAssetsStatus = soloUpdateSettingsAssetsStatus;
    root.soloCheckCanAddMediaForSong = canSongAddMedia;
    root.soloRefreshMediaLimitUI = soloUpdateMediaLimitUI;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
