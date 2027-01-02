/* abc-tab.js — ταμπλατούρα εγχόρδων πάνω από την ABCJS (6.4.4)
 *
 * Αυτόνομο αρχείο: μόνο συναρτήσεις, καμία εξάρτηση από σελίδα ή άλλο script. Δίνει το window.AbcTab (ή module.exports).
 *
 * Μέσα στο .abc:
 *   %%tab: bouzouki4                παρτιτούρα και ταμπλατούρα (guitar, bass, bouzouki3, bouzouki4, baglamas)
 *   %%tab: bouzouki4:only           μόνο ταμπλατούρα
 *   %%tab: custom:D, A, D G A d     δικό σου κούρδισμα, από τη χαμηλή προς την ψηλή χορδή
 *   !2s!A2                          η νότα παίζεται στη 2η χορδή (1 = η πιο ψηλή)
 * Διαβάζεται και με πρόθεμα στο όνομα (%%κάτι-tab:). Προγράμματα που δεν τα ξέρουν, τα αγνοούν.
 *
 * Χρήση:
 *   const tab = AbcTab.getTab(abc, { capo: 0 });                     // null αν το αρχείο δεν έχει ταμπλατούρα
 *   if (tab) Object.assign(opts, AbcTab.abcjsOptions(tab, opts));    // opts με add_classes: true
 *   const tune = ABCJS.renderAbc(el, abc, opts)[0];
 *   if (tab) AbcTab.finish(el, tune, abc, tab);                      // το el πρέπει να φαίνεται στη σελίδα
 *   tune.warnings = AbcTab.cleanWarnings(tune.warnings);
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AbcTab = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const VERSION = '1.0.1';
  const MAX_FRET = 24;
  const MAX_STRINGS = 6; // όσες γραμμές σχεδιάζει η ABCJS
  const LINE_RE = /^[ \t]*%%((?:[A-Za-z]\w*-)?tab)[ \t]*:[ \t]*(.*?)[ \t]*$/i;
  const STRING_RE = /!([1-9])s!/;
  const TUNINGS = Object.freeze({
    guitar: ['E,', 'A,', 'D', 'G', 'B', 'e'],
    bass: ['E,,', 'A,,', 'D,', 'G,'],
    bouzouki3: ['D,', 'A,', 'D'],
    bouzouki4: ['C,', 'F,', 'A,', 'D'],
    baglamas: ['D', 'A', 'd']
  });
  const ALIASES = { bass4: 'bass' };
  const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
  const SEMIS = [0, 2, 4, 5, 7, 9, 11];
  const SOL = { 'ντο': 'C', 'ρε': 'D', 'μι': 'E', 'φα': 'F', 'σολ': 'G', 'λα': 'A', 'σι': 'B', do: 'C', re: 'D', mi: 'E', fa: 'F', sol: 'G', la: 'A', si: 'B' };

  // ---------------------------------------------------------------- κούρδισμα

  function toMidi(p) { return 60 + p.oct * 12 + SEMIS[LETTERS.indexOf(p.letter)] + p.acc; }
  function toAbc(p) {
    const acc = p.acc > 0 ? '^'.repeat(p.acc) : '_'.repeat(-p.acc);
    return p.oct >= 1 ? acc + p.letter.toLowerCase() + "'".repeat(p.oct - 1) : acc + p.letter + ','.repeat(-p.oct);
  }
  function makeTuning(pitches) {
    return { ok: true, pitches, strings: pitches.map(toAbc), midis: pitches.map(toMidi) };
  }

  // «D, A, D» με οκτάβες. Σκέτα γράμματα («D A D G A D», «Ρε Λα Ρε»): κάθε χορδή ψηλότερη από την προηγούμενη, αρχή στην οκτάβα
  // του Ντο3. Αν ανεβαίνουν ήδη και υπάρχει πεζό («D A d»), μένουν όπως είναι.
  // → { ok, strings, midis, pitches } ή { ok: false, error: 'empty' | 'tooMany' | 'badString' | 'notRising', token }
  function parseTuning(text, literal) {
    const toks = String(text || '').trim().split(/\s+/).filter(Boolean);
    const fail = (error, token) => ({ ok: false, error, token: token || '', strings: [], midis: [], pitches: [] });
    if (toks.length === 0) return fail('empty');
    if (toks.length > MAX_STRINGS) return fail('tooMany');
    const pitches = [];
    let marked = false;
    for (const tok of toks) {
      const m = /^([\^_=]{0,2})([A-Za-zΑ-Ωα-ωίόάή]+?)([#♯b♭]?)([,']*)$/.exec(tok);
      if (!m) return fail('badString', tok);
      const plain = /^[A-Ga-g]$/.test(m[2]);
      const letter = plain ? m[2].toUpperCase() : SOL[m[2].toLowerCase()];
      if (!letter) return fail('badString', tok);
      let acc = /[#♯]/.test(m[3]) ? 1 : (/[b♭]/.test(m[3]) ? -1 : 0);
      for (const c of m[1]) acc += c === '^' ? 1 : (c === '_' ? -1 : 0);
      let oct = plain && m[2] !== letter ? 1 : 0;
      for (const c of m[4]) oct += c === "'" ? 1 : -1;
      if (m[4]) marked = true;
      pitches.push({ letter, acc, oct });
    }
    const rising = pitches.every((p, i) => i === 0 || toMidi(p) > toMidi(pitches[i - 1]));
    if (!literal && !marked && !(rising && pitches.some(p => p.oct > 0))) {
      pitches.forEach((p, i) => {
        p.oct = -1;
        while (i > 0 && toMidi(p) <= toMidi(pitches[i - 1])) p.oct++;
      });
    } else if (!rising) {
      return fail('notRising');
    }
    return makeTuning(pitches);
  }

  function shiftTuning(tuning, octaves) {
    return makeTuning(tuning.pitches.map(p => ({ letter: p.letter, acc: p.acc, oct: p.oct + octaves })));
  }

  // Κείμενο που ξαναδιαβάζεται πάντα στην ίδια οκτάβα: το «D F A» γράφεται «d, F A»
  function tuningToText(strings) {
    const plain = strings.join(' ');
    const back = parseTuning(plain);
    if (back.ok && back.strings.join(' ') === plain) return plain;
    return strings.map((s, i) => (i === 0 ? s.replace(/[A-G]$/, c => c.toLowerCase() + ',') : s)).join(' ');
  }

  function tuningNames(tuning) {
    return tuning.pitches.map(p => p.letter + (p.acc > 0 ? '♯'.repeat(p.acc) : '♭'.repeat(-p.acc))).join(' ');
  }

  // ---------------------------------------------------------------- γραμμή στο κείμενο

  // → null (χωρίς γραμμή) ή { name, value, line, instrument, tuning, only, error, token }. Άγνωστο όργανο: instrument null, error 'unknown'
  function read(abcText) {
    const lines = String(abcText || '').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const m = LINE_RE.exec(lines[i]);
      if (!m) continue;
      const out = { name: m[1], value: m[2], line: i + 1, instrument: null, tuning: null, only: false, error: '', token: '' };
      const parts = m[2].split(':').map(x => x.trim());
      if (parts.length > 1 && /^only$/i.test(parts[parts.length - 1])) { out.only = true; parts.pop(); }
      const key = parts[0].toLowerCase();
      const inst = ALIASES[key] || key;
      if (inst === 'custom') {
        const tun = parseTuning(parts.slice(1).join(' '));
        if (tun.ok) { out.instrument = 'custom'; out.tuning = tun; } else { out.error = tun.error; out.token = tun.token; }
      } else if (Object.prototype.hasOwnProperty.call(TUNINGS, inst)) {
        out.instrument = inst;
        out.tuning = parseTuning(TUNINGS[inst].join(' '), true);
      } else {
        out.error = 'unknown';
        out.token = parts[0];
      }
      return out;
    }
    return null;
  }

  // spec: null → φεύγει η γραμμή, αλλιώς { instrument, strings (μόνο στο custom), only }.
  // name: όνομα της γραμμής· αν λείπει, μένει αυτό που έχει το αρχείο, αλλιώς «tab»
  function write(abcText, spec, name) {
    const lines = String(abcText || '').split('\n');
    const old = lines.findIndex(l => LINE_RE.test(l));
    const kept = lines.filter(l => !LINE_RE.test(l));
    if (!spec) return kept.join('\n');
    const dirName = name || (old >= 0 ? LINE_RE.exec(lines[old])[1] : 'tab');
    const line = `%%${dirName}: ${spec.instrument}${spec.instrument === 'custom' ? ':' + tuningToText(spec.strings) : ''}${spec.only ? ':only' : ''}`;
    const xIdx = kept.findIndex(l => /^\s*X\s*:/.test(l));
    kept.splice(old >= 0 ? old : xIdx + 1, 0, line);
    return kept.join('\n');
  }

  // Προβολή: 'score' (μόνο παρτιτούρα), 'both' (παρτιτούρα και ταμπλατούρα), 'only' (μόνο ταμπλατούρα)
  function getView(abcText) {
    const dir = read(abcText);
    if (!dir || !dir.tuning) return 'score';
    return dir.only ? 'only' : 'both';
  }

  // Νέο κείμενο, ή null αν ζητήθηκε ταμπλατούρα χωρίς να είναι γνωστό το όργανο.
  // opts: { instrument, strings, name }. Το instrument χρειάζεται μόνο όταν το αρχείο δεν έχει ήδη γραμμή
  function setView(abcText, view, opts) {
    const o = opts || {};
    if (view === 'score') return write(abcText, null);
    if (view !== 'both' && view !== 'only') return null;
    const dir = read(abcText);
    let instrument = dir && dir.tuning ? dir.instrument : null;
    let strings = instrument === 'custom' ? dir.tuning.strings : null;
    if (o.instrument) {
      const key = String(o.instrument).toLowerCase();
      instrument = ALIASES[key] || key;
      if (instrument === 'custom') {
        const tun = parseTuning(Array.isArray(o.strings) ? o.strings.join(' ') : o.strings, Array.isArray(o.strings));
        if (!tun.ok) return null;
        strings = tun.strings;
      } else if (!Object.prototype.hasOwnProperty.call(TUNINGS, instrument)) return null;
    }
    if (!instrument) return null;
    return write(abcText, { instrument, strings, only: view === 'only' }, o.name);
  }

  // ---------------------------------------------------------------- επιλογές ABCJS

  // Τα κουρδίσματα γράφονται όπως διαβάζονται στο απλό κλειδί. Αν όλα τα κλειδιά του κομματιού είναι «-8», η κιθάρα, το μπάσο
  // και τα κουρδίσματα με 5 ή 6 χορδές κατεβαίνουν μία οκτάβα
  function isOctaveLow(abcText) {
    const clefs = [];
    String(abcText || '').split('\n').forEach(l => {
      if (!/^\s*[KV]\s*:/.test(l) && !/\[[KV]:/.test(l)) return;
      const re = /(?:clef\s*=\s*"?|\s)((?:treble|bass|alto|tenor|perc|none)\d?)([+-]8)?/g;
      let m;
      while ((m = re.exec(l))) clefs.push(m[2] || '');
    });
    return clefs.length > 0 && clefs.every(c => c === '-8');
  }

  // Η ταμπλατούρα του αρχείου ή null.
  // opts.capo: τάστο του καποτάστο. Οι αριθμοί μετρούν από αυτό, το πεντάγραμμο δεν αλλάζει
  // opts.label: κείμενο κάτω από την πρώτη γραμμή (αλλιώς τα ονόματα των χορδών)
  function getTab(abcText, opts) {
    const o = opts || {};
    const dir = read(abcText);
    if (!dir || !dir.tuning) return null;
    let open = dir.tuning;
    if (isOctaveLow(abcText) && (dir.instrument === 'guitar' || dir.instrument === 'bass' || (dir.instrument === 'custom' && open.midis.length >= 5))) {
      open = shiftTuning(open, -1);
    }
    const capo = Math.max(0, Math.min(MAX_FRET, Math.round(Number(o.capo) || 0)));
    const midis = open.midis.map(m => m + capo);
    let label = o.label !== undefined ? String(o.label) : tuningNames(open).replace(/ /g, '');
    if (capo) label += ` capo ${capo}`;
    return { instrument: dir.instrument, only: dir.only, capo, openStrings: open.strings, strings: capo ? midis.map(midiToAbc) : open.strings, midis, label };
  }

  function midiToAbc(midi) {
    const pc = ((midi % 12) + 12) % 12;
    const i = SEMIS.indexOf(pc);
    return toAbc({ letter: LETTERS[i >= 0 ? i : SEMIS.indexOf(pc - 1)], acc: i >= 0 ? 0 : 1, oct: Math.floor(midi / 12) - 5 });
  }

  // Για ένωση με τις επιλογές του renderAbc. Το base (προαιρετικό) είναι οι υπάρχουσες, για να μη χαθεί το δικό τους format.
  // Χωρίς wrap: με αυτό η ABCJS χάνει την ταμπλατούρα (δες lineBreaks)
  function abcjsOptions(tab, base) {
    const n = tab.strings.length;
    return {
      add_classes: true,
      wrap: undefined,
      tablature: [{ instrument: n <= 4 ? 'mandolin' : (n === 5 ? 'fiveString' : 'guitar'), tuning: tab.strings, label: tab.label }],
      format: Object.assign({ tablabelfont: 'Arial 9' }, base && base.format)
    };
  }

  // Σημεία αλλαγής γραμμής για στενές οθόνες: δίνονται στο renderAbc ως opts.lineBreaks. undefined όταν οι γραμμές του αρχείου χωρούν.
  // opts: οι ίδιες επιλογές που θα πάρει το renderAbc (staffwidth, scale, visualTranspose…)
  function lineBreaks(ABCJS, abcText, opts) {
    if (typeof document === 'undefined' || !document.body) return undefined;
    const host = document.createElement('div');
    host.style.cssText = 'position:absolute;left:-9999px;top:0;width:2000px;visibility:hidden;';
    document.body.appendChild(host);
    try {
      const o = Object.assign({}, opts, { wrap: { minSpacing: 2.3, maxSpacing: 2.8 }, clickListener: undefined, responsive: undefined });
      delete o.tablature;
      delete o.lineBreaks;
      const tune = ABCJS.renderAbc(host, abcText, o)[0];
      if (!tune || !tune.explanation || !tune.explanation.length) return undefined;
      const src = ABCJS.parseOnly(abcText, o.visualTranspose ? { visualTranspose: o.visualTranspose } : {})[0];
      // Μέτρα ανά γραμμή του αρχείου· οι γραμμές ομαδοποιούνται όπως στην ABCJS, από τίτλο σε τίτλο
      const groups = [[]];
      src.lines.forEach(l => {
        if (l.staff) groups[groups.length - 1].push(l.staff[0].voices[0].filter(e => e.el_type === 'bar').length || 1);
        else if (groups[groups.length - 1].length) groups.push([]);
      });
      const fits = tune.explanation.every((ex, i) => {
        const widths = ex.widths.measureWidths;
        let at = 0;
        return (groups[i] || []).every(count => {
          const sum = widths.slice(at, at + count).reduce((a, b) => a + b, 0);
          at += count;
          return sum <= ex.lineBreakPoint;
        });
      });
      if (fits) return undefined;
      return tune.explanation.map(ex => {
        const good = ex.attempts.filter(a => !a.failed);
        return good.length ? good[good.length - 1].lineBreaks : [];
      });
    } catch (e) {
      return undefined;
    } finally {
      host.remove();
    }
  }

  // ---------------------------------------------------------------- προειδοποιήσεις

  // Μηνύματα της ABCJS για τις δικές μας γραμμές και σημάδια, που δεν τα ξέρει
  function isNoise(warning) {
    const t = String(warning || '').replace(/<[^>]*>/g, '');
    return (/Unknown directive/i.test(t) && /%%\s*(?:[A-Za-z]\w*-)?tab\s*:/i.test(t)) || /Unknown decoration:\s*[1-9]s\b/i.test(t);
  }
  function cleanWarnings(list) {
    if (!Array.isArray(list)) return list;
    const out = list.filter(w => !isNoise(w));
    return out.length ? out : undefined;
  }

  // ---------------------------------------------------------------- δαχτυλοθεσία

  // Θέσεις μιας νότας: [{ string: 1…, fret }], από την πιο ψηλή χορδή. fret null όπου δεν παίζεται
  function positions(tab, midi) {
    const n = tab.midis.length;
    return tab.midis.map((_, i) => {
      const fret = midi - tab.midis[n - 1 - i];
      return { string: i + 1, fret: fret >= 0 && fret <= MAX_FRET - tab.capo ? fret : null };
    });
  }

  // Γράφει ή σβήνει (string null) το σημάδι χορδής στη νότα που πιάνει από startChar ως endChar
  function setString(abcText, startChar, endChar, string) {
    const slice = abcText.slice(startChar, endChar).replace(new RegExp(STRING_RE.source, 'g'), '');
    return abcText.slice(0, startChar) + (string ? `!${string}s!` : '') + slice + abcText.slice(endChar);
  }

  // Χορδές για ακόρντο: όσες περισσότερες νότες γίνεται, άνοιγμα ως 4 τάστα, όσο γίνεται χαμηλά.
  // → { played: [{ line, fret }] (line 0 = χαμηλή χορδή), missing: πόσες δεν χώρεσαν }
  function chordShape(midis, tab) {
    const uniq = Array.from(new Set(midis)).sort((a, b) => b - a); // από την ψηλή: η μελωδία μένει, αν δεν χωράνε όλες
    const S = tab.midis.length;
    let best = [], bestKey = null;
    const cur = [];
    const less = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i]; return false; };
    (function dfs(i, used) {
      if (i === uniq.length) {
        const held = cur.map(c => c.fret).filter(f => f > 0);
        const max = Math.max(0, ...held), span = held.length ? max - Math.min(...held) : 0;
        const sum = held.reduce((a, b) => a + b, 0);
        const key = [-cur.length].concat(span <= 4 ? [0, max, sum, span] : [1, span, max, sum]);
        if (!bestKey || less(key, bestKey)) { bestKey = key; best = cur.slice(); }
        return;
      }
      for (let s = 0; s < S; s++) {
        const fret = uniq[i] - tab.midis[s];
        if (used & (1 << s) || fret < 0 || fret > MAX_FRET) continue;
        cur.push({ line: s, fret });
        dfs(i + 1, used | (1 << s));
        cur.pop();
      }
      if (bestKey === null || -bestKey[0] < uniq.length) dfs(i + 1, used); // δεν χωράνε όλες: όσες περισσότερες γίνεται
    }(0, 0));
    return { played: best, missing: uniq.length - best.length };
  }

  // ---------------------------------------------------------------- διόρθωση του SVG

  const NS = 'http://www.w3.org/2000/svg';
  function make(tag, attrs, parent, text) {
    const e = document.createElementNS(NS, tag);
    if (tag !== 'g') e.setAttribute('stroke', 'none');
    Object.keys(attrs).forEach(k => e.setAttribute(k, attrs[k]));
    if (text !== undefined) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function box(e) { return e.getBBox(); }
  function cls(e) { return e.getAttribute('class') || ''; }
  function shiftY(e, dy) { if (dy) e.setAttribute('transform', `translate(0 ${dy.toFixed(2)})`); }

  // Διορθώνει ό,τι σχεδίασε η ABCJS: σωστός αριθμός γραμμών, δαχτυλοθεσία (!Ns! και ακόρντα), ετικέτα μόνο στην πρώτη γραμμή,
  // και το «μόνο ταμπλατούρα». target: το στοιχείο που δόθηκε στο renderAbc ή το svg του. abcText: το ίδιο κείμενο που σχεδιάστηκε.
  // opts: { paper: χρώμα χαρτιού πίσω από τους αριθμούς, only: αντί για αυτό που λέει το αρχείο }
  // → { ok, only, notes: [{ startChar, endChar, midi, string, fret, auto, chosen, el, x, top, bottom, lines }] }
  //   midi null: ακόρντο, εκτός έκτασης ή συνέχεια σύζευξης. auto: η χορδή που θα είχε χωρίς !Ns!. lines: ύψος κάθε χορδής, 1η πρώτη.
  //   Τα x, lines… είναι μέσα στο στοιχείο της γραμμής (g.abcjs-staff-wrapper) που περιέχει το el
  //
  // Με oneSvgPerLine η ABCJS δίνει ένα svg ανά γραμμή, και ένα μόνο για τον τίτλο. Δώσε το στοιχείο (τα διορθώνει όλα μαζί)
  // ή κάθε svg χωριστά. Svg χωρίς πεντάγραμμο → { ok: true, only: false, headerOnly: true, notes: [] }, μένει όπως είναι
  function finish(target, tune, abcText, tab, opts) {
    const o = opts || {};
    const paper = o.paper || 'white';
    const fail = { ok: false, only: false, notes: [] };
    if (!target || !tune || !tab) return fail;
    const single = Boolean(target.tagName && target.tagName.toLowerCase() === 'svg');
    const pages = (single ? [target] : Array.from(target.querySelectorAll('svg')))
      .map(svg => ({ svg, wrappers: Array.from(svg.querySelectorAll('g.abcjs-staff-wrapper')) }))
      .filter(p => p.wrappers.length);
    if (!pages.length) return single ? { ok: true, only: false, headerOnly: true, notes: [] } : fail;
    pages.forEach(p => { p.systems = p.wrappers.map(w => readSystem(w, tab)).filter(Boolean); });
    const systems = pages.reduce((a, p) => a.concat(p.systems), []);
    if (!systems.length || systems.some(s => !(s.bottom - s.top > 0) && s.lineEls.length > 1)) return fail; // κρυφό στοιχείο: δεν μετριέται

    systems.forEach(s => {
      for (let i = s.lineEls.length; i > tab.midis.length; i--) s.lineEls.shift().remove(); // περισσευούμενες γραμμές στην κορυφή
      measure(s);
    });

    const byWrapper = new Map(systems.map(s => [s.el, s]));
    const notes = [];
    let before = null; // η προηγούμενη νότα, και από άλλη γραμμή
    (tune.lines || []).forEach(line => {
      const voice = line.staff && line.staff[0] && line.staff[0].voices && line.staff[0].voices[0];
      if (!voice) return;
      voice.forEach(el => {
        const node = el.abselem && el.abselem.elemset && el.abselem.elemset[0];
        if (el.el_type !== 'note' || !node) return;
        const sys = byWrapper.get(node.closest('g.abcjs-staff-wrapper'));
        if (sys) sys.notes.push({ el, node, before });
        if (!el.rest) before = node;
      });
    });

    systems.forEach(s => { s.placed = []; placeNumbers(s, tab, abcText, s.placed); notes.push(...s.placed); });
    systems.forEach(s => backgrounds(s.el, paper));

    const labels = pages.reduce((a, p) => a.concat(Array.from(p.svg.querySelectorAll('.abcjs-instrument-name'))), []);
    const kept = single && labelBefore(target) ? null : labels[0];
    labels.forEach(t => { if (t !== kept) t.remove(); });
    if (kept) kept.setAttribute('transform', `translate(${(systems[0].left - box(kept).x).toFixed(1)} 0)`);

    const wantOnly = o.only !== undefined ? Boolean(o.only) : tab.only;
    const canOnly = pages.every(p => p.systems.length === p.wrappers.length) && systems.every(s => s.music.length === 1); // όχι στο πιάνο με δύο πεντάγραμμα
    if (wantOnly && canOnly) pages.forEach(p => onlyTab(p.svg, p.systems, kept && p.svg.contains(kept) ? kept : null, paper));
    return { ok: true, only: wantOnly && canOnly, notes };
  }

  // Ένα svg ανά γραμμή (oneSvgPerLine): η ABCJS το βάζει σε δικό του div, με ετικέτα «… section N»
  function isLineSvg(svg) { return / section \d+$/.test(svg.getAttribute('aria-label') || ''); }
  function labelBefore(svg) {
    const box0 = isLineSvg(svg) && svg.parentElement && svg.parentElement.parentElement;
    if (!box0) return false;
    const all = Array.from(box0.querySelectorAll('svg'));
    return all.slice(0, all.indexOf(svg)).some(v => v.querySelector('.abcjs-instrument-name'));
  }

  function readSystem(w, tab) {
    const staves = Array.from(w.querySelectorAll('.abcjs-staff'));
    const firstNumber = w.querySelector('.abcjs-tabNumber');
    const tabStaff = staves.find((st, i) => i > 0 && (firstNumber ? isNear(st, firstNumber) : i === 1));
    if (!tabStaff) return null;
    const s = { el: w, tabStaff, music: staves.filter(st => st !== tabStaff), notes: [], lineEls: [] };
    tabStaff.classList.add('abcjs-tab-lines');
    s.lineEls = Array.from(tabStaff.querySelectorAll('path')).sort((a, b) => box(a).y - box(b).y);
    if (!s.lineEls.length) return null;
    // Η πιο χαμηλή χορδή είναι πάντα η κάτω γραμμή
    measure(s);
    return s;
  }
  function isNear(staff, number) {
    const a = box(staff), b = box(number);
    const y = b.y + b.height / 2;
    return y > a.y - 40 && y < a.y + a.height + 12;
  }
  function measure(s) {
    s.ys = s.lineEls.map(l => { const b = box(l); return b.y + b.height / 2; });
    s.top = s.ys[0];
    s.bottom = s.ys[s.ys.length - 1];
    s.gap = s.ys.length > 1 ? (s.bottom - s.top) / (s.ys.length - 1) : 11;
    s.left = box(s.lineEls[0]).x;
  }

  function placeNumbers(s, tab, abcText, out) {
    const N = tab.midis.length;
    const groups = Array.from(s.el.querySelectorAll('.abcjs-tabNumber')).map(g => {
      const texts = Array.from(g.querySelectorAll('text'));
      const b = texts.length ? box(texts[0]) : box(g);
      return { g, texts, x: b.x + b.width / 2 };
    }).filter(q => q.texts.length);
    const used = new Set();
    s.notes.forEach(({ el, node }) => {
      if (el.rest || !el.pitches) return;
      const head = node.querySelector('.abcjs-notehead') || node.querySelector('path') || node;
      const hb = box(head);
      const x = hb.x + hb.width / 2;
      let q = null;
      groups.forEach(c => { if (!used.has(c) && Math.abs(c.x - x) < 9 && (!q || Math.abs(c.x - x) < Math.abs(q.x - x))) q = c; });
      const entry = { startChar: el.startChar, endChar: el.endChar, midi: null, string: null, fret: null, auto: null, chosen: false, el: q ? q.g : null, node, x: q ? q.x : x, top: s.top, bottom: s.bottom, lines: s.ys.slice() };
      out.push(entry);
      // Η ABCJS δίνει και στους αριθμούς την κλάση abcjs-note: όποιος μετρά νότες με αυτήν τις έβρισκε διπλές
      if (q) q.g.classList.remove('abcjs-note');
      if (!q) return; // συνέχεια σύζευξης: η ABCJS δεν ξαναγράφει αριθμό
      used.add(q);
      // Ο αριθμός και η γραμμή του δίνουν τη νότα, ό,τι κι αν ισχύει για κλειδί, οπλισμό ή μεταφορά
      const dy = numberOffset(q.texts[0], s);
      const found = q.texts.map(t => {
        const fret = /^\d+$/.test(t.textContent.trim()) ? Number(t.textContent) : null;
        const y = Number(t.getAttribute('y')) - dy;
        let li = 0;
        s.ys.forEach((v, i) => { if (Math.abs(v - y) < Math.abs(s.ys[li] - y)) li = i; });
        return { t, fret, li, midi: fret === null ? null : tab.midis[N - 1 - li] + fret };
      });
      const put = (t, li, fret) => { t.textContent = String(fret); t.setAttribute('y', (s.ys[li] + dy).toFixed(2)); };
      if (found.length === 1) {
        const f = found[0];
        if (f.midi === null) return;
        const tag = STRING_RE.exec(String(abcText || '').slice(el.startChar, el.endChar));
        const pos = tag ? positions(tab, f.midi)[Number(tag[1]) - 1] : null;
        entry.midi = f.midi;
        entry.string = f.li + 1;
        entry.auto = f.li + 1;
        entry.fret = f.fret;
        if (pos && pos.fret !== null) {
          put(f.t, pos.string - 1, pos.fret);
          entry.string = pos.string;
          entry.fret = pos.fret;
          entry.chosen = true;
        }
      } else {
        // Ό,τι δεν παίζεται μαζί με τα άλλα γράφεται «?» σε ελεύθερη χορδή, ποτέ πάνω σε άλλον αριθμό
        const known = found.filter(f => f.midi !== null).map(f => f.midi);
        const shape = chordShape(known, tab);
        const marks = shape.played.map(c => ({ li: N - 1 - c.line, text: c.fret }));
        const free = s.ys.map((_, li) => li).filter(li => !marks.some(m => m.li === li)).reverse();
        for (let k = shape.missing + found.length - known.length; k > 0 && free.length; k--) marks.push({ li: free.shift(), text: '?' });
        found.forEach((f, i) => { if (marks[i]) put(f.t, marks[i].li, marks[i].text); else f.t.remove(); });
      }
    });
  }
  function numberOffset(t, s) { // απόσταση της γραμμής βάσης του αριθμού από τη χορδή του
    const y = Number(t.getAttribute('y')), b = box(t), mid = b.y + b.height / 2;
    let near = s.ys[0];
    s.ys.forEach(v => { if (Math.abs(v - mid) < Math.abs(near - mid)) near = v; });
    return y - near;
  }

  function backgrounds(w, paper) {
    w.querySelectorAll('.abcjs-tabNumber text').forEach(t => {
      const b = box(t);
      const r = make('rect', { x: (b.x - 0.8).toFixed(2), y: (b.y + b.height * 0.2).toFixed(2), width: (b.width + 1.6).toFixed(2), height: (b.height * 0.62).toFixed(2), class: 'abcjs-tab-bg' });
      r.style.setProperty('fill', paper, 'important');
      t.parentNode.insertBefore(r, t);
    });
  }

  // Φεύγει το πεντάγραμμο, κλείνει το κενό. Οι νότες κρατούν το στοιχείο τους (.abcjs-note) με τον αριθμό μέσα του,
  // άρα επιλογή, χρωματισμός και κλικ της ABCJS δουλεύουν όπως πριν
  function onlyTab(svg, systems, label, paper) {
    systems.forEach((s, idx) => {
      const w = s.el;
      const height = s.bottom - s.top;
      const mid = (s.top + s.bottom) / 2;
      const kids = Array.from(w.children);
      const tabAt = kids.findIndex(k => k === s.tabStaff || k.contains(s.tabStaff));
      const upper = [];
      const lyrics = [];
      const noteNodes = new Set(s.notes.map(n => n.node));
      kids.slice(0, tabAt).forEach(k => {
        const c = cls(k);
        if (noteNodes.has(k) || /\babcjs-(note|rest)\b/.test(c)) {
          const rest = /\babcjs-rest\b/.test(c);
          Array.from(k.children).forEach(ch => {
            const cc = cls(ch);
            if (/abcjs-(chord|annotation)/.test(cc)) upper.push(ch);
            else if (/abcjs-lyric/.test(cc)) lyrics.push(ch);
            else if (rest && ch.tagName === 'path') shiftY(ch, mid - box(ch).y - box(ch).height / 2);
            else ch.remove();
          });
          return;
        }
        if (/abcjs-(part|tempo|ending|title|text|bar-number)\b/.test(c)) { upper.push(k); return; }
        if (/abcjs-time-signature/.test(c)) {
          const b = box(k), z = Math.min(1, height / b.height);
          k.setAttribute('transform', `translate(${(b.x * (1 - z)).toFixed(2)} ${(mid - (b.y + b.height / 2) * z).toFixed(2)}) scale(${z.toFixed(3)})`);
          return;
        }
        k.remove(); // κλειδί, οπλισμός, δοκάρια, συζεύξεις, τρίηχα, διαστολές του πενταγράμμου
      });

      // Οι διαστολές πιάνουν και τα δύο: κόβονται στο ύψος της ταμπλατούρας
      const cut = (q, parent) => {
        const b = box(q);
        if (b.height <= height + 6) return;
        make('rect', { x: b.x.toFixed(2), y: s.top.toFixed(2), width: Math.max(0.7, b.width).toFixed(2), height: height.toFixed(2), fill: 'currentColor' }, parent);
        q.remove();
      };
      kids.slice(tabAt).forEach(k => {
        if (/abcjs-bar\b/.test(cls(k))) {
          const parts = Array.from(k.querySelectorAll('path'));
          const dots = parts.filter(q => box(q).height < 6);
          dots.sort((a, b) => box(a).y - box(b).y).forEach((q, i) => {
            const b = box(q);
            const off = s.ys.length % 2 ? s.gap / 2 : s.gap;
            shiftY(q, mid + (i < dots.length / 2 ? -off : off) - b.y - b.height / 2);
          });
          parts.forEach(q => cut(q, k));
        } else if (k.tagName === 'path') cut(k, w);
      });

      // Ο αριθμός μπαίνει μέσα στο στοιχείο της νότας του
      const numbers = [];
      s.notes.forEach(({ el, node, before }) => {
        const q = s.placed.find(p => p.node === node);
        if (!q || el.rest) return;
        if (q.el) {
          numbers.push({ x: q.x, texts: Array.from(q.el.querySelectorAll('text')) });
          Array.from(q.el.childNodes).forEach(c => node.appendChild(c));
          q.el.remove();
          q.el = node;
        } else { // σύζευξη που συνεχίζεται: ο ίδιος αριθμός σε παρένθεση
          const prev = numbers[numbers.length - 1];
          // Σύζευξη που περνά σε νέα γραμμή: ο αριθμός είναι στο τέλος της προηγούμενης
          const tied = !prev && before && el.pitches && el.pitches.some(n => n.endTie);
          const from = prev ? prev.texts : (tied ? Array.from(before.querySelectorAll('.abcjs-tab-number, .abcjs-tab-tied')) : []);
          const drop = prev || !from.length ? 0 : s.top - Number(before.getAttribute('data-tab-top'));
          from.forEach(t => {
            const n = make('text', { x: q.x.toFixed(2), y: (Number(t.getAttribute('y')) + drop).toFixed(2), 'text-anchor': 'middle', 'font-size': 10, 'font-family': 'Arial', opacity: 0.65, class: 'abcjs-tab-tied', fill: 'currentColor' }, node, `(${t.textContent.trim().replace(/[()]/g, '')})`);
            const b = box(n);
            const r = make('rect', { x: b.x.toFixed(2), y: (b.y + b.height * 0.2).toFixed(2), width: b.width.toFixed(2), height: (b.height * 0.62).toFixed(2), class: 'abcjs-tab-bg' });
            r.style.setProperty('fill', paper, 'important');
            node.insertBefore(r, n);
          });
          q.el = node;
        }
      });
      // Πάνω από τις γραμμές της ταμπλατούρας
      s.notes.forEach(({ node }) => { w.appendChild(node); node.setAttribute('data-tab-top', s.top.toFixed(2)); });

      let low = s.bottom + 8;
      if (lyrics.length) {
        const y = Math.min(...lyrics.map(q => box(q).y));
        lyrics.forEach(q => shiftY(q, low - y));
        low += Math.max(...lyrics.map(q => box(q).y + box(q).height)) - y + 4;
      }
      let high = s.top - 8;
      if (upper.length) {
        const boxes = upper.map(box);
        const dy = s.top - 7 - Math.max(...boxes.map(b => b.y + b.height));
        upper.forEach(q => shiftY(q, dy));
        high = Math.min(high, Math.min(...boxes.map(b => b.y)) + dy);
      }
      if (idx === 0 && label) { // πάνω από τις συγχορδίες, για να μην τις ακουμπά
        const b = box(label);
        const bottom = high - 2;
        label.setAttribute('transform', `translate(${(s.left - b.x).toFixed(1)} ${(bottom - b.y - b.height).toFixed(1)})`);
        high = bottom - b.height;
      }
      s.high = high;
      s.low = low;
    });

    // Τα συστήματα στοιβάζονται ξανά χωρίς τον χώρο του πενταγράμμου. Ό,τι υπάρχει ανάμεσά τους (υπότιτλοι) τα ακολουθεί
    const order = Array.from(svg.children).filter(e => e.tagName === 'g' || e.tagName === 'text');
    const vb = viewBox(svg);
    const origin = vb ? vb[1] : 0; // με oneSvgPerLine το svg κάθε γραμμής αρχίζει εκεί που τελείωσε το προηγούμενο
    let y = null, shift = 0;
    const bySys = new Map(systems.map(s => [s.el, s]));
    const flat = order.reduce((a, e) => a.concat(bySys.has(e) || !e.querySelector('g.abcjs-staff-wrapper') ? [e] : Array.from(e.children)), []);
    let last = null;
    flat.forEach(e => {
      const s = bySys.get(e);
      if (s) {
        if (y === null) y = Math.min(s.high, last !== null ? last + 6 : origin + (origin ? 2 : 10));
        shift = y - s.high;
        shiftY(e, shift);
        s.dy = shift;
        s.placed.forEach(p => { p.dy = shift; });
        y += s.low - s.high + 14;
        last = y;
        return;
      }
      const b = e.getBBox && box(e);
      if (!b || !b.height) return;
      if (y === null) { last = Math.max(last === null ? origin : last, b.y + b.height); return; }
      shiftY(e, y - b.y);
      y += b.height + 6;
      last = y;
    });
    resize(svg, last - origin);
  }

  function viewBox(svg) {
    const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    return vb.length === 4 && vb[2] > 0 && vb[3] > 0 ? vb : null;
  }

  function resize(svg, height) {
    const host = svg.parentElement;
    const vb = viewBox(svg);
    let ratio = 1;
    if (vb) {
      const oldH = vb[3];
      vb[3] = Math.ceil(height);
      ratio = vb[3] / oldH;
      svg.setAttribute('viewBox', vb.join(' '));
      const h = parseFloat(svg.getAttribute('height'));
      if (h > 0 && !/%/.test(svg.getAttribute('height'))) svg.setAttribute('height', String(h * ratio));
      if (host && /%$/.test(host.style.paddingBottom)) { // responsive: 'resize'
        host.style.paddingBottom = `${(vb[3] / vb[2] * 100).toFixed(3)}%`;
        return;
      }
    } else {
      // Επιλογή scale: μεγέθυνση με CSS. Πάνω από 1 η ABCJS γράφει ύψος ήδη μεγεθυμένο, κάτω από 1 το κανονικό
      const zoom = /scale\(\s*([\d.]+)/.exec(svg.style.transform || '');
      const h = Math.ceil(height * (zoom ? Math.max(1, Number(zoom[1])) : 1));
      ratio = h / (parseFloat(svg.getAttribute('height')) || h);
      svg.setAttribute('height', String(h));
    }
    // Η ABCJS γράφει σταθερό ύψος και στο στοιχείο που έχει το svg. Με oneSvgPerLine και στο στοιχείο που έχει όλες τις γραμμές
    const px = pxHeight(host);
    if (!px) return;
    host.style.height = `${(px * ratio).toFixed(1)}px`;
    const outer = isLineSvg(svg) ? host.parentElement : null;
    const all = pxHeight(outer);
    if (all) outer.style.height = `${Math.max(0, all + px * (ratio - 1)).toFixed(1)}px`;
  }
  function pxHeight(e) { return e && /px$/.test(e.style.height) ? parseFloat(e.style.height) : 0; }

  return Object.freeze({
    VERSION, TUNINGS, MAX_FRET, MAX_STRINGS,
    parseTuning, shiftTuning, tuningToText, tuningNames,
    read, write, getView, setView,
    getTab, abcjsOptions, lineBreaks, finish,
    positions, setString,
    isNoise, cleanWarnings
  });
}));
