/**
 * Upload Manager — ενιαία πολιτική και ροή μεταφόρτωσης αρχείων (mNotes Pro & mStudio)
 *
 * Καθιστά ένα μοναδικό σημείο αλήθειας (UPLOAD_POLICY) για:
 *  - Επιτρεπτούς τύπους & επεκτάσεις ανά kind ('audio' | 'image' | 'pdf' | 'abc' | 'rhythm')
 *  - Ρητό contentType συμβατό με τη λίστα του bucket (audio_files / user_assets)
 *  - Όρια μεγέθους εισόδου & συμπίεση εικόνων (1600 px, JPEG 0.80)
 *  - Έλεγχο συνολικού χώρου χρήστη (fetchUserStorageBytes + getUserLimits)
 *  - cacheControl '31536000' για σταθερά αρχεία & '60' για αρχεία που διορθώνονται (ABC / ρυθμοί)
 */
(function (root) {
    'use strict';

    const MB = 1024 * 1024;
    const BUCKET = 'audio_files';
    const DEFAULT_CACHE_CONTROL = '31536000';
    const EDITABLE_CACHE_CONTROL = '60';

    const ALLOWED_SERVER_MIMES = [
        'audio/*',
        'image/jpeg',
        'image/png',
        'image/webp',
        'image/gif',
        'application/pdf',
        'application/json',
        'text/plain',
        'application/octet-stream'
    ];

    const UPLOAD_POLICY = {
        bucket: BUCKET,
        defaultCacheControl: DEFAULT_CACHE_CONTROL,
        editableCacheControl: EDITABLE_CACHE_CONTROL,
        bucketMaxBytes: 25 * MB,
        allowedServerMimes: ALLOWED_SERVER_MIMES.slice(),
        imageCompression: {
            maxDim: 1600,
            quality: 0.8,
            outputMime: 'image/jpeg',
            outputExt: 'jpg'
        },
        kinds: {
            audio: {
                kind: 'audio',
                extensions: ['mp3', 'wav', 'm4a', 'webm', 'ogg', 'aac'],
                mimePrefixes: ['audio/'],
                contentTypeByExt: {
                    mp3: 'audio/mpeg',
                    wav: 'audio/wav',
                    m4a: 'audio/mp4',
                    webm: 'audio/webm',
                    ogg: 'audio/ogg',
                    aac: 'audio/aac'
                },
                defaultContentType: 'audio/mpeg',
                maxInputBytes: 25 * MB,
                compress: false,
                cacheControl: DEFAULT_CACHE_CONTROL,
                editableCacheControl: null,
                dbFileType: 'audio'
            },
            image: {
                kind: 'image',
                extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'heic', 'heif'],
                mimePrefixes: ['image/'],
                defaultContentType: 'image/jpeg',
                maxInputBytes: 25 * MB,
                compress: true,
                cacheControl: DEFAULT_CACHE_CONTROL,
                editableCacheControl: null,
                dbFileType: 'document'
            },
            pdf: {
                kind: 'pdf',
                extensions: ['pdf'],
                exactMimes: ['application/pdf'],
                defaultContentType: 'application/pdf',
                maxInputBytes: 10 * MB,
                compress: false,
                cacheControl: DEFAULT_CACHE_CONTROL,
                editableCacheControl: null,
                dbFileType: 'document'
            },
            abc: {
                kind: 'abc',
                extensions: ['abc'],
                exactMimes: ['text/plain', 'text/vnd.abc', 'application/x-abc'],
                defaultContentType: 'text/plain',
                maxInputBytes: 5 * MB,
                compress: false,
                cacheControl: EDITABLE_CACHE_CONTROL,
                editableCacheControl: EDITABLE_CACHE_CONTROL,
                dbFileType: 'score'
            },
            rhythm: {
                kind: 'rhythm',
                extensions: ['mnr', 'mnrythm'],
                exactMimes: ['application/json', 'application/x-mnotes-rhythm+json'],
                defaultContentType: 'application/json',
                maxInputBytes: 5 * MB,
                compress: false,
                cacheControl: EDITABLE_CACHE_CONTROL,
                editableCacheControl: EDITABLE_CACHE_CONTROL,
                dbFileType: 'rhythm'
            }
        }
    };

    const EXTENSION_TO_KIND = {};
    Object.keys(UPLOAD_POLICY.kinds).forEach((k) => {
        UPLOAD_POLICY.kinds[k].extensions.forEach((ext) => {
            EXTENSION_TO_KIND[ext] = k;
        });
    });

    let _customCompressor = null;
    let _lastTimestamp = 0;

    function tr(key, fallback) {
        if (typeof root.t === 'function') return root.t(key, fallback);
        if (typeof t === 'function') return t(key, fallback);
        return fallback || key;
    }

    function createUploadError(code, message, cause) {
        const err = new Error(message);
        err.code = code;
        if (cause) err.cause = cause;
        return err;
    }

    function notifyError(msg, opts) {
        if (opts && opts.silent) return;
        const mode = opts && opts.notifyMode;
        const dialog = root.mDialog || (typeof mDialog !== 'undefined' ? mDialog : null);
        const toastFn = root.showToast || (typeof showToast === 'function' ? showToast : null);

        if (mode === 'dialog' && dialog && typeof dialog.alert === 'function') {
            dialog.alert({ tone: 'danger', message: String(msg || '') });
            return;
        }
        if (typeof toastFn === 'function') {
            toastFn(String(msg || ''), 'error');
            return;
        }
        if (dialog && typeof dialog.alert === 'function') {
            dialog.alert({ tone: 'danger', message: String(msg || '') });
        }
    }

    function failWith(code, message, opts, cause) {
        const err = createUploadError(code, message, cause);
        notifyError(message, opts);
        err._handled = true;
        throw err;
    }

    function getBaseMime(rawMime) {
        return String(rawMime || '').split(';')[0].trim().toLowerCase();
    }

    function getExtension(filename) {
        const clean = String(filename || '').trim();
        if (!clean || !clean.includes('.')) return '';
        const ext = clean.split('.').pop().toLowerCase();
        return /^[a-z0-9]{1,10}$/.test(ext) ? ext : '';
    }

    function sanitizeBaseName(name) {
        const stripped = String(name || '')
            .replace(/\.[^/.]+$/, '')
            .replace(/[^a-zA-Z0-9_-]/g, '_')
            .replace(/_+/g, '_')
            .replace(/^_+|_+$/g, '');
        return (stripped || 'file').slice(0, 60);
    }

    function nextUniqueTimestamp() {
        const now = Date.now();
        _lastTimestamp = now > _lastTimestamp ? now : (_lastTimestamp + 1);
        return _lastTimestamp;
    }

    function buildUniqueStorageFilename(displayName, ext) {
        const ts = nextUniqueTimestamp();
        const safe = sanitizeBaseName(displayName);
        return ext ? `Asset_${ts}_${safe}.${ext}` : `Asset_${ts}_${safe}`;
    }

    function isAllowedServerMime(mime) {
        const base = getBaseMime(mime);
        if (!base) return false;
        if (base.startsWith('audio/')) return /^audio\/[a-z0-9.+-]+$/.test(base);
        return ALLOWED_SERVER_MIMES.includes(base);
    }

    function inferKindFromMime(rawMime) {
        const mime = getBaseMime(rawMime);
        if (!mime) return null;
        if (mime.startsWith('image/')) return 'image';
        if (mime.startsWith('audio/')) return 'audio';
        if (mime === 'application/pdf') return 'pdf';
        if (mime === 'application/json' || mime === 'application/x-mnotes-rhythm+json') return 'rhythm';
        if (mime === 'text/vnd.abc' || mime === 'application/x-abc') return 'abc';
        return null;
    }

    function resolveUploadKind(file, opts) {
        const requestedKind = opts && opts.kind ? String(opts.kind).trim().toLowerCase() : 'auto';
        const allowedKinds = (opts && Array.isArray(opts.allowedKinds) && opts.allowedKinds.length > 0)
            ? opts.allowedKinds
            : null;
        const filename = (opts && opts.filename) || (file && file.name) || '';
        const ext = getExtension(filename);
        const rawMime = getBaseMime(file && file.type);

        // Αν υπάρχει γνωστή επέκταση, την εμπιστευόμαστε πρώτα (.abc, .mnr, κ.λπ.)
        let detectedKind = ext ? (EXTENSION_TO_KIND[ext] || null) : null;

        // Άγνωστη ρητή επέκταση (π.χ. .exe, .txt, .html) → απόρριψη
        if (ext && !detectedKind) {
            return { ok: false, ext, kind: null, reason: 'unknown_extension' };
        }

        // Αν δεν υπάρχει επέκταση (π.χ. Blob ηχογράφησης/συγγραφέα ή URL χωρίς κατάληξη)
        if (!detectedKind) {
            const byMime = inferKindFromMime(rawMime);
            if (requestedKind && requestedKind !== 'auto') {
                const policy = UPLOAD_POLICY.kinds[requestedKind];
                if (!policy) return { ok: false, ext, kind: null, reason: 'invalid_requested_kind' };
                const mimeMatchesRequested = !rawMime ||
                    byMime === requestedKind ||
                    (policy.exactMimes && policy.exactMimes.includes(rawMime));
                if (!mimeMatchesRequested) {
                    return { ok: false, ext, kind: null, reason: 'mime_mismatch' };
                }
                detectedKind = requestedKind;
            } else {
                detectedKind = byMime;
            }
        }

        if (!detectedKind || !UPLOAD_POLICY.kinds[detectedKind]) {
            return { ok: false, ext, kind: null, reason: 'undetected' };
        }

        if (requestedKind && requestedKind !== 'auto' && detectedKind !== requestedKind) {
            return { ok: false, ext, kind: detectedKind, reason: 'kind_mismatch' };
        }

        if (allowedKinds && !allowedKinds.includes(detectedKind)) {
            return { ok: false, ext, kind: detectedKind, reason: 'kind_not_allowed' };
        }

        return { ok: true, ext, kind: detectedKind, policy: UPLOAD_POLICY.kinds[detectedKind] };
    }

    function resolveExplicitContentType(kind, file, ext) {
        const policy = UPLOAD_POLICY.kinds[kind];
        if (!policy) return 'application/octet-stream';
        if (kind === 'image') return UPLOAD_POLICY.imageCompression.outputMime;
        if (kind === 'pdf') return 'application/pdf';
        if (kind === 'abc') return 'text/plain';
        if (kind === 'rhythm') return 'application/json';
        if (kind === 'audio') {
            if (ext && policy.contentTypeByExt[ext]) {
                return policy.contentTypeByExt[ext];
            }
            const baseMime = getBaseMime(file && file.type);
            if (baseMime && isAllowedServerMime(baseMime) && baseMime.startsWith('audio/')) {
                return baseMime;
            }
            return policy.defaultContentType;
        }
        return 'application/octet-stream';
    }

    function compressImageBrowser(file, opts) {
        const cfg = UPLOAD_POLICY.imageCompression;
        const maxDim = (opts && opts.maxDim) || cfg.maxDim;
        const quality = (opts && opts.quality) || cfg.quality;

        return new Promise((resolve, reject) => {
            if (typeof Image === 'undefined' || typeof document === 'undefined' || typeof FileReader === 'undefined') {
                reject(createUploadError('COMPRESS_UNAVAILABLE', tr('upload_err_image_decode', 'Δεν ήταν δυνατή η ανάγνωση ή συμπίεση της εικόνας.')));
                return;
            }

            const reader = new FileReader();
            reader.onerror = () => reject(createUploadError('IMAGE_READ_ERROR', tr('upload_err_image_decode', 'Δεν ήταν δυνατή η ανάγνωση ή συμπίεση της εικόνας.')));
            reader.onload = function (e) {
                const img = new Image();
                img.onerror = () => reject(createUploadError('IMAGE_DECODE_ERROR', tr('upload_err_image_decode', 'Δεν ήταν δυνατή η ανάγνωση ή συμπίεση της εικόνας.')));
                img.onload = function () {
                    const srcW = img.naturalWidth || img.width;
                    const srcH = img.naturalHeight || img.height;
                    if (!srcW || !srcH) {
                        reject(createUploadError('IMAGE_DIMENSIONS_ERROR', tr('upload_err_image_decode', 'Δεν ήταν δυνατή η ανάγνωση ή συμπίεση της εικόνας.')));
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
                        reject(createUploadError('CANVAS_ERROR', tr('upload_err_image_decode', 'Δεν ήταν δυνατή η ανάγνωση ή συμπίεση της εικόνας.')));
                        return;
                    }

                    // Λευκό φόντο για διαφανή PNG/WebP/GIF πριν την εξαγωγή σε JPEG
                    ctx.fillStyle = '#FFFFFF';
                    ctx.fillRect(0, 0, targetW, targetH);
                    ctx.drawImage(img, 0, 0, targetW, targetH);

                    canvas.toBlob(function (blob) {
                        canvas.width = 0;
                        canvas.height = 0;
                        if (!blob) {
                            reject(createUploadError('IMAGE_ENCODE_ERROR', tr('upload_err_image_decode', 'Δεν ήταν δυνατή η ανάγνωση ή συμπίεση της εικόνας.')));
                            return;
                        }
                        resolve({
                            blob,
                            mime: cfg.outputMime,
                            ext: cfg.outputExt,
                            width: targetW,
                            height: targetH,
                            size: blob.size
                        });
                    }, cfg.outputMime, quality);
                };
                img.src = e.target.result;
            };
            reader.readAsDataURL(file);
        });
    }

    async function compressImage(file, opts) {
        const fn = (opts && opts.compressImageFn) || _customCompressor;
        if (typeof fn === 'function') {
            return fn(file, {
                maxDim: UPLOAD_POLICY.imageCompression.maxDim,
                quality: UPLOAD_POLICY.imageCompression.quality,
                outputMime: UPLOAD_POLICY.imageCompression.outputMime
            });
        }
        return compressImageBrowser(file, opts);
    }

    function setImageCompressor(fn) {
        _customCompressor = typeof fn === 'function' ? fn : null;
    }

    function resetImageCompressor() {
        _customCompressor = null;
    }

    function isServerRejectionError(err) {
        if (!err) return false;
        const status = Number(err.statusCode || err.status || 0);
        if (status === 413 || status === 415 || status === 403) return true;
        const msg = String(err.message || err.error || '').toLowerCase();
        return /413|payload too large|maximum allowed size|exceeded.*size|mime|unsupported.*type|not supported|row-level security|rls|permission denied|unauthorized/i.test(msg);
    }

    function formatUploadErrorMessage(err) {
        if (isServerRejectionError(err)) {
            return tr('upload_err_server_rejected', 'Ο server απέρριψε το αρχείο (μέγεθος ή τύπος).');
        }
        const reason = (err && err.message) ? err.message : String(err || '');
        return tr('upload_err_failed', 'Η μεταφόρτωση απέτυχε: {reason}').replace('{reason}', reason);
    }

    function getByteLength(blob) {
        if (!blob) return 0;
        if (typeof blob.size === 'number') return blob.size;
        if (typeof blob.byteLength === 'number') return blob.byteLength;
        if (typeof blob.length === 'number') return blob.length;
        return 0;
    }

    function getClient(opts) {
        if (opts && opts.supabaseClient) return opts.supabaseClient;
        if (root.supabaseClient) return root.supabaseClient;
        if (typeof supabaseClient !== 'undefined') return supabaseClient;
        return null;
    }

    async function resolveUserId(opts, client) {
        if (opts && opts.userId) return opts.userId;
        const cu = root.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null);
        if (cu && cu.id) return cu.id;
        if (client && client.auth && typeof client.auth.getSession === 'function') {
            try {
                const res = await client.auth.getSession();
                const uid = res && res.data && res.data.session && res.data.session.user && res.data.session.user.id;
                if (uid) return uid;
            } catch (_) { /* ignore */ }
        }
        return null;
    }

    async function getUsedBytes(userId, opts) {
        const fn = (opts && opts.fetchUserStorageBytesFn)
            || root.fetchUserStorageBytes
            || (typeof fetchUserStorageBytes === 'function' ? fetchUserStorageBytes : null);
        if (typeof fn !== 'function') {
            const missingErr = new Error('fetchUserStorageBytes is unavailable');
            console.warn('[UploadManager] Quota check failed:', missingErr.message);
            failWith(
                'QUOTA_CHECK_FAILED',
                tr('upload_err_quota_check', 'Δεν ήταν δυνατός ο έλεγχος του διαθέσιμου χώρου. Δοκίμασε ξανά.'),
                opts,
                missingErr
            );
        }
        try {
            const bytes = await fn(userId);
            if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) {
                throw new Error('Invalid storage byte count returned');
            }
            return bytes;
        } catch (err) {
            console.warn('[UploadManager] Quota check failed:', (err && err.message) || err);
            failWith(
                'QUOTA_CHECK_FAILED',
                tr('upload_err_quota_check', 'Δεν ήταν δυνατός ο έλεγχος του διαθέσιμου χώρου. Δοκίμασε ξανά.'),
                opts,
                err
            );
        }
    }

    function resolveMaxStorageMB(opts) {
        if (opts && typeof opts.storageLimitMB === 'number') return opts.storageLimitMB;
        const fn = (opts && opts.getUserLimitsFn)
            || root.getUserLimits
            || (typeof getUserLimits === 'function' ? getUserLimits : null);
        if (typeof fn === 'function') {
            const limits = fn();
            if (limits && typeof limits.storageLimitMB === 'number') return limits.storageLimitMB;
        }
        return 0;
    }

    /**
     * Συγχρονικός προέλεγχος πολιτικής (τύπος + μέγιστο μέγεθος εισόδου) πριν από UI prompts.
     */
    function validateUploadCandidate(file, opts) {
        if (!file) {
            failWith('NO_FILE', tr('upload_err_failed', 'Η μεταφόρτωση απέτυχε: {reason}').replace('{reason}', 'No file'), opts);
        }

        const resolution = resolveUploadKind(file, opts);
        if (!resolution.ok) {
            const extLabel = resolution.ext ? ('.' + resolution.ext) : (getBaseMime(file.type) || '?');
            failWith(
                'INVALID_TYPE',
                tr('upload_err_invalid_type', 'Μη επιτρεπτός τύπος αρχείου ({ext}).').replace('{ext}', extLabel),
                opts
            );
        }

        const { kind, ext, policy } = resolution;
        const inputSize = getByteLength(file);
        if (inputSize > policy.maxInputBytes) {
            const sizeMB = (inputSize / MB).toFixed(1);
            const maxMB = Math.round(policy.maxInputBytes / MB);
            failWith(
                'FILE_TOO_LARGE',
                tr('upload_err_too_large', 'Το αρχείο είναι πολύ μεγάλο ({size} MB). Το μέγιστο επιτρεπτό είναι {max} MB.')
                    .replace('{size}', sizeMB)
                    .replace('{max}', String(maxMB)),
                opts
            );
        }

        return { kind, ext, policy };
    }

    /**
     * Κοινή εσωτερική συνάρτηση upload για νέα αρχεία (uploadAsset & package import):
     * συμπίεση εικόνας, ρητός έλεγχος contentType, cacheControl '31536000', storage.upload + getPublicUrl.
     */
    async function uploadPreparedPayload(payload, opts) {
        const client = getClient(opts);
        if (!client || !client.storage) {
            failWith('NO_CLIENT', tr('upload_err_failed', 'Η μεταφόρτωση απέτυχε: {reason}').replace('{reason}', 'No storage client'), opts);
        }

        const storagePath = payload.storagePath;
        const body = payload.body;
        const contentType = payload.contentType;
        const cacheControl = payload.cacheControl || DEFAULT_CACHE_CONTROL;
        const upsert = Boolean(payload.upsert);

        if (!isAllowedServerMime(contentType)) {
            failWith(
                'INVALID_TYPE',
                tr('upload_err_invalid_type', 'Μη επιτρεπτός τύπος αρχείου ({ext}).').replace('{ext}', contentType || '?'),
                opts
            );
        }

        const { error: uploadErr } = await client.storage
            .from(BUCKET)
            .upload(storagePath, body, { contentType, cacheControl, upsert });

        if (uploadErr) {
            const code = isServerRejectionError(uploadErr) ? 'SERVER_REJECTED' : 'UPLOAD_FAILED';
            failWith(code, formatUploadErrorMessage(uploadErr), opts, uploadErr);
        }

        const urlRes = client.storage.from(BUCKET).getPublicUrl(storagePath);
        const publicUrl = urlRes && urlRes.data && urlRes.data.publicUrl;
        if (!publicUrl) {
            failWith('PUBLIC_URL_ERROR', tr('upload_err_failed', 'Η μεταφόρτωση απέτυχε: {reason}').replace('{reason}', 'Missing public URL'), opts);
        }

        return {
            publicUrl,
            storagePath,
            contentType,
            cacheControl,
            size: getByteLength(body)
        };
    }

    /**
     * Προετοιμάζει ένα byte array/Blob για batch upload (π.χ. εισαγωγή πακέτου):
     * αν είναι εικόνα, εφαρμόζει τη συμπίεση 1600px JPEG 0.80 (με fallback σε έγκυρο MIME αν χρειάζεται).
     */
    async function prepareBinaryForStorage(bytesOrBlob, { ext, mime, compressImages = true, allowCompressFallback = true, compressImageFn = null }) {
        let contentType = getBaseMime(mime);
        let finalExt = ext ? String(ext).toLowerCase() : '';
        let body = bytesOrBlob;

        const isImage = (contentType && contentType.startsWith('image/')) || EXTENSION_TO_KIND[finalExt] === 'image';
        if (isImage && compressImages) {
            try {
                const inputBlob = (typeof Blob !== 'undefined' && !(bytesOrBlob instanceof Blob))
                    ? new Blob([bytesOrBlob], { type: contentType || 'image/png' })
                    : bytesOrBlob;
                const compressed = await compressImage(inputBlob, { compressImageFn });
                body = compressed.blob;
                contentType = UPLOAD_POLICY.imageCompression.outputMime;
                finalExt = UPLOAD_POLICY.imageCompression.outputExt;
            } catch (err) {
                if (!allowCompressFallback || !isAllowedServerMime(contentType)) {
                    throw err;
                }
            }
        }

        if (!isAllowedServerMime(contentType)) {
            if (EXTENSION_TO_KIND[finalExt] === 'abc') contentType = 'text/plain';
            else if (EXTENSION_TO_KIND[finalExt] === 'rhythm') contentType = 'application/json';
            else if (EXTENSION_TO_KIND[finalExt] === 'pdf') contentType = 'application/pdf';
            else if (EXTENSION_TO_KIND[finalExt] === 'image') contentType = 'image/jpeg';
            else if (EXTENSION_TO_KIND[finalExt] === 'audio') contentType = UPLOAD_POLICY.kinds.audio.contentTypeByExt[finalExt] || 'audio/mpeg';
            else contentType = 'application/octet-stream';
        }

        return { body, contentType, ext: finalExt };
    }

    /**
     * Ενιαία συνάρτηση μεταφόρτωσης νέου αρχείου:
     * τύπος -> μέγεθος -> συμπίεση/μετατροπή εικόνας -> συνολικός χώρος -> μοναδικό όνομα -> upload -> user_assets -> URL.
     */
    async function uploadAsset(file, options) {
        const opts = options || {};
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            failWith('OFFLINE', tr('upload_err_offline', 'Χρειάζεται σύνδεση για ανέβασμα αρχείου.'), opts);
        }
        const client = getClient(opts);
        const userId = await resolveUserId(opts, client);
        if (!userId) {
            failWith('AUTH_REQUIRED', tr('upload_err_login_required', 'Παρακαλώ συνδεθείτε για να ανεβάσετε αρχεία.'), opts);
        }

        // 1 & 2. Τύπος και μέγιστο μέγεθος εισόδου
        const { kind, ext, policy } = validateUploadCandidate(file, opts);

        // 3. Συμπίεση/μετατροπή εικόνας (GIF/BMP/PNG/WebP/HEIC -> 1600 px, JPEG 0.80)
        let uploadBody = file;
        let finalExt = ext || (kind === 'abc' ? 'abc' : (kind === 'rhythm' ? 'mnr' : (kind === 'pdf' ? 'pdf' : '')));
        let contentType = resolveExplicitContentType(kind, file, ext);

        if (policy.compress) {
            try {
                const compressed = await compressImage(file, opts);
                uploadBody = compressed.blob;
                contentType = UPLOAD_POLICY.imageCompression.outputMime;
                finalExt = UPLOAD_POLICY.imageCompression.outputExt;
            } catch (err) {
                failWith('COMPRESS_FAILED', (err && err.message) || tr('upload_err_image_decode', 'Δεν ήταν δυνατή η ανάγνωση ή συμπίεση της εικόνας.'), opts, err);
            }
        }

        // Έλεγχος τελικού μεγέθους έναντι ορίου bucket (25 MB)
        const finalBytes = getByteLength(uploadBody);
        if (finalBytes > policy.maxInputBytes || finalBytes > UPLOAD_POLICY.bucketMaxBytes) {
            const sizeMB = (finalBytes / MB).toFixed(1);
            const maxMB = Math.round(Math.min(policy.maxInputBytes, UPLOAD_POLICY.bucketMaxBytes) / MB);
            failWith(
                'FILE_TOO_LARGE',
                tr('upload_err_too_large', 'Το αρχείο είναι πολύ μεγάλο ({size} MB). Το μέγιστο επιτρεπτό είναι {max} MB.')
                    .replace('{size}', sizeMB)
                    .replace('{max}', String(maxMB)),
                opts
            );
        }

        // 4. Έλεγχος συνολικού χώρου (fetchUserStorageBytes + όριο πακέτου)
        const maxStorageMB = resolveMaxStorageMB(opts);
        const maxStorageBytes = maxStorageMB * MB;
        const usedBytes = await getUsedBytes(userId, opts);
        if (usedBytes + finalBytes > maxStorageBytes) {
            const neededMB = (finalBytes / MB).toFixed(1);
            const availBytes = Math.max(0, maxStorageBytes - usedBytes);
            const availMB = (availBytes / MB).toFixed(1);
            failWith(
                'QUOTA_EXCEEDED',
                tr('upload_err_quota_exceeded', 'Δεν χωράει στον διαθέσιμο χώρο. Χρειάζονται {needed} MB, διαθέσιμα {available} MB.')
                    .replace('{needed}', neededMB)
                    .replace('{available}', availMB),
                opts
            );
        }

        // 5. Μοναδικό όνομα (Asset_<ώρα>_<όνομα>.<ext>)
        const displayName = (opts.customName && String(opts.customName).trim())
            || (file.name && String(file.name).replace(/\.[^/.]+$/, '').trim())
            || 'Untitled Asset';
        const storageFilename = (opts.storageFilename && String(opts.storageFilename).trim())
            || buildUniqueStorageFilename(displayName, finalExt);
        const storagePath = `${userId}/${storageFilename}`;

        // 6. Upload στο bucket audio_files/<user_id>/ με ρητό contentType και cacheControl πολιτικής
        const uploadCacheControl = policy.cacheControl || DEFAULT_CACHE_CONTROL;
        if (typeof opts.onProgress === 'function') opts.onProgress(20);
        const uploaded = await uploadPreparedPayload({
            storagePath,
            body: uploadBody,
            contentType,
            cacheControl: uploadCacheControl,
            upsert: false
        }, opts);
        if (typeof opts.onProgress === 'function') opts.onProgress(70);

        // 7. Εγγραφή στον πίνακα user_assets
        const normalizedGroupId = (opts.groupId && opts.groupId !== 'personal') ? opts.groupId : null;
        const dbFileType = opts.dbFileType || policy.dbFileType;
        let insertedRow = null;

        if (opts.insertUserAsset !== false) {
            const insertQuery = client
                .from('user_assets')
                .insert([{
                    user_id: userId,
                    group_id: normalizedGroupId,
                    custom_name: displayName,
                    file_url: uploaded.publicUrl,
                    file_type: dbFileType
                }]);
            const res = (insertQuery && typeof insertQuery.select === 'function')
                ? await insertQuery.select('id')
                : await insertQuery;
            if (res && res.error) {
                const code = isServerRejectionError(res.error) ? 'SERVER_REJECTED' : 'DB_INSERT_FAILED';
                failWith(code, formatUploadErrorMessage(res.error), opts, res.error);
            }
            const rows = res && res.data;
            insertedRow = Array.isArray(rows) ? (rows[0] || null) : (rows || null);
        }

        if (typeof opts.onProgress === 'function') opts.onProgress(100);

        // 8. Επιστροφή διεύθυνσης και μεταδεδομένων
        return {
            publicUrl: uploaded.publicUrl,
            storagePath: uploaded.storagePath,
            assetId: insertedRow ? insertedRow.id : null,
            assetRow: insertedRow,
            kind,
            fileType: dbFileType,
            contentType,
            cacheControl: uploadCacheControl,
            size: uploaded.size,
            customName: displayName,
            songId: opts.songId || null,
            groupId: normalizedGroupId
        };
    }

    /**
     * Αποθήκευση αρχείου που διορθώνεται (ABC / ρυθμός):
     * upsert στο ΙΔΙΟ path με ρητό contentType, cacheControl '60' και έλεγχο μεγέθους.
     */
    async function saveEditableAsset(path, blob, options) {
        const opts = options || {};
        const kind = opts.kind ? String(opts.kind).trim().toLowerCase() : '';
        const policy = UPLOAD_POLICY.kinds[kind];
        if (!policy || !policy.editableCacheControl) {
            failWith(
                'INVALID_TYPE',
                tr('upload_err_invalid_type', 'Μη επιτρεπτός τύπος αρχείου ({ext}).').replace('{ext}', kind || '?'),
                opts
            );
        }

        const cleanPath = String(path || '').replace(/^\/+/, '').trim();
        if (!cleanPath || cleanPath.includes('..')) {
            failWith('INVALID_PATH', tr('upload_err_failed', 'Η μεταφόρτωση απέτυχε: {reason}').replace('{reason}', 'Invalid storage path'), opts);
        }

        if (!blob) {
            failWith('NO_FILE', tr('upload_err_failed', 'Η μεταφόρτωση απέτυχε: {reason}').replace('{reason}', 'No data'), opts);
        }

        const sizeBytes = getByteLength(blob);
        if (sizeBytes > policy.maxInputBytes || sizeBytes > UPLOAD_POLICY.bucketMaxBytes) {
            const sizeMB = (sizeBytes / MB).toFixed(1);
            const maxMB = Math.round(Math.min(policy.maxInputBytes, UPLOAD_POLICY.bucketMaxBytes) / MB);
            failWith(
                'FILE_TOO_LARGE',
                tr('upload_err_too_large', 'Το αρχείο είναι πολύ μεγάλο ({size} MB). Το μέγιστο επιτρεπτό είναι {max} MB.')
                    .replace('{size}', sizeMB)
                    .replace('{max}', String(maxMB)),
                opts
            );
        }

        const contentType = resolveExplicitContentType(kind, blob, policy.extensions[0]);
        const cacheControl = policy.editableCacheControl;
        const uploaded = await uploadPreparedPayload({
            storagePath: cleanPath,
            body: blob,
            contentType,
            cacheControl,
            upsert: true
        }, opts);

        return {
            publicUrl: uploaded.publicUrl,
            storagePath: uploaded.storagePath,
            kind,
            contentType,
            cacheControl,
            size: uploaded.size
        };
    }

    const api = {
        UPLOAD_POLICY,
        uploadAsset,
        saveEditableAsset,
        validateUploadCandidate,
        resolveUploadKind,
        resolveExplicitContentType,
        compressImage,
        setImageCompressor,
        resetImageCompressor,
        uploadPreparedPayload,
        prepareBinaryForStorage,
        isAllowedServerMime,
        isServerRejectionError,
        buildUniqueStorageFilename
    };

    if (typeof window !== 'undefined') {
        window.UPLOAD_POLICY = UPLOAD_POLICY;
        window.uploadAsset = uploadAsset;
        window.saveEditableAsset = saveEditableAsset;
        window.UploadManager = api;
    }
    root.UPLOAD_POLICY = UPLOAD_POLICY;
    root.uploadAsset = uploadAsset;
    root.saveEditableAsset = saveEditableAsset;
    root.UploadManager = api;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
