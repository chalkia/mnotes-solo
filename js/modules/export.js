/**
 * mNotes Export & PDF Module
 */

window.mNotes = window.mNotes || {};
window.mNotes.ui = window.mNotes.ui || {};
window.mNotes.ui.export = window.mNotes.ui.export || {};

(function(exportMod) {

    function getChordRxStr(overrideRx) {
        return overrideRx
            || (typeof window !== 'undefined' && window.MNOTES_CHORD_RX_STR)
            || "([A-G][b#]?[a-zA-Z0-9#\\/+-]*|[a-g][b#]?)(?![a-z])";
    }

    function normalizeMarkupLine(text, chordRxStr) {
        if (text == null) return "";
        if (typeof window !== 'undefined' && typeof window.normalizeChordMarkup === 'function') {
            return window.normalizeChordMarkup(text);
        }
        const rx = getChordRxStr(chordRxStr);
        return String(text)
            .replace(new RegExp(`\\[${rx}\\][ ]?`, 'g'), "!$1 ")
            .replace(new RegExp(`!${rx}![ ]?`, 'g'), "!$1 ");
    }

    function splitIntoWords(str) {
        if (!str) return [];
        let matches = str.match(/\S+\s*/g);
        if (!matches) return [str];
        let leadingSpaces = str.match(/^\s+/);
        if (leadingSpaces) {
            matches.unshift(leadingSpaces[0]);
        }
        return matches;
    }

    exportMod.formatIntroText = function(text, song, transposeVal, chordRxStr) {
        if (!text) return "";
        const baseKey = (song && song.key) ? song.key : "-";
        const tVal = typeof transposeVal === 'number' ? transposeVal : 0;
        const cm = (typeof window !== 'undefined' && window.MNotesChordMarkup) ? window.MNotesChordMarkup : null;
        if (cm && typeof cm.tokenizeBangLine === 'function') {
            return cm.tokenizeBangLine(String(text).replace(/\r\n?/g, '\n')).map(tok => {
                if (tok.type === 'chord') {
                    let noteDisp = tok.chord;
                    if (typeof getNote === 'function') {
                        try { noteDisp = getNote(tok.chord, tVal, { baseKey: baseKey, keyTranspose: tVal }); } catch(e) {}
                    }
                    return `<span class="chord inline-chord" style="margin-right: 5px;">${noteDisp}</span>`;
                }
                return tok.type === 'tag' ? tok.raw : tok.value;
            }).join('');
        }
        const rx = getChordRxStr(chordRxStr);
        const normalized = normalizeMarkupLine(text, rx);
        const bangRegex = new RegExp(`!${rx}`, 'g');
        return normalized.replace(bangRegex, (match, chord) => {
            let noteDisp = chord;
            if (typeof getNote === 'function') {
                try { noteDisp = getNote(chord, tVal, { baseKey: baseKey, keyTranspose: tVal }); } catch(e) {}
            }
            return `<span class="chord inline-chord" style="margin-right: 5px;">${noteDisp}</span>`;
        });
    };

    function resolveActiveSongVariant(songId) {
        let s = library.find(x => x && x.id === songId);
        if (!s) return null;
        if (typeof window.getVersionGroup === 'function') {
            const group = window.getVersionGroup(s.id);
            if (group.length > 1) {
                const masterId = group[0].id;
                const activeVersions = JSON.parse(localStorage.getItem('mnotes_active_version') || '{}');
                const rememberedId = activeVersions[masterId];
                const activeSong = rememberedId ? library.find(x => x && x.id === rememberedId) : null;
                if (activeSong) s = activeSong;
            }
        }
        return s;
    }

    function resolveEffectivePrintPrefs(opts) {
        let base = null;
        if (typeof window.getPrintPreferences === 'function') {
            base = window.getPrintPreferences();
        } else {
            let legacy = {};
            try { legacy = JSON.parse(localStorage.getItem('mnotes_settings') || '{}') || {}; } catch (e) {}
            if ((!legacy || Object.keys(legacy).length === 0) && typeof userSettings !== 'undefined' && userSettings) {
                legacy = userSettings;
            }
            const capoPref = (typeof window.getPrintMyCapo === 'function')
                ? !!window.getPrintMyCapo()
                : (localStorage.getItem('mnotes_pref_print_my_capo') !== 'false');
            base = {
                lyricsOnly: legacy.printLyricsOnly === true,
                printMyCapo: capoPref,
                cover: (legacy.pdfCoverPage === false) ? 'none' : 'simple',
                toc: legacy.pdfTableOfContents !== false,
                tocKey: true,
                songNumbers: legacy.pdfPageNumbers !== false
            };
        }
        const o = (opts && typeof opts === 'object') ? opts : {};
        return {
            lyricsOnly: (typeof o.lyricsOnly === 'boolean') ? o.lyricsOnly : !!base.lyricsOnly,
            printMyCapo: (typeof o.printMyCapo === 'boolean') ? o.printMyCapo : !!base.printMyCapo,
            cover: (o.cover === 'none' || o.cover === 'simple') ? o.cover : (base.cover === 'none' ? 'none' : 'simple'),
            toc: (typeof o.toc === 'boolean') ? o.toc : !!base.toc,
            tocKey: (typeof o.tocKey === 'boolean') ? o.tocKey : (base.tocKey !== false),
            songNumbers: (typeof o.songNumbers === 'boolean') ? o.songNumbers : !!base.songNumbers
        };
    }

    exportMod.closePrintOptionsModal = function() {
        const modal = (typeof document !== 'undefined' && document.getElementById) ? document.getElementById('printOptionsModal') : null;
        if (modal) modal.style.display = 'none';
    };

    exportMod.openPrintOptionsModal = function() {
        if (typeof canUserPerform === 'function' && !canUserPerform('PRINT')) {
            if (typeof onSongLimitReached === 'function') onSongLimitReached('print');
            else if (typeof onSongLimitReached === 'function') onSongLimitReached('print');
            else if (typeof promptUpgrade === 'function') promptUpgrade(t('msg_print_setlist_pdf'));
            return;
        }
        const modal = document.getElementById('printOptionsModal');
        if (!modal) {
            console.warn('[ExportPDF] #printOptionsModal not found; falling back to executePrintPDF({})');
            return exportMod.executePrintPDF({});
        }

        const prefs = resolveEffectivePrintPrefs();
        const elLyrics = document.getElementById('printOptLyricsOnly');
        const elCapo = document.getElementById('printOptMyCapo');
        const elCover = document.getElementById('printOptCover');
        const elToc = document.getElementById('printOptToc');
        const elTocKey = document.getElementById('printOptTocKey');
        const elTocKeyRow = document.getElementById('printOptTocKeyRow');
        const elNums = document.getElementById('printOptSongNumbers');
        const btnConfirm = document.getElementById('btnConfirmPrintPdf');

        if (elLyrics) elLyrics.checked = !!prefs.lyricsOnly;
        if (elCapo) elCapo.checked = !!prefs.printMyCapo;
        if (elCover) elCover.value = (prefs.cover === 'none') ? 'none' : 'simple';
        if (elToc) elToc.checked = !!prefs.toc;
        if (elTocKey) elTocKey.checked = prefs.tocKey !== false;
        if (elNums) elNums.checked = !!prefs.songNumbers;

        const syncTocKeyEnabled = () => {
            const tocOn = !elToc || !!elToc.checked;
            if (elTocKey) elTocKey.disabled = !tocOn;
            if (elTocKeyRow) elTocKeyRow.style.opacity = tocOn ? '1' : '0.45';
        };
        if (elToc) elToc.onchange = syncTocKeyEnabled;
        syncTocKeyEnabled();

        if (btnConfirm) {
            btnConfirm.onclick = () => {
                const chosen = {
                    lyricsOnly: elLyrics ? !!elLyrics.checked : false,
                    printMyCapo: elCapo ? !!elCapo.checked : true,
                    cover: (elCover && elCover.value === 'none') ? 'none' : 'simple',
                    toc: elToc ? !!elToc.checked : true,
                    tocKey: elTocKey ? !!elTocKey.checked : true,
                    songNumbers: elNums ? !!elNums.checked : true
                };
                if (typeof window.savePrintPreferences === 'function') {
                    window.savePrintPreferences(chosen);
                }
                exportMod.closePrintOptionsModal();
                exportMod.executePrintPDF(chosen);
            };
        }

        modal.style.display = 'flex';
    };

    exportMod.printPDF = function(opts) {
        if (typeof canUserPerform === 'function' && !canUserPerform('PRINT')) {
            if (typeof onSongLimitReached === 'function') onSongLimitReached('print');
            else if (typeof promptUpgrade === 'function') promptUpgrade(t('msg_print_setlist_pdf'));
            return;
        }

        if (!liveSetlist || liveSetlist.length === 0) {
            showToast(t('msg_list_empty'), "warning");
            return;
        }

        const modalEl = (typeof document !== 'undefined' && document.getElementById) ? document.getElementById('printOptionsModal') : null;
        if (!(opts && opts.immediate) && modalEl) {
            exportMod.openPrintOptionsModal();
            return;
        }

        exportMod.executePrintPDF(opts);
    };

    exportMod.executePrintPDF = function(opts) {
        if (typeof canUserPerform === 'function' && !canUserPerform('PRINT')) {
            if (typeof onSongLimitReached === 'function') onSongLimitReached('print');
            else if (typeof promptUpgrade === 'function') promptUpgrade(t('msg_print_setlist_pdf'));
            return; 
        }

        if (!liveSetlist || liveSetlist.length === 0) {
            showToast(t('msg_list_empty'), "warning");
            return;
        }

        const eff = resolveEffectivePrintPrefs(opts);
        var showToC = eff.toc;
        var showTocKey = eff.toc && eff.tocKey;
        var showSongNumbers = eff.songNumbers;
        var showCoverPage = eff.cover !== 'none';
        var printLyricsOnly = eff.lyricsOnly;
        var initialPrintMyCapo = eff.printMyCapo;

        const chordRx = getChordRxStr();

        function buildPrintPagesHtml(printMyCapoFlag) {
            var fullHtmlBody = "";

            // Cover Page Generation
            if (showCoverPage) {
            var activeListName = "";
            if (typeof viewMode !== 'undefined' && viewMode === 'setlist') {
                if (window.mNotes && window.mNotes.logic && window.mNotes.logic.setlists && typeof window.mNotes.logic.setlists.getActiveName === 'function') {
                    activeListName = window.mNotes.logic.setlists.getActiveName() || "";
                } else if (window.mNotes && window.mNotes.logic && window.mNotes.logic.setlists && typeof window.mNotes.logic.setlists.getActiveNameKey === 'function') {
                    activeListName = localStorage.getItem(window.mNotes.logic.setlists.getActiveNameKey()) || "";
                } else {
                    var groupId = (typeof currentGroupId !== 'undefined') ? currentGroupId : 'personal';
                    var activeKey = groupId === 'personal' ? 'mnotes_active_personal_setlist' : `mnotes_active_band_setlist_${groupId}`;
                    activeListName = localStorage.getItem(activeKey) || "";
                }
            }

            var coverTitle = activeListName || (typeof t === 'function' ? t('lbl_personal_library') : 'Προσωπική Βιβλιοθήκη');
            var today = new Date().toLocaleDateString(typeof currentLang !== 'undefined' && currentLang === 'en' ? 'en-US' : 'el-GR', {
                year: 'numeric',
                month: 'long',
                day: 'numeric'
            });

            var coverHtml = `
                <div class="cover-page page-break">
                    <div class="cover-content">
                        <img src="icon-192solo.png" class="cover-logo" alt="Logo">
                        <h1 class="cover-title">${coverTitle}</h1>
                        <div class="cover-divider"></div>
                        <p class="cover-subtitle">${'mNotes Solo'}</p>
                        <div class="cover-footer">
                            <p class="cover-date">${today}</p>
                        </div>
                    </div>
                </div>
            `;
            fullHtmlBody += coverHtml;
        }

        if (showToC) {
            let tocHtml = `
                <div class="song-page page-break">
                    <img src="icon-192solo.png" class="logo" alt="Logo">
                    <h1>${t('lbl_toc')}</h1>
                    <ul class="print-toc-list" style="font-size: 18px; line-height: 1.6; margin-top: 40px; list-style-type: none; padding-left: 0;">
            `;
            let tocPrintedCount = 0;
            liveSetlist.forEach((item) => {
            let songId = typeof item === 'object' ? item.id : item;
            let s = resolveActiveSongVariant(songId);
            if (!s) {
                console.warn('[ExportPDF] Skipping missing/deleted song in ToC:', songId);
                return;
            }
            tocPrintedCount++;
            let sTitle = s.title || t('lbl_untitled');
            let sArtist = s.artist ? `<span style="color:#666; font-size:14px;"> - ${s.artist}</span>` : "";
            let realKey = (s.key && s.key !== '-') ? s.key : '';
            let pTrans = s.personal_transpose || 0;
            if (realKey && typeof getNote === 'function') {
                realKey = getNote(realKey, pTrans, { baseKey: realKey, keyTranspose: pTrans });
            }
            let tocKeyBadge = (showTocKey && realKey && realKey !== '-')
                ? ` <span class="toc-key-badge" style="margin-left:8px; font-weight:700; color:#333;">(${realKey})</span>`
                : '';
            let tocNum = showSongNumbers ? `<strong>${tocPrintedCount}.</strong> ` : '';
            tocHtml += `<li style="margin-bottom: 10px; border-bottom: 1px dashed #ccc; padding-bottom: 5px;">
                            ${tocNum}${sTitle} ${sArtist}${tocKeyBadge}
                        </li>`;
        });
            tocHtml += `</ul></div>`;
            fullHtmlBody += tocHtml; 
        }

        const printableSongs = [];
        liveSetlist.forEach((item) => {
            let songId = typeof item === 'object' ? item.id : item;
            let s = resolveActiveSongVariant(songId);
            if (!s) {
                console.warn('[ExportPDF] Skipping missing/deleted song in print:', songId);
                return;
            }
            printableSongs.push(s);
        });

        printableSongs.forEach((s, pIndex) => {

            var title = s.title || t('lbl_untitled');
            var artist = s.artist || "";
            var bodyRaw = s.body || "";
            var displayKey = s.key || "-";
            var personalTranspose = s.personal_transpose || 0;
            var effCapo = (s.personal_capo !== undefined && s.personal_capo !== null) ? (parseInt(s.personal_capo, 10) || 0) : 0;
            var capoPrint = printMyCapoFlag ? effCapo : 0;
            
            if (typeof getNote === 'function' && displayKey !== "-") {
                displayKey = getNote(displayKey, personalTranspose, { baseKey: displayKey, keyTranspose: personalTranspose }); 
            }
            
            var key = displayKey;
            if (capoPrint > 0) {
                key += ` <span style="background-color:#e74c3c; color:#fff; padding:2px 6px; border-radius:4px; font-size:12px; font-weight:bold; margin-left:8px; vertical-align:middle;">CAPO ${capoPrint}</span>`;
            }
            var transposeVal = personalTranspose - capoPrint;
            
            var introRaw = s.intro || "";
            var interRaw = s.interlude || "";
            var introSectionHtml = "";

            function formatIntroText(text) {
                return exportMod.formatIntroText(text, s, transposeVal, chordRx);
            }

            const secLabels = (typeof getStageSectionLabels === 'function')
                ? getStageSectionLabels()
                : { introEscaped: 'Intro', interEscaped: 'Inter' };
            if (introRaw.trim() !== "" && !printLyricsOnly) introSectionHtml += `<div class="intro-line"><strong>${secLabels.introEscaped}:</strong> ${formatIntroText(introRaw)}</div>`;
            if (interRaw.trim() !== "" && !printLyricsOnly) introSectionHtml += `<div class="intro-line"><strong>${secLabels.interEscaped}:</strong> ${formatIntroText(interRaw)}</div>`;
            
            let introBlock = introSectionHtml !== "" ? `<div class="intro-section">${introSectionHtml}</div>` : "";
            title = title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();

            var activeMarkupDict = {};
            if (window.mNotes && window.mNotes.ui && window.mNotes.ui.player && typeof window.mNotes.ui.player.formatMarkup === 'function') {
                bodyRaw = window.mNotes.ui.player.formatMarkup(bodyRaw, s, {
                    mode: 'print',
                    transposeVal: transposeVal,
                    songTranspose: personalTranspose,
                    capo: capoPrint,
                    lyricsOnly: printLyricsOnly
                });
                if (typeof window.mNotes.ui.player.getMarkupDictionary === 'function') {
                    activeMarkupDict = window.mNotes.ui.player.getMarkupDictionary() || {};
                }
            } else if (typeof formatStrumming === 'function') {
                bodyRaw = formatStrumming(bodyRaw);
            }
            // No pre-injection of spaces before lyrics-only stripping

            var lines = bodyRaw.split('\n');
            var htmlBody = "";
            var inSection = false;

            function renderPrintRow(line) {
                let trimmed = line.trim();
                if (trimmed === '') {
                    htmlBody += '<div class="print-row empty-row">&nbsp;</div>';
                    return;
                }
                if (/^___SCORE_\d+___$/.test(trimmed)) {
                    htmlBody += `<div class="print-row score-row">${trimmed}</div>`;
                    return;
                }
                if (/^___CUE_\d+___$/.test(trimmed)) {
                    htmlBody += `<div class="print-row cue-row">${trimmed}</div>`;
                    return;
                }
                if (/^___STRUM_\d+___$/.test(trimmed)) {
                    htmlBody += `<div class="print-row strum-row">${trimmed}</div>`;
                    return;
                }
                const cm = (typeof window !== 'undefined' && window.MNotesChordMarkup) ? window.MNotesChordMarkup : null;
                let rawLyrics = (cm && typeof cm.stripChordsFromLine === 'function')
                    ? cm.stripChordsFromLine(line)
                    : line.replace(new RegExp(`\\[${chordRx}\\]`, 'g'), '').replace(new RegExp(`!${chordRx}!?`, 'g'), '');
                let rawLyricsNoPh = rawLyrics.replace(/___[A-Z]+_\d+___/g, '');
                let hasText = /[\p{L}]/u.test(rawLyricsNoPh);
                let hasPlaceholders = /___[A-Z]+_\d+___/.test(line);
                let isChordsOnly = !hasText && !hasPlaceholders;
                let rowClass = isChordsOnly ? 'print-row chords-only-row' : 'print-row';
                if (line.includes('|') && isChordsOnly) rowClass += ' chords-grid-row';
                var rowHtml = `<div class="${rowClass}">`;

                if ((line.indexOf('!') === -1 && line.indexOf('[') === -1) || printLyricsOnly) { 
                    let pureText = line;
                    if (printLyricsOnly) {
                        pureText = rawLyrics.replace(/\s{2,}/g, ' ').trim();
                    }
                    let safeText = pureText.replace(/ /g, '&nbsp;'); 
                    rowHtml += `<div class="token"><div class="lyric-only">${(safeText && safeText.length > 0) ? safeText : "&nbsp;"}</div></div>`; 
                } else { 
                    let rawTokens = [];
                    if (cm && typeof cm.tokenizeBangLine === 'function') {
                        const toks = cm.tokenizeBangLine(line);
                        let pendingChord = null;
                        const flushPending = () => {
                            if (pendingChord !== null) {
                                rawTokens.push({ chord: pendingChord, lyric: "" });
                                pendingChord = null;
                            }
                        };
                        toks.forEach(tok => {
                            if (tok.type === 'chord') {
                                flushPending();
                                let noteDisp = tok.chord;
                                if (typeof getNote === 'function') {
                                    try { noteDisp = getNote(tok.chord, transposeVal, { baseKey: s.key, keyTranspose: transposeVal }); } catch(e) {}
                                }
                                pendingChord = noteDisp;
                            } else {
                                let textVal = tok.type === 'tag' ? tok.raw : tok.value;
                                let words = splitIntoWords(textVal);
                                if (words.length === 0) {
                                    flushPending();
                                } else if (pendingChord !== null) {
                                    rawTokens.push({ chord: pendingChord, lyric: words[0] });
                                    pendingChord = null;
                                    for (let j = 1; j < words.length; j++) {
                                        rawTokens.push({ chord: "", lyric: words[j] });
                                    }
                                } else {
                                    words.forEach(w => rawTokens.push({ chord: "", lyric: w }));
                                }
                            }
                        });
                        flushPending();
                    } else {
                        line = normalizeMarkupLine(line, chordRx);
                        var parts = line.split('!'); 
                        if (parts[0]) {
                            let words = splitIntoWords(parts[0]);
                            words.forEach(w => rawTokens.push({ chord: "", lyric: w }));
                        }
                        for (var i = 1; i < parts.length; i++) { 
                            var m = parts[i].match(new RegExp(`^${chordRx}\\s?(.*)`)); 
                            if (m) {
                                let chordRaw = m[1];
                                let lyricsRaw = m[2] || ""; 
                                let noteDisp = chordRaw;
                                if (typeof getNote === 'function') {
                                    try { noteDisp = getNote(chordRaw, transposeVal, { baseKey: s.key, keyTranspose: transposeVal }); } catch(e) {}
                                }
                                let words = splitIntoWords(lyricsRaw);
                                if (words.length === 0) {
                                    rawTokens.push({ chord: noteDisp, lyric: "" });
                                } else {
                                    rawTokens.push({ chord: noteDisp, lyric: words[0] });
                                    for (let j = 1; j < words.length; j++) {
                                        rawTokens.push({ chord: "", lyric: words[j] });
                                    }
                                }
                            } else {
                                let words = splitIntoWords(parts[i] || "");
                                words.forEach(w => rawTokens.push({ chord: "", lyric: w }));
                            }
                        }
                    }

                    // Group adjacent tokens into word groups
                    let groups = [];
                    let currentGroup = [];
                    rawTokens.forEach(t => {
                        if (currentGroup.length === 0) {
                            currentGroup.push(t);
                        } else {
                            let prev = currentGroup[currentGroup.length - 1];
                            let endsWithSpace = /\s$/.test(prev.lyric);
                            let startsWithSpace = /^\s/.test(t.lyric);
                            if (!endsWithSpace && !startsWithSpace) {
                                currentGroup.push(t);
                            } else {
                                groups.push(currentGroup);
                                currentGroup = [t];
                            }
                        }
                    });
                    if (currentGroup.length > 0) {
                        groups.push(currentGroup);
                    }

                    function createExportTokenHtml(c, l, isChordsOnly) {
                        let safeLyric = l ? l.replace(/ /g, '&nbsp;') : "";
                        if (isChordsOnly) {
                            return `<div class="token"><div class="chord inline-chord">${c || ""}${safeLyric}</div></div>`;
                        } else {
                            let chordHtml = (c && c.trim() !== "") ? `<div class="chord">${c}</div>` : `<div class="chord empty">&nbsp;</div>`;
                            let lyricHtml = `<div class="lyric">${safeLyric !== "" ? safeLyric : "&nbsp;"}</div>`;
                            return `<div class="token">${chordHtml}${lyricHtml}</div>`;
                        }
                    }

                    // Append groups to rowHtml
                    groups.forEach(g => {
                        if (g.length === 1) {
                            rowHtml += createExportTokenHtml(g[0].chord, g[0].lyric, isChordsOnly);
                        } else {
                            rowHtml += `<div class="token-group">`;
                            g.forEach(t => {
                                rowHtml += createExportTokenHtml(t.chord, t.lyric, isChordsOnly);
                            });
                            rowHtml += `</div>`;
                        }
                    });
                }
                rowHtml += '</div>';
                htmlBody += rowHtml;
            }

            lines.forEach(function(line) {
                // Check start of section
                let startMatch = line.match(/(?:!(cho|ver|bri|tab)\b|!(soc|sov|sob|sot)\b!?|\{(soc|sov|sob|sot|start_of_chorus|start_of_verse|start_of_bridge|start_of_tab)\})/i);
                if (startMatch) {
                    if (inSection) { htmlBody += '</div>'; inSection = false; }
                    let rawTag = (startMatch[1] || startMatch[2] || startMatch[3] || '').toLowerCase();
                    let sectionClass = 'chorus-section';
                    let labelText = (typeof t === 'function' ? t('lbl_chorus') : null) || 'ΡΕΦΡΕΝ';
                    if (rawTag.includes('v') || rawTag.includes('verse')) { sectionClass = 'verse-section'; labelText = (typeof t === 'function' ? t('lbl_verse') : null) || 'ΚΟΥΠΛΕ'; }
                    else if (rawTag.includes('b') || rawTag.includes('bridge')) { sectionClass = 'bridge-section'; labelText = (typeof t === 'function' ? t('lbl_bridge') : null) || 'ΓΕΦΥΡΑ'; }
                    else if (rawTag.includes('t') || rawTag.includes('tab')) { sectionClass = 'tab-section'; labelText = 'TAB'; }

                    htmlBody += `<div class="print-section ${sectionClass}">`;
                    if (sectionClass === 'chorus-section') {
                        htmlBody += `<div class="print-section-label">${labelText}</div>`;
                    }
                    inSection = true;

                    line = line.replace(/(?:!(?:cho|ver|bri|tab)\b\s*|!(?:soc|sov|sob|sot)\b!?\s*|\{(?:soc|sov|sob|sot|start_of_chorus|start_of_verse|start_of_bridge|start_of_tab)\}\s*)/gi, '').trim();
                    if (line.length === 0) return;
                }

                // Check end of section
                if (/!\/|!(?:eoc|eov|eob|eot)\b!?|\{(?:eoc|eov|eob|eot|end_of_chorus|end_of_verse|end_of_bridge|end_of_tab)\}/i.test(line)) {
                    let stripped = line.replace(/\s*(!\/|!(?:eoc|eov|eob|eot)\b!?|\{(?:eoc|eov|eob|eot|end_of_chorus|end_of_verse|end_of_bridge|end_of_tab)\})\s*$/gi, '').trim();
                    if (stripped.length > 0) {
                        renderPrintRow(stripped);
                    }
                    if (inSection) {
                        htmlBody += '</div>';
                        inSection = false;
                    }
                    return;
                }

                renderPrintRow(line);
            });
            if (inSection) { htmlBody += '</div>'; }

            // Replace all markup dictionary placeholders (___CUE_n___, ___SCORE_n___, ___STRUM_n___)
            const mergedDict = Object.assign({}, (typeof strumDictionary !== 'undefined' && strumDictionary) ? strumDictionary : {}, activeMarkupDict || {});
            Object.keys(mergedDict).forEach(placeholder => {
                htmlBody = htmlBody.split(placeholder).join(mergedDict[placeholder]);
            });
            // Safety net: never leak raw placeholders to print output
            const leftover = htmlBody.match(/___[A-Z]+_\d+___/g);
            if (leftover && leftover.length > 0) {
                console.warn('[ExportPDF] Unresolved markup placeholder(s) removed:', leftover);
                htmlBody = htmlBody.replace(/___[A-Z]+_\d+___/g, '');
            }

            let pageBreakClass = pIndex < printableSongs.length - 1 ? 'page-break' : '';
            let songNumberHtml = showSongNumbers ? `<span style="color: #666; margin-right: 8px;">${pIndex + 1}.</span>` : "";
            
            fullHtmlBody += `
                <div class="song-page ${pageBreakClass}">
                    <img src="icon-192solo.png" class="logo" alt="Logo">
                    <h1>${songNumberHtml}${title}</h1>
                    <h2>${artist}</h2>
                    ${printLyricsOnly ? '' : `<div class="meta-container"><div class="meta">Key: ${key}</div></div>`}
                    ${introBlock}
                    <div class="content">${htmlBody}</div>
                </div>
            `;
        });
            return fullHtmlBody;
        }

        var fullHtmlBody = buildPrintPagesHtml(initialPrintMyCapo);
        const topLeftover = fullHtmlBody.match(/___[A-Z]+_\d+___/g);
        if (topLeftover && topLeftover.length > 0) {
            console.warn('[ExportPDF] Unresolved placeholder(s) removed from full output:', topLeftover);
            fullHtmlBody = fullHtmlBody.replace(/___[A-Z]+_\d+___/g, '');
        }
        const capoToggleLabel = (typeof t === 'function') ? t('lbl_print_my_capo', 'Τύπωνε το capo μου') : 'Τύπωνε το capo μου';
        const printBtnLabel = (typeof t === 'function' && t('btn_print', 'Εκτύπωση')) || 'Εκτύπωση';
        const preparingLabel = (typeof t === 'function' && t('msg_preparing_scores', 'Προετοιμασία παρτιτουρών…')) || 'Προετοιμασία παρτιτουρών…';
        const unavailableLabel = (typeof t === 'function' && t('msg_score_unavailable', 'Η παρτιτούρα δεν είναι διαθέσιμη')) || 'Η παρτιτούρα δεν είναι διαθέσιμη';
        const unavailableOfflineLabel = (typeof t === 'function' && t('msg_score_unavailable_offline', 'Η παρτιτούρα δεν είναι διαθέσιμη χωρίς σύνδεση')) || 'Η παρτιτούρα δεν είναι διαθέσιμη χωρίς σύνδεση';

        function escapePrintHtml(str) {
            return String(str == null ? '' : str)
                .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        }

        function withTimeout(promise, ms) {
            return new Promise((resolve, reject) => {
                const timer = setTimeout(() => {
                    const err = new Error('TIMEOUT');
                    err.code = 'TIMEOUT';
                    reject(err);
                }, ms);
                promise.then(
                    val => { clearTimeout(timer); resolve(val); },
                    err => { clearTimeout(timer); reject(err); }
                );
            });
        }

        // 462: Υπολογισμός κλίμακας ABCJS ανάλογης με το πραγματικό μέγεθος γραμματοσειράς στίχων στο παράθυρο εκτύπωσης
        function computePrintScoreMetrics(pagesRootEl) {
            let lyricFontPx = 15;
            let lyricLineHeightPx = 18;
            let availW = 700;
            try {
                const winRef = (typeof printWin !== 'undefined' && printWin) ? printWin : window;
                const sampleEl = pagesRootEl && typeof pagesRootEl.querySelector === 'function'
                    ? (pagesRootEl.querySelector('.print-row .lyric, .print-row .lyric-only') || pagesRootEl.querySelector('.print-row'))
                    : null;
                if (sampleEl && winRef && typeof winRef.getComputedStyle === 'function') {
                    const cs = winRef.getComputedStyle(sampleEl);
                    const fs = parseFloat(cs.fontSize);
                    if (Number.isFinite(fs) && fs >= 8 && fs <= 40) lyricFontPx = fs;
                    const lh = parseFloat(cs.lineHeight);
                    if (Number.isFinite(lh) && lh >= lyricFontPx * 0.9 && lh <= lyricFontPx * 2.5) {
                        lyricLineHeightPx = lh;
                    } else {
                        lyricLineHeightPx = Math.round(lyricFontPx * 1.2 * 10) / 10;
                    }
                }
                const pageEl = pagesRootEl && typeof pagesRootEl.querySelector === 'function'
                    ? pagesRootEl.querySelector('.song-page')
                    : null;
                if (pageEl && winRef && typeof winRef.getComputedStyle === 'function') {
                    const pcs = winRef.getComputedStyle(pageEl);
                    const pw = pageEl.clientWidth || 0;
                    const padL = parseFloat(pcs.paddingLeft) || 0;
                    const padR = parseFloat(pcs.paddingRight) || 0;
                    const inner = Math.floor(pw - padL - padR);
                    if (inner >= 300) availW = Math.min(720, inner);
                }
            } catch (e) {}

            // Στο ABCJS σε scale=1.0 το ύψος 5-γραμμου πενταγράμμου (4 διαστήματα × 9.3px) είναι 37.2px.
            // Στοχεύουμε ύψος πενταγράμμου ≈ 1.3× line-height (1.55× fontSize -> 23.25px για 15px / 18px line-height).
            const ABCJS_STAFF_HEIGHT_AT_1 = 37.2;
            const targetStaffPx = lyricFontPx * 1.55;
            const scale = Math.max(0.45, Math.min(1.0, Math.round((targetStaffPx / ABCJS_STAFF_HEIGHT_AT_1) * 100) / 100));
            return { lyricFontPx, lyricLineHeightPx, availW, scale, staffWidthUnscaled: Math.floor(availW / scale) };
        }

        function countAbcMeasures(abcText) {
            if (!abcText) return 0;
            const musicLines = String(abcText).split(/\r?\n/).filter(l => {
                const tr = l.trim();
                return tr && !/^[A-Za-z]:/.test(tr) && !tr.startsWith('%');
            });
            const bars = musicLines.join(' ').match(/\|/g);
            return bars ? bars.length : 0;
        }

        function renderAbcToStaticSvgHtml(abcText, savedTr, songTr, songKey, capo, metrics) {
            if (typeof ABCJS === 'undefined') {
                throw new Error('ABCJS unavailable');
            }
            const m = metrics || { scale: 0.63, availW: 700, staffWidthUnscaled: 1111 };
            const spec = (typeof window.buildAbcScoreRenderSpec === 'function')
                ? window.buildAbcScoreRenderSpec({ savedVt: savedTr, songTranspose: songTr, capo: capo, songKey: songKey || '' })
                : { totalVt: (parseInt(savedTr, 10) || 0) + (parseInt(songTr, 10) || 0), songTr: parseInt(songTr, 10) || 0, capo: Math.max(0, parseInt(capo, 10) || 0), songKey: songKey || '' };
            const prep = (typeof window.prepareAbcRender === 'function')
                ? window.prepareAbcRender(abcText, spec.totalVt, spec.prepOpts || { songKey: spec.songKey, chordSemitones: spec.songTr })
                : { text: abcText, visualTranspose: spec.totalVt };
            const renderText = prep.text;
            const measureCount = countAbcMeasures(renderText);
            const targetStaffW = (measureCount > 0 && measureCount <= 2)
                ? Math.min(m.availW, Math.max(200, measureCount * 150 + 60))
                : m.availW;
            const scratch = document.createElement('div');
            scratch.style.cssText = 'position:fixed; left:-99999px; top:0; width:' + m.availW + 'px; visibility:hidden; pointer-events:none; background:#fff; color:#000;';
            scratch.id = 'print-abc-scratch-' + Math.random().toString(36).slice(2);
            document.body.appendChild(scratch);
            try {
                const renderOptions = {
                    scale: m.scale,
                    oneSvgPerLine: true,
                    paddingleft: 2,
                    paddingright: 6,
                    paddingtop: 6,
                    paddingbottom: 6,
                    add_classes: true,
                    staffwidth: targetStaffW
                };
                if (prep.visualTranspose) renderOptions.visualTranspose = prep.visualTranspose;
                if (typeof window.renderAbcWithTab === 'function') {
                    window.renderAbcWithTab(scratch.id, renderText, renderOptions, { capo: spec.capo || 0, paper: '#ffffff' });
                } else {
                    ABCJS.renderAbc(scratch.id, renderText, renderOptions);
                }
                // 462: Μετατροπή του CSS transform: scale() της ABCJS σε πραγματικό πλάτος/ύψος SVG
                // ώστε να μην γίνεται διπλή σμίκρυνση με max-width: 100% και να δουλεύει σωστά η σελιδοποίηση PDF.
                scratch.querySelectorAll('svg').forEach(svg => {
                    const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
                    if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
                        svg.setAttribute('width', String(Math.round(vb[2] * m.scale * 10) / 10));
                        svg.setAttribute('height', String(Math.round(vb[3] * m.scale * 10) / 10));
                        svg.style.transform = '';
                        svg.style.transformOrigin = '';
                    }
                    const p = svg.parentElement;
                    if (p && p !== scratch && p.style) {
                        p.style.width = 'auto';
                        p.style.height = 'auto';
                    }
                });
                return scratch.innerHTML;
            } finally {
                scratch.remove();
            }
        }

        function hydratePrintScores(pagesRootEl, statusEl, printBtnEl, autoPrint, cssReadyPromise) {
            if (!pagesRootEl || typeof pagesRootEl.querySelectorAll !== 'function') {
                if (autoPrint) setTimeout(() => { try { printWin.print(); } catch (e) {} }, 500);
                return Promise.resolve();
            }
            const nodes = Array.from(pagesRootEl.querySelectorAll('.print-inline-abc[data-print-abc-url], .print-inline-abc[data-print-abc-inline]'));
            if (nodes.length === 0) {
                pagesRootEl.dataset.scoresReady = 'true';
                if (statusEl) statusEl.style.display = 'none';
                if (printBtnEl) printBtnEl.disabled = false;
                if (autoPrint) setTimeout(() => { try { printWin.print(); } catch (e) {} }, 300);
                return Promise.resolve();
            }
            pagesRootEl.dataset.scoresReady = 'false';
            if (statusEl) {
                statusEl.textContent = preparingLabel;
                statusEl.style.display = 'inline-block';
            }
            if (printBtnEl) printBtnEl.disabled = true;

            const fetchAbc = (url) => {
                if (window.mNotes && window.mNotes.ui && window.mNotes.ui.player && typeof window.mNotes.ui.player.fetchInlineAbcText === 'function') {
                    return window.mNotes.ui.player.fetchInlineAbcText(url);
                }
                if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                    const err = new Error('OFFLINE');
                    err.code = 'OFFLINE';
                    return Promise.reject(err);
                }
                return fetch(url, { cache: 'no-cache' }).then(r => {
                    if (!r.ok) throw new Error('HTTP ' + r.status);
                    return r.text();
                });
            };

            const waitCss = cssReadyPromise
                ? withTimeout(cssReadyPromise, 1500).catch(() => {})
                : Promise.resolve();

            return waitCss.then(() => {
                const metrics = computePrintScoreMetrics(pagesRootEl);
                pagesRootEl.dataset.printScoreScale = String(metrics.scale);
                pagesRootEl.dataset.printLyricFontPx = String(metrics.lyricFontPx);
                pagesRootEl.dataset.printLyricLineH = String(metrics.lyricLineHeightPx);

                const tasks = nodes.map(el => {
                    const paper = el.querySelector('.print-inline-abc-paper');
                    if (!paper) return Promise.resolve();
                    const inlineText = el.getAttribute('data-print-abc-inline');
                    const url = el.getAttribute('data-print-abc-url') || '';
                    const savedTr = parseInt(el.getAttribute('data-print-abc-saved-tr'), 10) || 0;
                    const songTr = parseInt(el.getAttribute('data-print-abc-song-tr'), 10) || 0;
                    const capoVal = parseInt(el.getAttribute('data-print-abc-capo'), 10) || 0;
                    const songKey = el.getAttribute('data-print-abc-song-key') || '';

                    const loadPromise = inlineText
                        ? Promise.resolve(inlineText)
                        : withTimeout(fetchAbc(url), 8000);

                    return loadPromise.then(abcText => {
                        if (!abcText) throw new Error('Empty ABC');
                        paper.innerHTML = renderAbcToStaticSvgHtml(abcText, savedTr, songTr, songKey, capoVal, metrics);
                        el.dataset.printAbcLoaded = '1';
                        el.dataset.printAbcScale = String(metrics.scale);
                    }).catch(err => {
                        const isOfflineErr = err && err.code === 'OFFLINE';
                        const msg = isOfflineErr ? unavailableOfflineLabel : unavailableLabel;
                        console.warn('[ExportPDF] Inline ABC failed:', url || '(inline)', err && err.message || err);
                        paper.innerHTML = `<div class="print-inline-abc-error">${escapePrintHtml(msg)}</div>`;
                        el.dataset.printAbcLoaded = 'error';
                    });
                });

                return Promise.all(tasks).then(() => {
                    pagesRootEl.dataset.scoresReady = 'true';
                    if (statusEl) statusEl.style.display = 'none';
                    if (printBtnEl) printBtnEl.disabled = false;
                    if (autoPrint) setTimeout(() => { try { printWin.print(); } catch (e) {} }, 250);
                });
            });
        }

        const printWin = window.open('', '', 'width=900,height=800');
        if (!printWin || !printWin.document) return;
        const printBaseHref = (typeof window !== 'undefined' && window.location && window.location.href)
            ? escapePrintHtml(window.location.href.split('#')[0])
            : '';
        const printCssUrl = (typeof window !== 'undefined' && window.location && window.location.href)
            ? escapePrintHtml(new URL('css/print.css', window.location.href).href)
            : 'css/print.css';
        if (typeof printWin.document.open === 'function') printWin.document.open();
        printWin.document.write(`<html><head>${printBaseHref ? `<base href="${printBaseHref}">` : ''}<title>mNotes PDF</title>`);
        printWin.document.write(`<link rel="stylesheet" href="${printCssUrl}">`);
        printWin.document.write(`<style id="printCssInline"></style>`);
        printWin.document.write(`<style>@media print { .no-print { display: none !important; } } .print-toolbar { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:10px 16px; background:#f4f4f6; border-bottom:1px solid #ddd; font-family:sans-serif; font-size:14px; position:sticky; top:0; z-index:10; } .print-toolbar label { display:inline-flex; align-items:center; gap:8px; cursor:pointer; font-weight:600; color:#222; } .print-toolbar-right { display:inline-flex; align-items:center; gap:10px; } .print-status { color:#555; font-style:italic; font-size:13px; } .print-toolbar button { padding:6px 14px; border-radius:6px; border:1px solid #ccc; background:#fff; cursor:pointer; font-weight:600; } .print-toolbar button:disabled { opacity:0.5; cursor:wait; }</style>`);
        printWin.document.write(`</head><body><div class="print-toolbar no-print"><label><input type="checkbox" id="printWinCapoToggle"${initialPrintMyCapo ? ' checked' : ''}><span>${capoToggleLabel}</span></label><div class="print-toolbar-right"><span id="printStatusText" class="print-status" style="display:none;"></span><button type="button" id="btnPrintNow">${printBtnLabel}</button></div></div><div id="printPagesRoot">${fullHtmlBody}</div></body></html>`);
        printWin.document.close();
        const printCssReadyPromise = (typeof fetch === 'function' && typeof printWin.document.getElementById === 'function')
            ? fetch(printCssUrl).then(r => r.ok ? r.text() : '').then(cssText => {
                const inlineStyle = printWin.document.getElementById('printCssInline');
                if (inlineStyle && cssText) inlineStyle.textContent = cssText;
            }).catch(() => {})
            : Promise.resolve();
        if (typeof printWin.document.getElementById === 'function') {
            const capoToggleEl = printWin.document.getElementById('printWinCapoToggle');
            const pagesRootEl = printWin.document.getElementById('printPagesRoot');
            const statusEl = printWin.document.getElementById('printStatusText');
            const btnPrintNow = printWin.document.getElementById('btnPrintNow');
            if (capoToggleEl && pagesRootEl) {
                capoToggleEl.addEventListener('change', () => {
                    const nextVal = !!capoToggleEl.checked;
                    if (typeof window.setPrintMyCapo === 'function') {
                        window.setPrintMyCapo(nextVal);
                    } else {
                        try { localStorage.setItem('mnotes_pref_print_my_capo', nextVal ? 'true' : 'false'); } catch (e) {}
                    }
                    pagesRootEl.innerHTML = buildPrintPagesHtml(nextVal);
                    hydratePrintScores(pagesRootEl, statusEl, btnPrintNow, false, printCssReadyPromise);
                });
            }
            if (btnPrintNow) {
                btnPrintNow.addEventListener('click', () => {
                    try { printWin.print(); } catch (e) {}
                });
            }
            printWin.focus();
            hydratePrintScores(pagesRootEl, statusEl, btnPrintNow, true, printCssReadyPromise);
        } else {
            printWin.focus();
            setTimeout(() => { printWin.print(); }, 500);
        }
    };

    // --- Aliases ---
    window.printSetlistPDF = exportMod.printPDF;

})(window.mNotes.ui.export);
