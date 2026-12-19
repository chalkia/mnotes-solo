// Αρχείο: js/config.js
const CONFIG = {
    // Τα κλειδιά του Supabase
    SUPABASE_URL: 'https://ihrckneywnzgkxantrvm.supabase.co',
    SUPABASE_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlocmNrbmV5d256Z2t4YW50cnZtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzAxMTU4NzAsImV4cCI6MjA4NTY5MTg3MH0.Gj7UdQebw8Jg6XbpfZxehPgyikhoUGG1MRd181EXztw',
    
    // Το Google Client ID (Συνήθως το βάζεις στο Supabase Dashboard, αλλά αν το θες κι εδώ:)
    GOOGLE_CLIENT_ID: "your-google-client-id.apps.googleusercontent.com"
};

window.MNOTES_VERSION = '2.10.0';
if (typeof globalThis !== 'undefined') {
    globalThis.MNOTES_VERSION = '2.10.0';
}

// 465/2.10.0: ενιαία αριθμητική σύγκριση εκδόσεων ανά τμήμα (major.minor.patch), αγνοώντας T / ημερομηνία / hash
window.parseMnotesVersion = function(v) {
    if (!v || typeof v !== 'string') return [0, 0, 0];
    const clean = v.trim().replace(/^v/i, '').split(/[-T]/)[0];
    const m = clean.match(/^(\d+)\.(\d+)\.(\d+)/);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
};
window.compareMnotesVersions = function(a, b) {
    const pa = window.parseMnotesVersion(a);
    const pb = window.parseMnotesVersion(b);
    for (let i = 0; i < 3; i++) {
        if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
    }
    return 0;
};
if (typeof globalThis !== 'undefined') {
    globalThis.parseMnotesVersion = window.parseMnotesVersion;
    globalThis.compareMnotesVersions = window.compareMnotesVersions;
}


window.safeSetLocal = function(key, value) {
    try {
        // ⚠️ ΠΡΟΣΟΧΗ: εδώ ΠΡΕΠΕΙ να καλείται το localStorage.setItem και ΟΧΙ
        // η ίδια η safeSetLocal -- αλλιώς γίνεται άπειρη αναδρομή και καμία
        // εγγραφή δεν φτάνει ποτέ στον δίσκο.
        localStorage.setItem(key, value);
        return true;
    } catch (e) {
        if (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED') {
            if (typeof showToast === 'function') {
                const msg = (typeof t === 'function')
                    ? t('msg_err_storage_full', "Σφάλμα: Εξαντλήθηκε ο χώρος αποθήκευσης της συσκευής!")
                    : "Σφάλμα: Εξαντλήθηκε ο χώρος αποθήκευσης της συσκευής!";
                showToast(msg, "error");
            }
            console.error("LocalStorage QuotaExceededError", e);
        } else {
            console.error("LocalStorage error", e);
        }
        return false;
    }
};

window.SUPABASE_URL = CONFIG.SUPABASE_URL;
window.SUPABASE_ANON_KEY = CONFIG.SUPABASE_KEY;
