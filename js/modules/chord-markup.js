/**
 * mNotes Unified Bang Chord Markup Parser & Helpers (Task 475)
 *
 * Single source of truth for parsing `!` chord / tag markup and `[chord]` brackets
 * across Stage (player.js), Editor highlighting (ui.js), Print (export.js),
 * Bake Transpose (logic.js), Smart Capo (theory.js), Chord Assistant,
 * Song Compare (song-compare.js), Utils (utils.js), and mStudio (studio-logic.js).
 *
 * Rules:
 * 1. Pairs FIRST: `!X!` where X is a valid chord -> chord token. Closing `!` never opens a new mark.
 * 2. Single `!X`: chord only if X is valid AND next char is NOT an ASCII Latin letter [A-Za-z].
 * 3. Valid chord: root [A-G] with optional #/b, then only elements from:
 *    maj, min, dim, aug, sus, add, m, M, °, ø, +, -, digits, #/b before digits,
 *    optional trailing `/`, `/digits` (e.g. D6/9), or `/[A-G][#b]?` (bass note).
 * 4. Reserved keywords (str, strum, com, score, ver, cho, bri, tab, soc, eoc, sov, eov,
 *    sob, eob, sot, eot, /) match ONLY as a whole word right after a non-closing `!`,
 *    followed by space/tab, `:`, `!`, newline, or end of input. Never startsWith.
 */
(function (root) {
    'use strict';

    // Task 476: also accept single lowercase note passages [a-g] with optional #/b (nothing else after).
    var VALID_CHORD_BODY = '[A-G][#b]?(?:maj|min|dim|aug|sus|add|m|M|\\u00b0|\\u00f8|\\+|-|\\d|[#b](?=\\d))*(?:\\/(?:[A-G][#b]?|\\d+)?)?|[a-g][#b]?';
    var VALID_CHORD_RX = new RegExp('^(?:' + VALID_CHORD_BODY + ')$');
    var CHORD_CANDIDATE_RX = /^[A-Ga-g][#b]?[A-Za-z0-9#+\-\u00b0\u00f8\/]*/;
    var LATIN_LETTER_RX = /[A-Za-z]/;

    // Order longest-first so 'strum' matches before 'str'
    var RESERVED_KEYWORDS = [
        'strum', 'score', 'str', 'com',
        'ver', 'cho', 'bri', 'tab',
        'soc', 'eoc', 'sov', 'eov', 'sob', 'eob', 'sot', 'eot'
    ];
    var RESERVED_KW_SET = new Set(RESERVED_KEYWORDS);
    var BLOCK_CONTENT_TAGS = new Set(['com', 'str', 'strum', 'score']);
    var SECTION_TAGS = new Set([
        'ver', 'cho', 'bri', 'tab',
        'soc', 'eoc', 'sov', 'eov', 'sob', 'eob', 'sot', 'eot', '/'
    ]);

    function isValidChord(text) {
        if (typeof text !== 'string' || text.length === 0) return false;
        return VALID_CHORD_RX.test(text);
    }

    function isTagBoundary(ch) {
        return ch === undefined || ch === '' || ch === ' ' || ch === '\t' ||
               ch === ':' || ch === '!' || ch === '\n' || ch === '\r';
    }

    /**
     * Try matching a reserved bang keyword starting at `pos` (where line[pos] === '!').
     * Returns { tag, end, content? } or null.
     */
    function matchReservedKeyword(line, pos) {
        var rest = line.slice(pos + 1);
        if (!rest) return null;

        // Universal closer: !/
        if (rest.charAt(0) === '/') {
            return { tag: '/', raw: '!/', end: pos + 2 };
        }

        var lowerRest = rest.toLowerCase();
        var matchedKw = null;
        for (var i = 0; i < RESERVED_KEYWORDS.length; i++) {
            var kw = RESERVED_KEYWORDS[i];
            if (lowerRest.startsWith(kw)) {
                var nextCh = rest.charAt(kw.length);
                if (isTagBoundary(nextCh)) {
                    matchedKw = kw;
                    break;
                }
            }
        }
        if (!matchedKw) return null;

        var afterKw = pos + 1 + matchedKw.length;

        if (BLOCK_CONTENT_TAGS.has(matchedKw)) {
            // Skip optional spaces and optional colon (except score where content starts after space/colon)
            var scan = afterKw;
            while (scan < line.length && (line.charAt(scan) === ' ' || line.charAt(scan) === '\t')) scan++;
            if (scan < line.length && line.charAt(scan) === ':') {
                scan++;
                while (scan < line.length && (line.charAt(scan) === ' ' || line.charAt(scan) === '\t')) scan++;
            }
            var closeIdx = line.indexOf('!/', scan);
            var endIdx;
            var content;
            if (closeIdx !== -1) {
                content = line.slice(scan, closeIdx).trim();
                endIdx = closeIdx + 2;
            } else {
                content = line.slice(scan).trim();
                endIdx = line.length;
            }
            return {
                tag: matchedKw,
                content: content,
                raw: line.slice(pos, endIdx),
                end: endIdx
            };
        }

        // Section start/end tag (!ver, !cho, !soc!, !eoc!, etc.)
        var endPos = afterKw;
        if (line.charAt(endPos) === '!') endPos++;
        return {
            tag: matchedKw,
            raw: line.slice(pos, endPos),
            end: endPos
        };
    }

    /**
     * Find a single valid chord at `pos + 1` (after `!`) whose next char is NOT [A-Za-z].
     * Returns chord string or null.
     */
    function matchSingleBangChord(line, pos) {
        var rest = line.slice(pos + 1);
        var m = rest.match(CHORD_CANDIDATE_RX);
        if (!m || !m[0]) return null;
        var cand = m[0];
        // Walk from longest candidate down to shortest valid chord prefix
        for (var len = cand.length; len >= 1; len--) {
            var sub = cand.slice(0, len);
            if (!isValidChord(sub)) continue;
            var nextCh = line.charAt(pos + 1 + len);
            if (nextCh && LATIN_LETTER_RX.test(nextCh)) continue;
            return sub;
        }
        return null;
    }

    /**
     * Tokenize a single line into { type: 'chord' | 'text' | 'tag', ... }.
     * - chord: { type: 'chord', chord, raw, form: 'pair'|'single'|'bracket' }
     * - tag:   { type: 'tag', tag, raw, content? }
     * - text:  { type: 'text', value }
     */
    function tokenizeBangLine(line) {
        var s = line == null ? '' : String(line);
        var tokens = [];
        var buf = '';
        var i = 0;

        function flushText() {
            if (buf.length > 0) {
                tokens.push({ type: 'text', value: buf });
                buf = '';
            }
        }

        while (i < s.length) {
            var ch = s.charAt(i);

            // Bracket chord: [X] where X is a valid chord
            if (ch === '[') {
                var closeBr = s.indexOf(']', i + 1);
                if (closeBr !== -1 && closeBr > i + 1) {
                    var brInner = s.slice(i + 1, closeBr);
                    if (isValidChord(brInner)) {
                        flushText();
                        tokens.push({
                            type: 'chord',
                            chord: brInner,
                            raw: s.slice(i, closeBr + 1),
                            form: 'bracket'
                        });
                        i = closeBr + 1;
                        continue;
                    }
                }
                buf += ch;
                i++;
                continue;
            }

            if (ch === '!') {
                // Rule 1: Pairs FIRST — !X! where X is a valid chord
                var nextBang = s.indexOf('!', i + 1);
                if (nextBang !== -1 && nextBang > i + 1) {
                    var pairInner = s.slice(i + 1, nextBang);
                    if (pairInner.indexOf('\n') === -1 && pairInner.indexOf('\r') === -1 && isValidChord(pairInner)) {
                        flushText();
                        tokens.push({
                            type: 'chord',
                            chord: pairInner,
                            raw: s.slice(i, nextBang + 1),
                            form: 'pair'
                        });
                        // Advance past closing `!` so it never opens a new mark
                        i = nextBang + 1;
                        continue;
                    }
                }

                // Rule 4: Reserved keywords (whole-word boundary only, never startsWith)
                var tagMatch = matchReservedKeyword(s, i);
                if (tagMatch) {
                    flushText();
                    var tok = {
                        type: 'tag',
                        tag: tagMatch.tag,
                        raw: tagMatch.raw
                    };
                    if (tagMatch.content !== undefined) tok.content = tagMatch.content;
                    tokens.push(tok);
                    i = tagMatch.end;
                    continue;
                }

                // Rule 2: Single !X where next char is NOT [A-Za-z]
                var singleChord = matchSingleBangChord(s, i);
                if (singleChord) {
                    flushText();
                    tokens.push({
                        type: 'chord',
                        chord: singleChord,
                        raw: '!' + singleChord,
                        form: 'single'
                    });
                    i += 1 + singleChord.length;
                    continue;
                }

                // Not a valid chord or reserved keyword -> literal '!'
                buf += ch;
                i++;
                continue;
            }

            buf += ch;
            i++;
        }

        flushText();
        return tokens;
    }

    /**
     * Normalize multiline text: converts `[X]` and `!X!` chords into `!X ` (preserving tags
     * and non-chord `!words` untouched).
     */
    function normalizeChordMarkup(text) {
        if (text == null) return '';
        var s = String(text).replace(/\r\n?/g, '\n');
        var lines = s.split('\n');
        var outLines = lines.map(function (line) {
            var tokens = tokenizeBangLine(line);
            var out = '';
            for (var i = 0; i < tokens.length; i++) {
                var tok = tokens[i];
                if (tok.type === 'chord') {
                    if (tok.form === 'bracket' || tok.form === 'pair') {
                        out += '!' + tok.chord + ' ';
                        // Avoid doubling an existing single space right after a pair/bracket chord
                        if (i + 1 < tokens.length && tokens[i + 1].type === 'text' && tokens[i + 1].value.charAt(0) === ' ') {
                            tokens[i + 1] = { type: 'text', value: tokens[i + 1].value.slice(1) };
                        }
                    } else {
                        out += tok.raw;
                    }
                } else if (tok.type === 'tag') {
                    out += tok.raw;
                } else {
                    out += tok.value;
                }
            }
            return out.replace(/[ \t]+$/, '');
        });
        return outLines.join('\n').replace(/\n+$/g, '');
    }

    /**
     * Strip chords (and optionally block/section tags) from a single line for "lyrics only" mode.
     * Leaves ordinary words untouched (never leaves stray `!` from valid chord markers).
     */
    function stripChordsFromLine(line, options) {
        var opts = (options && typeof options === 'object') ? options : {};
        var stripTags = opts.stripTags === true;
        var tokens = tokenizeBangLine(line);
        var out = '';
        for (var i = 0; i < tokens.length; i++) {
            var tok = tokens[i];
            if (tok.type === 'chord') continue;
            if (tok.type === 'tag') {
                if (stripTags) continue;
                out += tok.raw;
                continue;
            }
            out += tok.value;
        }
        return out;
    }

    /**
     * Replace only chord tokens in multiline text using `replacer(chord, token)`.
     * Block tags (`!com`, `!str`, `!strum`, `!score`), section tags, and lyric words are untouched.
     */
    function replaceChordsInText(text, replacer) {
        if (text == null || typeof replacer !== 'function') return text == null ? '' : String(text);
        var lines = String(text).split('\n');
        return lines.map(function (line) {
            var tokens = tokenizeBangLine(line);
            var out = '';
            for (var i = 0; i < tokens.length; i++) {
                var tok = tokens[i];
                if (tok.type === 'chord') {
                    var nextChord = replacer(tok.chord, tok);
                    if (tok.form === 'bracket') {
                        out += '[' + nextChord + ']';
                    } else if (tok.form === 'pair') {
                        out += '!' + nextChord + '!';
                    } else {
                        out += '!' + nextChord;
                    }
                } else if (tok.type === 'tag') {
                    out += tok.raw;
                } else {
                    out += tok.value;
                }
            }
            return out;
        }).join('\n');
    }

    /**
     * Extract all chords in order from multiline text (ignoring tags and lyric words).
     */
    function extractChords(text) {
        if (!text) return [];
        var chords = [];
        var lines = String(text).split('\n');
        for (var l = 0; l < lines.length; l++) {
            var tokens = tokenizeBangLine(lines[l]);
            for (var i = 0; i < tokens.length; i++) {
                if (tokens[i].type === 'chord') chords.push(tokens[i].chord);
            }
        }
        return chords;
    }

    var api = {
        VALID_CHORD_BODY: VALID_CHORD_BODY,
        RESERVED_KEYWORDS: RESERVED_KEYWORDS,
        RESERVED_KW_SET: RESERVED_KW_SET,
        BLOCK_CONTENT_TAGS: BLOCK_CONTENT_TAGS,
        SECTION_TAGS: SECTION_TAGS,
        isValidChord: isValidChord,
        tokenizeBangLine: tokenizeBangLine,
        normalizeChordMarkup: normalizeChordMarkup,
        stripChordsFromLine: stripChordsFromLine,
        replaceChordsInText: replaceChordsInText,
        extractChords: extractChords
    };

    root.MNotesChordMarkup = api;
    // Do NOT overwrite song-compare's richer exports if already loaded; expose helper namespace
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
