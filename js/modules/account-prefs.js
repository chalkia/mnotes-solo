/**
 * mNotes Account Preferences (Pure Merge, Normalization & Pruning)
 * Shared by browser (window.AccountPrefs) and Node unit tests (module.exports).
 */
(function(root) {
    'use strict';

    var ACCOUNT_PREF_KEYS = [
        'lang',
        'theme',
        'sortMethod',
        'accidentalMode',
        'maxCapo',
        'introLabel',
        'interLabel',
        'showChords',
        'smartScrollOnPlay',
        'scrollDelay',
        'playDelay',
        'playDelayEnabled',
        'playDelaySeconds',
        'hideIntroInter',
        'keyBadgeAction',
        'refFreq',
        'attachmentOpacity',
        'tunerInstrument',
        'metronomePitch',
        'songTiming'
    ];

    var ACCOUNT_PREF_DEFAULTS = {
        lang: 'el',
        theme: 'theme-slate',
        sortMethod: 'modified',
        accidentalMode: 'scale',
        maxCapo: 12,
        introLabel: 'Intro',
        interLabel: 'Inter',
        showChords: true,
        smartScrollOnPlay: true,
        scrollDelay: 10,
        playDelay: 0,
        playDelayEnabled: false,
        playDelaySeconds: 3,
        hideIntroInter: false,
        keyBadgeAction: 'key',
        refFreq: 440,
        attachmentOpacity: 100,
        tunerInstrument: 'chromatic',
        metronomePitch: 800,
        songTiming: {}
    };

    var VALID_THEMES = { 'theme-dark': true, 'theme-slate': true, 'theme-light': true };
    var VALID_SORTS = { 'modified': true, 'alpha': true, 'created': true, 'key': true };
    var VALID_ACC = { 'scale': true, 'sharps': true, 'flats': true };
    var VALID_INSTRUMENTS = {
        'chromatic': true, 'guitar': true, 'bass': true, 'bouzouki': true,
        'lyra': true, 'violin': true, 'mandolin': true, 'oud': true
    };

    function clampInt(val, min, max, fallback) {
        var n = parseInt(val, 10);
        if (!Number.isFinite(n)) return fallback;
        if (n < min) return min;
        if (n > max) return max;
        return n;
    }

    function normalizeLabelStr(val, fallback) {
        var s = String(val == null ? '' : val).trim().slice(0, 16).trim();
        return s || fallback;
    }

    /**
     * Κανονικοποιεί χάρτη songTiming κρατώντας ΜΟΝΟ { learnedStartSec } ανά έγκυρο τραγούδι.
     * Αν δοθεί validSongIds (Set με μέγεθος > 0), αφαιρούνται όσα songId δεν υπάρχουν πια.
     */
    function normalizeSongTimingMap(raw, validSongIds) {
        var out = {};
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
        var hasValidSet = (validSongIds instanceof Set) && validSongIds.size > 0;
        var keys = Object.keys(raw);
        for (var i = 0; i < keys.length; i++) {
            var songId = String(keys[i] || '').trim();
            if (!songId) continue;
            if (hasValidSet && !validSongIds.has(songId)) continue;
            var entry = raw[keys[i]];
            if (!entry || typeof entry !== 'object') continue;
            var sec = Number(entry.learnedStartSec);
            if (!Number.isFinite(sec) || sec <= 0 || sec > 600) continue;
            out[songId] = { learnedStartSec: Math.round(sec * 10) / 10 };
        }
        return out;
    }

    function normalizeAccountPrefValue(key, val, validSongIds) {
        switch (key) {
            case 'lang':
                return (val === 'en') ? 'en' : 'el';
            case 'theme':
                return VALID_THEMES[val] ? val : ACCOUNT_PREF_DEFAULTS.theme;
            case 'sortMethod':
                return VALID_SORTS[val] ? val : ACCOUNT_PREF_DEFAULTS.sortMethod;
            case 'accidentalMode':
                return VALID_ACC[val] ? val : ACCOUNT_PREF_DEFAULTS.accidentalMode;
            case 'maxCapo':
                return clampInt(val, 0, 24, ACCOUNT_PREF_DEFAULTS.maxCapo);
            case 'introLabel':
                return normalizeLabelStr(val, ACCOUNT_PREF_DEFAULTS.introLabel);
            case 'interLabel':
                return normalizeLabelStr(val, ACCOUNT_PREF_DEFAULTS.interLabel);
            case 'showChords':
                return (typeof val === 'boolean') ? val : ACCOUNT_PREF_DEFAULTS.showChords;
            case 'smartScrollOnPlay':
                return (typeof val === 'boolean') ? val : ACCOUNT_PREF_DEFAULTS.smartScrollOnPlay;
            case 'scrollDelay':
                return clampInt(val, 0, 30, ACCOUNT_PREF_DEFAULTS.scrollDelay);
            case 'playDelay':
                return clampInt(val, 0, 15, ACCOUNT_PREF_DEFAULTS.playDelay);
            case 'playDelayEnabled':
                return !!val;
            case 'playDelaySeconds':
                return clampInt(val, 1, 15, ACCOUNT_PREF_DEFAULTS.playDelaySeconds);
            case 'hideIntroInter':
                return !!val;
            case 'keyBadgeAction':
                return (val === 'capo') ? 'capo' : 'key';
            case 'refFreq':
                return clampInt(val, 415, 465, ACCOUNT_PREF_DEFAULTS.refFreq);
            case 'attachmentOpacity':
                return clampInt(val, 0, 100, ACCOUNT_PREF_DEFAULTS.attachmentOpacity);
            case 'tunerInstrument':
                return VALID_INSTRUMENTS[val] ? val : ACCOUNT_PREF_DEFAULTS.tunerInstrument;
            case 'metronomePitch':
                return clampInt(val, 400, 1500, ACCOUNT_PREF_DEFAULTS.metronomePitch);
            case 'songTiming':
                return normalizeSongTimingMap(val, validSongIds);
            default:
                return val;
        }
    }

    function normalizeAccountAppPrefs(raw, validSongIds) {
        var src = (raw && typeof raw === 'object') ? raw : {};
        var out = {};
        for (var i = 0; i < ACCOUNT_PREF_KEYS.length; i++) {
            var k = ACCOUNT_PREF_KEYS[i];
            var hasKey = Object.prototype.hasOwnProperty.call(src, k) && src[k] !== undefined && src[k] !== null;
            out[k] = normalizeAccountPrefValue(k, hasKey ? src[k] : ACCOUNT_PREF_DEFAULTS[k], validSongIds);
        }
        return out;
    }

    function valuesEqual(key, a, b) {
        if (key === 'songTiming') {
            var ka = Object.keys(a || {}).sort();
            var kb = Object.keys(b || {}).sort();
            if (ka.length !== kb.length) return false;
            for (var i = 0; i < ka.length; i++) {
                if (ka[i] !== kb[i]) return false;
                if ((a[ka[i]] && a[ka[i]].learnedStartSec) !== (b[kb[i]] && b[kb[i]].learnedStartSec)) return false;
            }
            return true;
        }
        return a === b;
    }

    function diffAccountPrefs(prevObj, nextObj, keysSubset) {
        var keys = Array.isArray(keysSubset) ? keysSubset : ACCOUNT_PREF_KEYS;
        var patch = {};
        for (var i = 0; i < keys.length; i++) {
            var k = keys[i];
            var prevVal = normalizeAccountPrefValue(k, prevObj ? prevObj[k] : undefined);
            var nextVal = normalizeAccountPrefValue(k, nextObj ? nextObj[k] : undefined);
            if (!valuesEqual(k, prevVal, nextVal)) {
                patch[k] = nextVal;
            }
        }
        return patch;
    }

    /**
     * Συγχώνευση τοπικών και server ρυθμίσεων ανά κλειδί (Last-Write-Wins με χρονοσφραγίδες).
     */
    function mergeAccountPrefs(opts) {
        var o = opts || {};
        var now = (typeof o.nowMs === 'number' && Number.isFinite(o.nowMs) && o.nowMs > 0) ? Math.floor(o.nowMs) : Date.now();
        var validSongIds = o.validSongIds || null;
        var sAppRaw = (o.serverApp && typeof o.serverApp === 'object') ? o.serverApp : {};
        var sTsRaw = (o.serverTs && typeof o.serverTs === 'object') ? o.serverTs : {};
        var lApp = normalizeAccountAppPrefs(o.localApp || {}, validSongIds);
        var lTsRaw = (o.localTs && typeof o.localTs === 'object') ? o.localTs : {};

        var serverHasKeys = Object.keys(sAppRaw).length > 0 || Object.keys(sTsRaw).length > 0;
        var mergedApp = {};
        var mergedTs = {};
        var dirtyKeys = [];
        var downloadedKeys = [];

        if (!serverHasKeys) {
            if (o.skipSeedOnEmptyServer) {
                var cleanDefaults = normalizeAccountAppPrefs(ACCOUNT_PREF_DEFAULTS, validSongIds);
                for (var d = 0; d < ACCOUNT_PREF_KEYS.length; d++) {
                    var dk = ACCOUNT_PREF_KEYS[d];
                    if (!valuesEqual(dk, lApp[dk], cleanDefaults[dk])) downloadedKeys.push(dk);
                }
                return {
                    mergedApp: cleanDefaults,
                    mergedTs: {},
                    shouldUpload: false,
                    dirtyKeys: [],
                    downloadedKeys: downloadedKeys
                };
            }
            for (var i = 0; i < ACCOUNT_PREF_KEYS.length; i++) {
                var kSeed = ACCOUNT_PREF_KEYS[i];
                var seedTs = (typeof lTsRaw[kSeed] === 'number' && lTsRaw[kSeed] > 0) ? Math.floor(lTsRaw[kSeed]) : now;
                mergedApp[kSeed] = lApp[kSeed];
                mergedTs[kSeed] = seedTs;
                dirtyKeys.push(kSeed);
            }
            return {
                mergedApp: mergedApp,
                mergedTs: mergedTs,
                shouldUpload: true,
                dirtyKeys: dirtyKeys,
                downloadedKeys: []
            };
        }

        for (var j = 0; j < ACCOUNT_PREF_KEYS.length; j++) {
            var k = ACCOUNT_PREF_KEYS[j];
            var hasServerVal = Object.prototype.hasOwnProperty.call(sAppRaw, k) && sAppRaw[k] !== undefined && sAppRaw[k] !== null;
            var sVal = hasServerVal ? normalizeAccountPrefValue(k, sAppRaw[k], validSongIds) : ACCOUNT_PREF_DEFAULTS[k];
            var stRaw = Number(sTsRaw[k]);
            var st = (Number.isFinite(stRaw) && stRaw > 0) ? Math.floor(stRaw) : (hasServerVal ? 1 : 0);
            var ltRaw = Number(lTsRaw[k]);
            var lt = (Number.isFinite(ltRaw) && ltRaw > 0) ? Math.floor(ltRaw) : 0;

            if (lt > st) {
                mergedApp[k] = lApp[k];
                mergedTs[k] = lt;
                dirtyKeys.push(k);
            } else if (st > 0) {
                mergedApp[k] = sVal;
                mergedTs[k] = st;
                if (!valuesEqual(k, lApp[k], sVal)) {
                    downloadedKeys.push(k);
                }
            } else {
                // Ούτε ο server ούτε η συσκευή έχουν καταχωρήσει αυτό το πεδίο ακόμα
                mergedApp[k] = lApp[k];
                if (lt > 0) {
                    mergedTs[k] = lt;
                    dirtyKeys.push(k);
                }
            }
        }

        return {
            mergedApp: mergedApp,
            mergedTs: mergedTs,
            shouldUpload: dirtyKeys.length > 0,
            dirtyKeys: dirtyKeys,
            downloadedKeys: downloadedKeys
        };
    }

    var SEEN_DELETED_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

    function mergeSeenDeletedMap(existingRaw, incomingRaw, nowMs) {
        var now = (typeof nowMs === 'number' && Number.isFinite(nowMs) && nowMs > 0) ? Math.floor(nowMs) : Date.now();
        var cutoff = now - SEEN_DELETED_MAX_AGE_MS;
        var out = {};
        var absorb = function(src) {
            if (!src || typeof src !== 'object' || Array.isArray(src)) return;
            var ks = Object.keys(src);
            for (var i = 0; i < ks.length; i++) {
                var id = String(ks[i] || '').trim();
                var ts = Number(src[ks[i]]);
                if (!id || !Number.isFinite(ts) || ts < cutoff) continue;
                ts = Math.floor(ts);
                if (!out[id] || ts > out[id]) out[id] = ts;
            }
        };
        absorb(existingRaw);
        absorb(incomingRaw);
        return out;
    }

    /**
     * Συγχωνεύει patch αλλαγών πάνω στο πιο πρόσφατο profiles.preferences από τη βάση,
     * διατηρώντας ανέπαφα print, printMyCapo, seenDeletedBandSongs, custom πεδία και νεότερες αλλαγές άλλων συσκευών.
     */
    function mergePreferencesForWrite(serverPrefsRaw, incomingData, validSongIds) {
        var base = (serverPrefsRaw && typeof serverPrefsRaw === 'object' && !Array.isArray(serverPrefsRaw))
            ? Object.assign({}, serverPrefsRaw)
            : {};
        var data = (incomingData && typeof incomingData === 'object') ? incomingData : {};

        if (Object.prototype.hasOwnProperty.call(data, 'print')) {
            base.print = data.print;
        }
        if (Object.prototype.hasOwnProperty.call(data, 'printMyCapo')) {
            base.printMyCapo = data.printMyCapo;
        }
        if (data.seenDeletedBandSongs && typeof data.seenDeletedBandSongs === 'object') {
            base.seenDeletedBandSongs = mergeSeenDeletedMap(base.seenDeletedBandSongs, data.seenDeletedBandSongs, data.nowMs);
        }

        // Υποστήριξη και legacy flat patch χωρίς appPatch (π.χ. savePrintPreferences)
        var appPatch = (data.appPatch && typeof data.appPatch === 'object') ? data.appPatch : null;
        var tsPatch = (data.tsPatch && typeof data.tsPatch === 'object') ? data.tsPatch : {};
        if (!appPatch) return base;

        var nextApp = (base.app && typeof base.app === 'object' && !Array.isArray(base.app))
            ? Object.assign({}, base.app)
            : {};
        var nextAppTs = (base.appTs && typeof base.appTs === 'object' && !Array.isArray(base.appTs))
            ? Object.assign({}, base.appTs)
            : {};

        var patchKeys = Object.keys(appPatch);
        for (var i = 0; i < patchKeys.length; i++) {
            var k = patchKeys[i];
            if (ACCOUNT_PREF_KEYS.indexOf(k) === -1) continue;
            var incomingTs = Number(tsPatch[k]);
            var ts = (Number.isFinite(incomingTs) && incomingTs > 0) ? Math.floor(incomingTs) : Date.now();
            var existingTsRaw = Number(nextAppTs[k]);
            var existingTs = (Number.isFinite(existingTsRaw) && existingTsRaw > 0) ? Math.floor(existingTsRaw) : 0;

            if (ts >= existingTs) {
                nextApp[k] = normalizeAccountPrefValue(k, appPatch[k], validSongIds);
                nextAppTs[k] = ts;
            }
        }

        base.app = nextApp;
        base.appTs = nextAppTs;
        return base;
    }

    /**
     * Συμπτύσσει δύο εκκρεμή SAVE_PREFERENCES payloads στην ουρά sync σε ένα.
     */
    function coalescePrefsQueuePatch(existingDataRaw, incomingDataRaw) {
        var prev = (existingDataRaw && typeof existingDataRaw === 'object') ? Object.assign({}, existingDataRaw) : {};
        var next = (incomingDataRaw && typeof incomingDataRaw === 'object') ? incomingDataRaw : {};

        if (Object.prototype.hasOwnProperty.call(next, 'print')) prev.print = next.print;
        if (Object.prototype.hasOwnProperty.call(next, 'printMyCapo')) prev.printMyCapo = next.printMyCapo;
        if (next.seenDeletedBandSongs && typeof next.seenDeletedBandSongs === 'object') {
            prev.seenDeletedBandSongs = mergeSeenDeletedMap(prev.seenDeletedBandSongs, next.seenDeletedBandSongs, next.nowMs);
        }
        if (next.uid) prev.uid = next.uid;

        var prevApp = (prev.appPatch && typeof prev.appPatch === 'object') ? Object.assign({}, prev.appPatch) : {};
        var prevTs = (prev.tsPatch && typeof prev.tsPatch === 'object') ? Object.assign({}, prev.tsPatch) : {};
        var nextApp = (next.appPatch && typeof next.appPatch === 'object') ? next.appPatch : {};
        var nextTs = (next.tsPatch && typeof next.tsPatch === 'object') ? next.tsPatch : {};

        var keys = Object.keys(nextApp);
        for (var i = 0; i < keys.length; i++) {
            var k = keys[i];
            var incTs = Number(nextTs[k]) || Date.now();
            var curTs = Number(prevTs[k]) || 0;
            if (incTs >= curTs) {
                prevApp[k] = nextApp[k];
                prevTs[k] = incTs;
            }
        }

        if (Object.keys(prevApp).length > 0) {
            prev.appPatch = prevApp;
            prev.tsPatch = prevTs;
        }
        return prev;
    }

    function estimateSongTimingBytes(songTimingMap) {
        var clean = normalizeSongTimingMap(songTimingMap, null);
        return JSON.stringify(clean).length;
    }

    /**
     * 486: Συμβατότητα με live 2.10.0 (η οποία διαβάζει/γράφει μόνο playDelay).
     * Επιστρέφει { playDelayEnabled, playDelaySeconds, playDelay }.
     */
    function normalizePlayDelayGroup(raw) {
        var r = (raw && typeof raw === 'object') ? raw : {};
        var hasEnabled = (typeof r.playDelayEnabled === 'boolean');
        var hasSeconds = (r.playDelaySeconds !== undefined && r.playDelaySeconds !== null && r.playDelaySeconds !== '');
        var hasLegacy = (r.playDelay !== undefined && r.playDelay !== null && r.playDelay !== '');
        var legacyNum = hasLegacy ? parseInt(r.playDelay, 10) : NaN;
        var hasValidLegacy = Number.isFinite(legacyNum);
        var clampedLegacy = hasValidLegacy ? clampInt(legacyNum, 0, 15, 0) : 0;
        var sec = hasSeconds ? clampInt(r.playDelaySeconds, 1, 15, 3) : 3;

        // Πρώτη φορά (δεν υπάρχουν τα νέα πεδία)
        if (!hasEnabled && !hasSeconds) {
            if (clampedLegacy > 0) {
                return { playDelayEnabled: true, playDelaySeconds: clampedLegacy, playDelay: clampedLegacy };
            }
            return { playDelayEnabled: false, playDelaySeconds: 3, playDelay: 0 };
        }

        var enabled = hasEnabled ? r.playDelayEnabled : false;

        // Αλλαγή από live 2.10.0: playDelay > 0 και διαφωνεί με τα νέα πεδία
        if (hasValidLegacy && clampedLegacy > 0 && (enabled !== true || sec !== clampedLegacy)) {
            return { playDelayEnabled: true, playDelaySeconds: clampedLegacy, playDelay: clampedLegacy };
        }

        // Αλλαγή από live 2.10.0: playDelay === 0 ενώ ήταν ενεργό
        if (hasValidLegacy && clampedLegacy === 0 && enabled === true) {
            return { playDelayEnabled: false, playDelaySeconds: sec, playDelay: 0 };
        }

        return {
            playDelayEnabled: enabled,
            playDelaySeconds: sec,
            playDelay: enabled ? sec : 0
        };
    }

    var api = {
        ACCOUNT_PREF_KEYS: ACCOUNT_PREF_KEYS,
        ACCOUNT_PREF_DEFAULTS: ACCOUNT_PREF_DEFAULTS,
        normalizeAccountPrefValue: normalizeAccountPrefValue,
        normalizePlayDelayGroup: normalizePlayDelayGroup,
        normalizeAccountAppPrefs: normalizeAccountAppPrefs,
        normalizeSongTimingMap: normalizeSongTimingMap,
        diffAccountPrefs: diffAccountPrefs,
        mergeAccountPrefs: mergeAccountPrefs,
        mergePreferencesForWrite: mergePreferencesForWrite,
        mergeSeenDeletedMap: mergeSeenDeletedMap,
        coalescePrefsQueuePatch: coalescePrefsQueuePatch,
        estimateSongTimingBytes: estimateSongTimingBytes
    };

    root.AccountPrefs = api;
    if (typeof window !== 'undefined') window.AccountPrefs = api;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
