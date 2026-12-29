/**
 * mNotes Song Content Comparison & Markup Normalization Module
 * Compares musical content (title, artist, body, intro, interlude) ignoring
 * key/capo/transposition differences, enharmonic spellings, markup variants
 * ([X] vs !X! vs !X), line endings, and non-musical metadata.
 */
(function (root) {
    'use strict';

    var CHORD_RX_STR = '([A-G][b#]?[a-zA-Z0-9#\\/+-]*|[a-g][b#]?)(?![a-z])';

    var RESERVED_BANG_TAGS = new Set([
        'cho', 'ver', 'bri', 'tab', 'com', 'str', 'strum', '/',
        'soc', 'eoc', 'sov', 'eov', 'sob', 'eob', 'sot', 'eot', 'score'
    ]);

    var RESERVED_SECTION_WORDS = new Set([
        'chorus', 'verse', 'bridge', 'intro', 'interlude', 'outro',
        'end', 'ending', 'solo', 'coda', 'capo', 'break', 'tag', 'prechorus'
    ]);

    var BASE_PITCH = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
    var SHARP_NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

    var CHORD_SUFFIX_RX = /^(?:m|min|maj|dim|aug|sus|add|alt|dom|M)?(?:\d{0,2}(?:sus[24]?|add\d+|maj\d*|min\d*|m\d*|dim\d*|aug\d*|[#b+\-\u00b0\u00f8]\d*)*)(?:\/(?:[A-Ga-g][#b]?|\d+))?$/;

    function normalizeLineText(text) {
        if (text == null) return '';
        return String(text)
            .replace(/\r\n?/g, '\n')
            .replace(/[ \t]+$/gm, '')
            .replace(/\n+$/g, '');
    }

    function isReservedTag(token) {
        var lower = String(token || '').toLowerCase();
        if (!lower) return true;
        if (RESERVED_SECTION_WORDS.has(lower)) return true;
        for (var tag of RESERVED_BANG_TAGS) {
            if (lower === tag || lower.startsWith(tag)) {
                // Allow real chords like Cm/C#m/B/G only when not starting with multi-letter tag
                if (tag.length > 1) return true;
                if (lower === '/') return true;
            }
        }
        return false;
    }

    function isMusicalChord(token) {
        if (!token || typeof token !== 'string') return false;
        if (isReservedTag(token)) return false;

        // Lowercase shorthand chords in body/editor use [a-g][b#]? with no suffix
        if (/^[a-g][b#]?$/.test(token)) return true;

        var m = token.match(/^([A-G])([#b]?)(.*)$/);
        if (!m) return false;
        var suffix = m[3] || '';
        if (!suffix) return true;
        return CHORD_SUFFIX_RX.test(suffix);
    }

    /**
     * Common chord markup normalization using the body's chord regex:
     * treats [X], !X!, and !X identically (`!X ` when followed by text, `!X` at EOL).
     */
    function normalizeChordMarkup(text) {
        var cm = (root && root.MNotesChordMarkup) ? root.MNotesChordMarkup : null;
        if (cm && typeof cm.normalizeChordMarkup === 'function') {
            return cm.normalizeChordMarkup(text);
        }
        var norm = normalizeLineText(text);
        if (!norm) return '';

        var bracketRx = new RegExp('\\[' + CHORD_RX_STR + '\\][ ]?', 'g');
        norm = norm.replace(bracketRx, function (match, chord) {
            if (!isMusicalChord(chord)) return match;
            return '!' + chord + ' ';
        });

        var bangEnclosedRx = new RegExp('!' + CHORD_RX_STR + '![ ]?', 'g');
        norm = norm.replace(bangEnclosedRx, function (match, chord) {
            if (!isMusicalChord(chord)) return match;
            return '!' + chord + ' ';
        });

        return normalizeLineText(norm);
    }

    function parseNotePitch(notePart) {
        var m = String(notePart || '').match(/^([A-Ga-g])([#b]?)$/);
        if (!m) return null;
        var letter = m[1];
        var acc = m[2] === '#' ? 1 : (m[2] === 'b' ? -1 : 0);
        var base = BASE_PITCH[letter.toUpperCase()];
        if (typeof base !== 'number') return null;
        return {
            pitch: ((base + acc) % 12 + 12) % 12,
            isLower: letter === letter.toLowerCase()
        };
    }

    function canonicalizeChord(chordStr) {
        var s = String(chordStr || '');
        if (!s) return '';

        var mainPart = s;
        var bassPart = '';
        var slashIdx = s.indexOf('/');
        if (slashIdx > 0) {
            var maybeBass = s.slice(slashIdx + 1);
            if (/^[A-Ga-g][#b]?$/.test(maybeBass)) {
                mainPart = s.slice(0, slashIdx);
                bassPart = maybeBass;
            }
        }

        var m = mainPart.match(/^([A-Ga-g][#b]?)(.*)$/);
        if (!m) return s;
        var rootInfo = parseNotePitch(m[1]);
        if (!rootInfo) return s;

        var out = 'P' + rootInfo.pitch + (rootInfo.isLower ? 'l' : 'u') + m[2];
        if (bassPart) {
            var bassInfo = parseNotePitch(bassPart);
            if (bassInfo) {
                out += '/P' + bassInfo.pitch + (bassInfo.isLower ? 'l' : 'u');
            } else {
                out += '/' + bassPart;
            }
        }
        return out;
    }

    function fallbackTransposeChord(chord, semitones) {
        if (!semitones) return chord;
        var transposeOne = function (part) {
            var m = part.match(/^([A-Ga-g][#b]?)(.*)$/);
            if (!m) return part;
            var info = parseNotePitch(m[1]);
            if (!info) return part;
            var next = ((info.pitch + semitones) % 12 + 12) % 12;
            var sym = SHARP_NOTES[next];
            if (info.isLower) sym = sym.toLowerCase();
            return sym + m[2];
        };
        if (chord.indexOf('/') !== -1) {
            var parts = chord.split('/');
            if (/^[A-Ga-g][#b]?$/.test(parts[1])) {
                return transposeOne(parts[0]) + '/' + transposeOne(parts[1]);
            }
        }
        return transposeOne(chord);
    }

    function transposeChord(chord, semitones) {
        if (semitones === 0) return chord;
        if (typeof root.getNote === 'function') {
            try {
                return root.getNote(chord, semitones, { ignorePreferences: true });
            } catch (_e) { /* fallback below */ }
        }
        return fallbackTransposeChord(chord, semitones);
    }

    function extractFieldTokens(rawText, allowPlainChords) {
        var cm = (root && root.MNotesChordMarkup) ? root.MNotesChordMarkup : null;
        var norm = normalizeChordMarkup(rawText);
        if (!norm) return { textChunks: [''], chords: [] };

        var textChunks = [];
        var chords = [];

        var appendChunk = function (chunk) {
            if (textChunks.length === 0) textChunks.push(chunk);
            else textChunks[textChunks.length - 1] += chunk;
        };

        var pushPlainAndAppend = function (segment) {
            if (!allowPlainChords || !segment) {
                appendChunk(segment);
                return;
            }
            var plainRx = new RegExp('(^|[\\s(\\[\\{,;:|-])' + CHORD_RX_STR + '(?=$|[\\s)\\]\\},;:|!.-])', 'g');
            var segLast = 0;
            var pm;
            while ((pm = plainRx.exec(segment)) !== null) {
                var tok = pm[2];
                if (!isMusicalChord(tok)) continue;
                var chordStart = pm.index + pm[1].length;
                appendChunk(segment.slice(segLast, chordStart));
                chords.push(tok);
                textChunks.push('');
                segLast = chordStart + tok.length;
            }
            appendChunk(segment.slice(segLast));
        };

        if (cm && typeof cm.tokenizeBangLine === 'function') {
            textChunks.push('');
            var lines = norm.split('\n');
            for (var li = 0; li < lines.length; li++) {
                if (li > 0) appendChunk('\n');
                var toks = cm.tokenizeBangLine(lines[li]);
                for (var ti = 0; ti < toks.length; ti++) {
                    var tk = toks[ti];
                    if (tk.type === 'chord') {
                        chords.push(tk.chord);
                        textChunks.push('');
                    } else if (tk.type === 'tag') {
                        appendChunk(tk.raw);
                    } else {
                        pushPlainAndAppend(tk.value);
                    }
                }
            }
            return { textChunks: textChunks, chords: chords };
        }

        var bangRx = new RegExp('!' + CHORD_RX_STR, 'g');
        var lastIdx = 0;

        textChunks.push('');
        var m;
        while ((m = bangRx.exec(norm)) !== null) {
            var tok = m[1];
            if (!isMusicalChord(tok)) continue;
            pushPlainAndAppend(norm.slice(lastIdx, m.index));
            chords.push(tok);
            textChunks.push('');
            lastIdx = bangRx.lastIndex;
        }
        pushPlainAndAppend(norm.slice(lastIdx));

        return { textChunks: textChunks, chords: chords };
    }

    function arraysEqual(a, b) {
        if (a.length !== b.length) return false;
        for (var i = 0; i < a.length; i++) {
            if (a[i] !== b[i]) return false;
        }
        return true;
    }

    /**
     * Returns true when src and dst represent the exact same musical content
     * (title, artist, body, intro, interlude), allowing uniform 0..11 semitone
     * chord transposition, enharmonic equivalents (Bb == A#, C# == Db),
     * equivalent chord markup (!X! == !X == [X]), and line-ending/trailing-space diffs.
     * Non-musical metadata (key, capo, capo_print, notes, conductor_notes, video,
     * tags, rhythm_id, rhythms, attachments, recordings, shared_data, ids, timestamps,
     * personal overrides) are intentionally ignored.
     */
    function songContentEquivalent(src, dst) {
        if (!src || !dst) return false;

        var titleA = String(src.title || '').trim().toLowerCase();
        var titleB = String(dst.title || '').trim().toLowerCase();
        if (titleA !== titleB) return false;

        var artistA = String(src.artist || '').trim().toLowerCase();
        var artistB = String(dst.artist || '').trim().toLowerCase();
        if (artistA !== artistB) return false;

        var fields = [
            { a: src.body, b: dst.body, plain: false },
            { a: src.intro, b: dst.intro, plain: true },
            { a: src.interlude != null ? src.interlude : src.inter, b: dst.interlude != null ? dst.interlude : dst.inter, plain: true }
        ];

        var srcChordsAll = [];
        var dstChordsAll = [];

        for (var i = 0; i < fields.length; i++) {
            var tokA = extractFieldTokens(fields[i].a, fields[i].plain);
            var tokB = extractFieldTokens(fields[i].b, fields[i].plain);
            if (!arraysEqual(tokA.textChunks, tokB.textChunks)) return false;
            if (tokA.chords.length !== tokB.chords.length) return false;
            for (var j = 0; j < tokA.chords.length; j++) {
                srcChordsAll.push(tokA.chords[j]);
                dstChordsAll.push(tokB.chords[j]);
            }
        }

        if (srcChordsAll.length === 0) return true;

        var dstCanon = dstChordsAll.map(canonicalizeChord);
        for (var semi = 0; semi < 12; semi++) {
            var allMatch = true;
            for (var cIdx = 0; cIdx < srcChordsAll.length; cIdx++) {
                var shifted = transposeChord(srcChordsAll[cIdx], semi);
                if (canonicalizeChord(shifted) !== dstCanon[cIdx]) {
                    allMatch = false;
                    break;
                }
            }
            if (allMatch) return true;
        }

        return false;
    }

    function getMigratedOrigId(song) {
        if (!song || !song.migrated_from) return null;
        var mf = song.migrated_from;
        if (typeof mf === 'string') {
            try { mf = JSON.parse(mf); } catch (_e) { return null; }
        }
        return (mf && typeof mf === 'object' && mf.original_song_id) ? mf.original_song_id : null;
    }

    function artistsCompatible(a, b) {
        var normA = String(a || '').trim().toLowerCase();
        var normB = String(b || '').trim().toLowerCase();
        if (!normA || !normB) return true;
        return normA === normB;
    }

    /**
     * Finds the matching song in `candidates` using strict transfer priority:
     * 1) DNA (id / parent_id via masterId = parent_id || id)
     * 2) migrated_from.original_song_id
     * 3) trimmed lowercase title + compatible artist
     * Never pairs songs solely by text/chord similarity.
     */
    function matchSongPairWithMeta(sourceSong, candidates) {
        if (!sourceSong || !Array.isArray(candidates) || candidates.length === 0) {
            return { match: null, matchedBy: null };
        }
        var sourceId = sourceSong.id || sourceSong._id || null;
        var masterId = sourceSong.parent_id || sourceId;
        var srcOrigId = getMigratedOrigId(sourceSong);

        // 1. DNA match (id / parent_id)
        if (masterId || sourceId) {
            for (var i = 0; i < candidates.length; i++) {
                var c1 = candidates[i];
                if (!c1) continue;
                var c1Id = c1.id || c1._id || null;
                if ((masterId && (c1Id === masterId || c1.parent_id === masterId)) ||
                    (sourceId && c1.parent_id === sourceId)) {
                    return { match: c1, matchedBy: 'dna' };
                }
            }
        }

        // 2. migrated_from match
        for (var j = 0; j < candidates.length; j++) {
            var c2 = candidates[j];
            if (!c2) continue;
            var c2Id = c2.id || c2._id || null;
            var dstOrigId = getMigratedOrigId(c2);
            if ((srcOrigId && (c2Id === srcOrigId || c2.parent_id === srcOrigId)) ||
                (dstOrigId && ((masterId && dstOrigId === masterId) || (sourceId && dstOrigId === sourceId)))) {
                return { match: c2, matchedBy: 'migrated_from' };
            }
        }

        // 3. Title + compatible artist fallback (2 περάσματα: 1) ίδιος artist, 2) κενός στη μία πλευρά)
        var sTitle = String(sourceSong.title || '').trim().toLowerCase();
        if (sTitle) {
            var sArtist = String(sourceSong.artist || '').trim().toLowerCase();
            var oneEmptyCandidate = null;
            for (var k = 0; k < candidates.length; k++) {
                var c3 = candidates[k];
                if (!c3) continue;
                var c3Title = String(c3.title || '').trim().toLowerCase();
                if (c3Title !== sTitle) continue;
                var c3Artist = String(c3.artist || '').trim().toLowerCase();
                if (!artistsCompatible(sArtist, c3Artist)) continue;
                if (sArtist === c3Artist) {
                    return { match: c3, matchedBy: 'title' };
                }
                if (!oneEmptyCandidate) {
                    oneEmptyCandidate = c3;
                }
            }
            if (oneEmptyCandidate) {
                return { match: oneEmptyCandidate, matchedBy: 'title' };
            }
        }

        return { match: null, matchedBy: null };
    }

    function matchSongPair(sourceSong, candidates) {
        return matchSongPairWithMeta(sourceSong, candidates).match;
    }

    function resolveSongTimestamp(song) {
        if (!song || typeof song !== 'object') return NaN;
        var raw = song.updated_at || song.updatedAt || song.created_at || '';
        return Date.parse(raw);
    }

    /**
     * Classifies a single (bandSong, band) entry against personalSongs:
     * - 'band_only'   if matchSongPair returns null
     * - 'synced'      if match found and songContentEquivalent(bandSong, match) is true
     * - 'out_of_sync' otherwise, with age ('newer' | 'older' | null) from updated_at (or fallback updatedAt / created_at)
     */
    function classifyBandSyncItem(bandSong, personalSongs) {
        var found = matchSongPairWithMeta(bandSong, personalSongs);
        if (!found.match) {
            return { status: 'band_only', match: null, matchedBy: null, age: null };
        }
        if (songContentEquivalent(bandSong, found.match)) {
            return { status: 'synced', match: found.match, matchedBy: found.matchedBy, age: null };
        }
        var bandTs = resolveSongTimestamp(bandSong);
        var persTs = resolveSongTimestamp(found.match);
        var age = null;
        if (Number.isFinite(bandTs) && Number.isFinite(persTs) && bandTs !== persTs) {
            age = bandTs > persTs ? 'newer' : 'older';
        }
        return { status: 'out_of_sync', match: found.match, matchedBy: found.matchedBy, age: age };
    }

    var api = {
        CHORD_RX_STR: CHORD_RX_STR,
        normalizeChordMarkup: normalizeChordMarkup,
        canonicalizeChord: canonicalizeChord,
        extractFieldTokens: extractFieldTokens,
        songContentEquivalent: songContentEquivalent,
        matchSongPairWithMeta: matchSongPairWithMeta,
        matchSongPair: matchSongPair,
        classifyBandSyncItem: classifyBandSyncItem
    };

    root.mNotes = root.mNotes || {};
    root.mNotes.core = root.mNotes.core || {};
    root.mNotes.core.songCompare = api;
    root.MNOTES_CHORD_RX_STR = CHORD_RX_STR;
    root.normalizeChordMarkup = normalizeChordMarkup;
    root.songContentEquivalent = songContentEquivalent;
    root.matchSongPairWithMeta = matchSongPairWithMeta;
    root.matchSongPair = matchSongPair;
    root.classifyBandSyncItem = classifyBandSyncItem;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
