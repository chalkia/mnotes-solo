/**
 * mNotes Unified Dialogs & Toast Module (Variant C / 2.8)
 * Provides window.mDialog (alert, confirm, dangerConfirm, prompt, choice)
 * and window.mToast (show), plus override-able wrappers mAlert/mConfirm/mPrompt/showToast.
 */
(function (root) {
    'use strict';

    function tr(key, fallback) {
        return typeof root.t === 'function' ? root.t(key, fallback) : fallback;
    }

    let activeToast = null;
    let activeToastTimer = null;

    const mToast = {
        show: function (msg, type = 'info', opts = {}) {
            if (activeToast && activeToast.parentNode) {
                clearTimeout(activeToastTimer);
                activeToast.parentNode.removeChild(activeToast);
                activeToast = null;
            }

            const o = (opts && typeof opts === 'object') ? opts : {};
            const durationMs = (typeof o.durationMs === 'number' && o.durationMs > 0) ? o.durationMs : 3000;
            const hasAction = Boolean(o.actionLabel && typeof o.onAction === 'function');

            const div = document.createElement('div');
            activeToast = div;
            div.id = 'mnotesActiveToast';
            div.className = 'mnotes-toast mnotes-toast-' + (type || 'info') + (hasAction ? ' has-action' : '') + (o.isLoader ? ' mnotes-toast-loader' : '');

            const dot = document.createElement('span');
            dot.className = 'mnotes-toast-dot';
            div.appendChild(dot);

            const textSpan = document.createElement('span');
            textSpan.className = 'mnotes-toast-msg';
            textSpan.innerHTML = msg == null ? '' : String(msg);
            div.appendChild(textSpan);

            if (hasAction) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'toast-action-btn';
                btn.textContent = o.actionLabel;
                btn.onclick = function (ev) {
                    ev.stopPropagation();
                    clearTimeout(activeToastTimer);
                    if (div.parentNode) div.parentNode.removeChild(div);
                    if (activeToast === div) activeToast = null;
                    o.onAction();
                };
                div.appendChild(btn);
            }

            document.body.appendChild(div);

            requestAnimationFrame(function () {
                div.classList.add('is-visible');
            });

            activeToastTimer = setTimeout(function () {
                div.classList.remove('is-visible');
                setTimeout(function () {
                    if (div.parentNode) div.parentNode.removeChild(div);
                    if (activeToast === div) activeToast = null;
                }, 260);
            }, durationMs);
        }
    };

    let activeResolve = null;
    let activeCleanup = null;

    let _modalTopZ = 21000;
    const STACKABLE_MODAL_SELECTOR = [
        '.modal',
        '.modal-overlay',
        '.mdialog-overlay',
        '.mconfirm-overlay',
        '.fm-modal-scrim',
        '#auditorCompareModal',
        '#diagnosisModal',
        '#modal-kit-builder',
        '#modal-package-preview',
        '#modal-package-import-preview',
        '#bandManagerModal',
        '#soloMessagesModal',
        '#soloStorageModal',
        '#soloBackupExportModal',
        '#musicEditorModal',
        '#linkFileToSongsModal',
        '#whatsNewModal',
        '#rhythmSaveModal',
        '#rhythmLoadModal',
        '#sound-lab-modal',
        '#loginModal',
        '#settingsModal',
        '#importChoiceModal'
    ].join(', ');

    function isStackableModal(el) {
        if (!el || el.nodeType !== 1) return false;
        if (el.id === 'stageVisualLayer' || el.id === 'auth-shield' || el.id === 'toast' || el.id === 'mnotesActiveToast') return false;
        if (el.classList.contains('floating-window')) return false;
        return typeof el.matches === 'function' && el.matches(STACKABLE_MODAL_SELECTOR);
    }

    function isModalCurrentlyVisible(el) {
        if (!el || el.hidden) return false;
        if (el.classList.contains('fm-modal-scrim')) return el.classList.contains('is-open');
        const inlineDisplay = el.style && el.style.display;
        if (inlineDisplay === 'none') return false;
        if (inlineDisplay && inlineDisplay !== 'none') return true;
        if (el.classList.contains('is-open')) return true;
        try {
            return typeof root.getComputedStyle === 'function' && root.getComputedStyle(el).display !== 'none';
        } catch (_e) {
            return false;
        }
    }

    function bringModalToFront(el) {
        if (!el || el.nodeType !== 1) return _modalTopZ;
        const floor = (el.id === 'mDialogOverlay' || el.classList.contains('mdialog-overlay')) ? 25000 : 21000;
        _modalTopZ = Math.max(_modalTopZ + 2, floor);
        el.style.zIndex = String(_modalTopZ);
        el.dataset.mnotesWasOpen = '1';
        return _modalTopZ;
    }

    let _modalStackObserverInit = false;
    function initModalStackObserver() {
        if (_modalStackObserverInit || typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
        const target = document.body || document.documentElement;
        if (!target) return;
        _modalStackObserverInit = true;

        const syncElement = (el) => {
            if (!isStackableModal(el)) return;
            const visible = isModalCurrentlyVisible(el);
            const wasOpen = el.dataset.mnotesWasOpen === '1';
            if (visible && !wasOpen) {
                bringModalToFront(el);
            } else if (!visible && wasOpen) {
                delete el.dataset.mnotesWasOpen;
            }
        };

        const observer = new MutationObserver((mutations) => {
            for (const m of mutations) {
                if (m.type === 'attributes') {
                    syncElement(m.target);
                } else if (m.type === 'childList') {
                    m.addedNodes.forEach((node) => {
                        if (node.nodeType !== 1) return;
                        syncElement(node);
                        if (typeof node.querySelectorAll === 'function') {
                            node.querySelectorAll(STACKABLE_MODAL_SELECTOR).forEach(syncElement);
                        }
                    });
                }
            }
        });
        observer.observe(target, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ['style', 'class', 'hidden']
        });
    }

    if (typeof document !== 'undefined') {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', initModalStackObserver);
        } else {
            initModalStackObserver();
        }
    }

    function getOverlay() {
        return document.getElementById('mDialogOverlay');
    }

    function openDialog(opts) {
        const overlay = getOverlay();
        if (!overlay) return null;

        if (activeCleanup) {
            const prevResolve = activeResolve;
            activeCleanup();
            if (prevResolve) prevResolve(opts.fallbackValue);
        }

        const card = overlay.querySelector('.mdialog-card');
        const iconEl = overlay.querySelector('.mdialog-icon');
        const titleEl = overlay.querySelector('.mdialog-title');
        const msgEl = overlay.querySelector('.mdialog-msg');
        const bodyEl = overlay.querySelector('.mdialog-body');
        const actionsEl = overlay.querySelector('.mdialog-actions');

        if (!card || !iconEl || !titleEl || !msgEl || !bodyEl || !actionsEl) return null;

        const tone = opts.tone || 'info';
        card.className = 'mdialog-card mdialog-tone-' + tone + (opts.mode ? ' mdialog-mode-' + opts.mode : '');
        iconEl.innerHTML = opts.iconHtml || '<i class="fas fa-info-circle"></i>';
        titleEl.textContent = opts.title || '';
        titleEl.style.display = opts.title ? '' : 'none';
        msgEl.textContent = opts.message || '';
        msgEl.style.display = opts.message ? '' : 'none';

        bodyEl.innerHTML = '';
        actionsEl.innerHTML = '';
        if (opts.buildBody) opts.buildBody(bodyEl);

        return new Promise((resolve) => {
            activeResolve = resolve;
            let myCleanup = null;

            const finish = (val) => {
                if (activeCleanup && activeCleanup === myCleanup) {
                    activeCleanup();
                    activeResolve = null;
                    resolve(val);
                }
            };

            const onKey = (e) => {
                if (e.key === 'Escape') {
                    e.preventDefault();
                    finish(opts.cancelValue);
                } else if (e.key === 'Enter' && opts.onEnter) {
                    if (document.activeElement && document.activeElement.classList.contains('mbtn-safe-focus')) {
                        return;
                    }
                    opts.onEnter(e, finish);
                }
            };

            const onBackdrop = (e) => {
                if (e.target === overlay && opts.cancelOnBackdrop !== false) {
                    finish(opts.cancelValue);
                }
            };

            const vv = root.visualViewport;
            const onViewportResize = () => {
                if (!vv) return;
                const offset = Math.max(0, root.innerHeight - vv.height - vv.offsetTop);
                overlay.style.paddingBottom = offset > 0 ? offset + 'px' : '';
            };

            myCleanup = () => {
                overlay.style.display = 'none';
                overlay.classList.remove('is-open');
                overlay.style.paddingBottom = '';
                document.removeEventListener('keydown', onKey, true);
                overlay.removeEventListener('click', onBackdrop);
                if (vv) vv.removeEventListener('resize', onViewportResize);
                if (activeCleanup === myCleanup) activeCleanup = null;
            };
            activeCleanup = myCleanup;

            if (opts.buildActions) opts.buildActions(actionsEl, finish);

            overlay.style.display = 'flex';
            overlay.classList.add('is-open');
            bringModalToFront(overlay);
            if (typeof Promise === 'function') {
                Promise.resolve().then(() => {
                    if (activeCleanup === myCleanup && isModalCurrentlyVisible(overlay)) {
                        bringModalToFront(overlay);
                    }
                });
            }
            document.addEventListener('keydown', onKey, true);
            overlay.addEventListener('click', onBackdrop);
            if (vv) {
                vv.addEventListener('resize', onViewportResize);
                onViewportResize();
            }

            if (opts.afterOpen) opts.afterOpen(overlay, card);
        });
    }

    const mDialog = {
        alert: function (params) {
            const p = typeof params === 'string' ? { message: params } : (params || {});
            const tone = p.tone || 'info';
            const iconMap = {
                info: '<i class="fas fa-info-circle"></i>',
                warning: '<i class="fas fa-exclamation-circle"></i>',
                danger: '<i class="fas fa-exclamation-triangle"></i>'
            };
            const promise = openDialog({
                mode: 'alert',
                tone: tone,
                iconHtml: iconMap[tone] || iconMap.info,
                title: p.title || tr('msg_notice', 'Ενημέρωση'),
                message: p.message || '',
                cancelValue: undefined,
                fallbackValue: undefined,
                buildActions: (actionsEl, finish) => {
                    const ok = document.createElement('button');
                    ok.type = 'button';
                    ok.className = 'mbtn mbtn-primary';
                    ok.textContent = p.okText || tr('btn_ok', 'Εντάξει');
                    ok.onclick = () => finish(undefined);
                    actionsEl.appendChild(ok);
                },
                onEnter: (e, finish) => { e.preventDefault(); finish(undefined); },
                afterOpen: (_ov, card) => {
                    const ok = card.querySelector('.mbtn-primary');
                    if (ok) ok.focus();
                }
            });
            if (!promise) {
                if (typeof root.alert === 'function') root.alert(p.message || '');
                return Promise.resolve();
            }
            return promise;
        },

        confirm: function (params) {
            const p = typeof params === 'string' ? { message: params } : (params || {});
            const promise = openDialog({
                mode: 'confirm',
                tone: p.tone || 'info',
                iconHtml: '<i class="fas fa-question-circle"></i>',
                title: p.title || tr('idx_auto_12', 'Επιβεβαίωση'),
                message: p.message || '',
                cancelValue: false,
                fallbackValue: false,
                buildActions: (actionsEl, finish) => {
                    const cancel = document.createElement('button');
                    cancel.type = 'button';
                    cancel.className = 'mbtn mbtn-secondary btn-secondary';
                    cancel.textContent = p.cancelText || tr('btn_cancel', 'Ακύρωση');
                    cancel.onclick = () => finish(false);

                    const ok = document.createElement('button');
                    ok.type = 'button';
                    ok.className = 'mbtn mbtn-primary';
                    ok.textContent = p.okText || tr('btn_ok', 'Εντάξει');
                    ok.onclick = () => finish(true);

                    actionsEl.appendChild(cancel);
                    actionsEl.appendChild(ok);
                },
                onEnter: (e, finish) => { e.preventDefault(); finish(true); },
                afterOpen: (_ov, card) => {
                    const ok = card.querySelector('.mbtn-primary');
                    if (ok) ok.focus();
                }
            });
            if (!promise) {
                return Promise.resolve(typeof root.confirm === 'function' ? root.confirm(p.message || '') : false);
            }
            return promise;
        },

        dangerConfirm: function (params) {
            const p = typeof params === 'string' ? { message: params } : (params || {});
            const promise = openDialog({
                mode: 'danger',
                tone: 'danger',
                iconHtml: '<i class="fas fa-exclamation-triangle"></i>',
                title: p.title || tr('idx_auto_12', 'Επιβεβαίωση'),
                message: p.message || '',
                cancelValue: false,
                fallbackValue: false,
                buildActions: (actionsEl, finish) => {
                    const cancel = document.createElement('button');
                    cancel.type = 'button';
                    cancel.className = 'mbtn mbtn-secondary btn-secondary mbtn-safe-focus';
                    cancel.textContent = p.cancelText || tr('btn_cancel', 'Ακύρωση');
                    cancel.onclick = () => finish(false);

                    const danger = document.createElement('button');
                    danger.type = 'button';
                    danger.className = 'mbtn mbtn-danger';
                    danger.textContent = p.dangerText || tr('btn_delete', 'Διαγραφή');
                    danger.onclick = () => finish(true);

                    actionsEl.appendChild(cancel);
                    actionsEl.appendChild(danger);
                },
                afterOpen: (_ov, card) => {
                    const cancel = card.querySelector('.mbtn-safe-focus');
                    if (cancel) cancel.focus();
                }
            });
            if (!promise) {
                return Promise.resolve(typeof root.confirm === 'function' ? root.confirm(p.message || '') : false);
            }
            return promise;
        },

        prompt: function (params) {
            const p = typeof params === 'string' ? { message: params } : (params || {});
            let inputEl = null;
            let chkEl = null;
            const promise = openDialog({
                mode: 'prompt',
                tone: p.tone || 'info',
                iconHtml: '<i class="fas fa-pen"></i>',
                title: p.title || tr('idx_auto_12', 'Επιβεβαίωση'),
                message: p.message || '',
                cancelValue: null,
                fallbackValue: null,
                buildBody: (bodyEl) => {
                    inputEl = document.createElement('input');
                    inputEl.type = p.inputType || 'text';
                    inputEl.className = 'mdialog-input';
                    inputEl.value = p.defaultValue != null ? String(p.defaultValue) : '';
                    if (p.placeholder) inputEl.placeholder = p.placeholder;
                    bodyEl.appendChild(inputEl);

                    if (p.checkbox && typeof p.checkbox === 'object') {
                        const lbl = document.createElement('label');
                        lbl.className = 'mdialog-checkbox-row';
                        chkEl = document.createElement('input');
                        chkEl.type = 'checkbox';
                        chkEl.checked = Boolean(p.checkbox.defaultChecked);
                        const span = document.createElement('span');
                        span.textContent = p.checkbox.label || '';
                        lbl.appendChild(chkEl);
                        lbl.appendChild(span);
                        bodyEl.appendChild(lbl);
                    }
                },
                buildActions: (actionsEl, finish) => {
                    const cancel = document.createElement('button');
                    cancel.type = 'button';
                    cancel.className = 'mbtn mbtn-secondary btn-secondary';
                    cancel.textContent = p.cancelText || tr('btn_cancel', 'Ακύρωση');
                    cancel.onclick = () => finish(null);

                    const ok = document.createElement('button');
                    ok.type = 'button';
                    ok.className = 'mbtn mbtn-primary';
                    ok.textContent = p.okText || tr('btn_save', 'Αποθήκευση');
                    ok.onclick = () => {
                        const val = inputEl ? inputEl.value : '';
                        finish(p.checkbox ? { value: val, checked: chkEl ? chkEl.checked : false } : val);
                    };

                    actionsEl.appendChild(cancel);
                    actionsEl.appendChild(ok);
                },
                onEnter: (e, finish) => {
                    e.preventDefault();
                    const val = inputEl ? inputEl.value : '';
                    finish(p.checkbox ? { value: val, checked: chkEl ? chkEl.checked : false } : val);
                },
                afterOpen: () => {
                    if (inputEl) {
                        inputEl.focus();
                        if (p.selectOnOpen) inputEl.select();
                    }
                }
            });
            if (!promise) {
                const res = typeof root.prompt === 'function' ? root.prompt(p.message || '', p.defaultValue || '') : null;
                return Promise.resolve(p.checkbox && res !== null ? { value: res, checked: Boolean(p.checkbox.defaultChecked) } : res);
            }
            return promise;
        },

        choice: function (params) {
            const p = params || {};
            const promise = openDialog({
                mode: 'choice',
                tone: p.tone || 'info',
                iconHtml: '<i class="fas fa-list-ul"></i>',
                title: p.title || tr('idx_auto_12', 'Επιλογή'),
                message: p.message || '',
                cancelValue: null,
                fallbackValue: null,
                buildBody: (bodyEl) => {
                    const list = document.createElement('div');
                    list.className = 'mdialog-choice-list';
                    (p.options || []).forEach((opt) => {
                        const choiceId = opt.id !== undefined ? opt.id : opt.value;
                        const btn = document.createElement('button');
                        btn.type = 'button';
                        btn.className = 'mdialog-choice-btn' + (opt.primary ? ' is-primary' : '');
                        btn.dataset.choiceId = String(choiceId ?? '');
                        const main = document.createElement('span');
                        main.className = 'mdialog-choice-label';
                        main.textContent = opt.label || '';
                        btn.appendChild(main);
                        if (opt.subtitle) {
                            const sub = document.createElement('span');
                            sub.className = 'mdialog-choice-sub';
                            sub.textContent = opt.subtitle;
                            btn.appendChild(sub);
                        }
                        btn.onclick = () => {
                            if (activeResolve) {
                                const res = activeResolve;
                                if (activeCleanup) activeCleanup();
                                activeResolve = null;
                                res(choiceId);
                            }
                        };
                        list.appendChild(btn);
                    });
                    bodyEl.appendChild(list);
                },
                buildActions: (actionsEl, finish) => {
                    const cancel = document.createElement('button');
                    cancel.type = 'button';
                    cancel.className = 'mbtn mbtn-secondary btn-secondary';
                    cancel.textContent = p.cancelText || tr('btn_cancel', 'Ακύρωση');
                    cancel.onclick = () => finish(null);
                    actionsEl.appendChild(cancel);
                }
            });
            return promise || Promise.resolve(null);
        },

        transferConflict: function (params) {
            const p = params || {};
            const items = Array.isArray(p.items) ? p.items : [];
            const maxVisible = (typeof p.maxVisible === 'number' && p.maxVisible > 0) ? p.maxVisible : 8;

            const buildList = (listItems, emptyText) => {
                const visible = listItems.slice(0, maxVisible);
                const extra = Math.max(0, listItems.length - visible.length);
                if (visible.length === 0 && !emptyText) return null;
                const ul = document.createElement('ul');
                ul.className = 'mdialog-conflict-list';
                if (visible.length === 0) {
                    const emptyLi = document.createElement('li');
                    emptyLi.className = 'mdialog-conflict-more';
                    emptyLi.textContent = emptyText;
                    ul.appendChild(emptyLi);
                    return ul;
                }
                visible.forEach((songTitle) => {
                    const li = document.createElement('li');
                    li.className = 'mdialog-conflict-item';
                    li.textContent = String(songTitle || '');
                    ul.appendChild(li);
                });
                if (extra > 0) {
                    const moreLi = document.createElement('li');
                    moreLi.className = 'mdialog-conflict-more';
                    moreLi.textContent = tr('msg_transfer_and_more', 'και {n} ακόμη').replace('{n}', String(extra));
                    ul.appendChild(moreLi);
                }
                return ul;
            };

            const promise = openDialog({
                mode: 'transfer-conflict',
                tone: p.tone || 'warning',
                iconHtml: '<i class="fas fa-exclamation-triangle" aria-hidden="true"></i>',
                title: p.title || tr('msg_transfer_not_completed_title', 'Η λίστα δεν μεταφέρθηκε'),
                message: p.lead || '',
                cancelValue: 'close',
                fallbackValue: 'close',
                cancelOnBackdrop: false,
                buildBody: (bodyEl) => {
                    const ul = buildList(items);
                    if (ul) bodyEl.appendChild(ul);
                    if (p.hint) {
                        const hintEl = document.createElement('p');
                        hintEl.className = 'mdialog-conflict-hint';
                        hintEl.textContent = p.hint;
                        bodyEl.appendChild(hintEl);
                    }
                },
                buildActions: (actionsEl, finish) => {
                    const closeBtn = document.createElement('button');
                    closeBtn.type = 'button';
                    closeBtn.className = 'mbtn mbtn-secondary btn-secondary';
                    closeBtn.setAttribute('data-mdialog-action', 'close');
                    closeBtn.textContent = p.closeText || tr('btn_close', 'Κλείσιμο');
                    closeBtn.onclick = () => finish('close');
                    actionsEl.appendChild(closeBtn);

                    if (p.showMStudioBtn && typeof p.onOpenMStudio === 'function') {
                        const msBtn = document.createElement('button');
                        msBtn.type = 'button';
                        msBtn.className = 'mbtn mbtn-primary';
                        msBtn.setAttribute('data-mdialog-action', 'mstudio');
                        msBtn.textContent = p.mstudioText || tr('btn_open_mstudio', 'Άνοιγμα στο mStudio');
                        msBtn.onclick = () => {
                            try { p.onOpenMStudio(); } catch (e) { console.warn('[transferConflict] open mStudio failed:', e); }
                            finish('mstudio');
                        };
                        actionsEl.appendChild(msBtn);
                    }
                },
                afterOpen: (_ov, card) => {
                    const primary = card.querySelector('.mbtn-primary') || card.querySelector('.mbtn-secondary');
                    if (primary) primary.focus();
                }
            });
            if (!promise) {
                const visibleItems = items.slice(0, maxVisible);
                const extraCount = Math.max(0, items.length - visibleItems.length);
                const lines = [p.title || tr('msg_transfer_not_completed_title', 'Η λίστα δεν μεταφέρθηκε'), p.lead || '', ...visibleItems];
                if (extraCount > 0) lines.push(tr('msg_transfer_and_more', 'και {n} ακόμη').replace('{n}', String(extraCount)));
                if (p.hint) lines.push(p.hint);
                if (typeof root.alert === 'function') root.alert(lines.filter(Boolean).join('\n'));
                return Promise.resolve('close');
            }
            return promise;
        },

        transferMissingConfirm: function (params) {
            const p = params || {};
            const items = Array.isArray(p.items) ? p.items : [];
            const maxVisible = (typeof p.maxVisible === 'number' && p.maxVisible > 0) ? p.maxVisible : 8;

            const promise = openDialog({
                mode: 'transfer-missing',
                tone: 'info',
                iconHtml: '<i class="fas fa-clone" aria-hidden="true"></i>',
                title: p.title || tr('lbl_transfer_setlist', 'Μεταφορά Setlist'),
                message: p.lead || '',
                cancelValue: false,
                fallbackValue: false,
                cancelOnBackdrop: false,
                buildBody: (bodyEl) => {
                    const visible = items.slice(0, maxVisible);
                    const extra = Math.max(0, items.length - visible.length);
                    if (visible.length > 0) {
                        const ul = document.createElement('ul');
                        ul.className = 'mdialog-conflict-list';
                        visible.forEach((songTitle) => {
                            const li = document.createElement('li');
                            li.className = 'mdialog-conflict-item';
                            li.textContent = String(songTitle || '');
                            ul.appendChild(li);
                        });
                        if (extra > 0) {
                            const moreLi = document.createElement('li');
                            moreLi.className = 'mdialog-conflict-more';
                            moreLi.textContent = tr('msg_transfer_and_more', 'και {n} ακόμη').replace('{n}', String(extra));
                            ul.appendChild(moreLi);
                        }
                        bodyEl.appendChild(ul);
                    }
                    if (p.hint) {
                        const hintEl = document.createElement('p');
                        hintEl.className = 'mdialog-conflict-hint';
                        hintEl.textContent = p.hint;
                        bodyEl.appendChild(hintEl);
                    }
                },
                buildActions: (actionsEl, finish) => {
                    const cancelBtn = document.createElement('button');
                    cancelBtn.type = 'button';
                    cancelBtn.className = 'mbtn mbtn-secondary btn-secondary';
                    cancelBtn.setAttribute('data-mdialog-action', 'cancel');
                    cancelBtn.textContent = p.cancelText || tr('btn_cancel', 'Ακύρωση');
                    cancelBtn.onclick = () => finish(false);
                    actionsEl.appendChild(cancelBtn);

                    const okBtn = document.createElement('button');
                    okBtn.type = 'button';
                    okBtn.className = 'mbtn mbtn-primary';
                    okBtn.setAttribute('data-mdialog-action', 'transfer');
                    okBtn.textContent = p.okText || tr('btn_transfer_songs_and_list', 'Μεταφορά τραγουδιών και λίστας');
                    okBtn.onclick = () => finish(true);
                    actionsEl.appendChild(okBtn);
                },
                afterOpen: (_ov, card) => {
                    const primary = card.querySelector('.mbtn-primary') || card.querySelector('.mbtn-secondary');
                    if (primary) primary.focus();
                }
            });
            if (!promise) {
                return Promise.resolve(typeof root.confirm === 'function' ? root.confirm(p.lead || '') : false);
            }
            return promise;
        },

        transferPartialResult: function (params) {
            const p = params || {};
            const copied = Array.isArray(p.copied) ? p.copied : [];
            const notCopied = Array.isArray(p.notCopied) ? p.notCopied : [];
            const maxVisible = (typeof p.maxVisible === 'number' && p.maxVisible > 0) ? p.maxVisible : 8;

            const appendSection = (bodyEl, label, listItems, emptyText) => {
                const h = document.createElement('div');
                h.className = 'mdialog-partial-heading';
                h.textContent = label;
                bodyEl.appendChild(h);
                const ul = document.createElement('ul');
                ul.className = 'mdialog-conflict-list';
                if (listItems.length === 0) {
                    const li = document.createElement('li');
                    li.className = 'mdialog-conflict-more';
                    li.textContent = emptyText;
                    ul.appendChild(li);
                } else {
                    const vis = listItems.slice(0, maxVisible);
                    const ext = Math.max(0, listItems.length - vis.length);
                    vis.forEach((songTitle) => {
                        const li = document.createElement('li');
                        li.className = 'mdialog-conflict-item';
                        li.textContent = String(songTitle || '');
                        ul.appendChild(li);
                    });
                    if (ext > 0) {
                        const moreLi = document.createElement('li');
                        moreLi.className = 'mdialog-conflict-more';
                        moreLi.textContent = tr('msg_transfer_and_more', 'και {n} ακόμη').replace('{n}', String(ext));
                        ul.appendChild(moreLi);
                    }
                }
                bodyEl.appendChild(ul);
            };

            const promise = openDialog({
                mode: 'transfer-partial',
                tone: 'danger',
                iconHtml: '<i class="fas fa-exclamation-triangle" aria-hidden="true"></i>',
                title: p.title || tr('msg_transfer_not_completed_title', 'Η λίστα δεν μεταφέρθηκε'),
                message: p.message || '',
                cancelValue: 'close',
                fallbackValue: 'close',
                cancelOnBackdrop: false,
                buildBody: (bodyEl) => {
                    appendSection(bodyEl, tr('lbl_copied_songs', 'Αντιγράφηκαν:'), copied, tr('lbl_none_copied', 'Κανένα'));
                    appendSection(bodyEl, tr('lbl_not_copied_songs', 'Δεν αντιγράφηκαν:'), notCopied, tr('lbl_none_copied', 'Κανένα'));
                    if (p.hint) {
                        const hintEl = document.createElement('p');
                        hintEl.className = 'mdialog-conflict-hint';
                        hintEl.textContent = p.hint;
                        bodyEl.appendChild(hintEl);
                    }
                },
                buildActions: (actionsEl, finish) => {
                    const closeBtn = document.createElement('button');
                    closeBtn.type = 'button';
                    closeBtn.className = 'mbtn mbtn-primary';
                    closeBtn.setAttribute('data-mdialog-action', 'close');
                    closeBtn.textContent = p.closeText || tr('btn_close', 'Κλείσιμο');
                    closeBtn.onclick = () => finish('close');
                    actionsEl.appendChild(closeBtn);
                },
                afterOpen: (_ov, card) => {
                    const closeBtn = card.querySelector('.mbtn-primary');
                    if (closeBtn) closeBtn.focus();
                }
            });
            if (!promise) {
                if (typeof root.alert === 'function') root.alert(p.title || tr('msg_transfer_not_completed_title', 'Η λίστα δεν μεταφέρθηκε'));
                return Promise.resolve('close');
            }
            return promise;
        }
    };

    root.mDialog = mDialog;
    root.mToast = mToast;
    root.bringModalToFront = bringModalToFront;

    // Thin override-able wrappers for backwards compatibility and Playwright mocks
    if (typeof root.showToast !== 'function') {
        root.showToast = function (msg, type, opts) {
            return mToast.show(msg, type, opts);
        };
    }
    if (typeof root.mAlert !== 'function') {
        root.mAlert = function (msg, opts) {
            return mDialog.alert(typeof msg === 'string' ? { message: msg, ...(opts || {}) } : msg);
        };
    }
    if (typeof root.mConfirm !== 'function') {
        root.mConfirm = function (msg, isDanger) {
            return isDanger ? mDialog.dangerConfirm({ message: msg }) : mDialog.confirm({ message: msg });
        };
    }
    if (typeof root.mPrompt !== 'function') {
        root.mPrompt = function (msg, defaultVal, checkboxOpts) {
            return mDialog.prompt({
                message: msg,
                defaultValue: defaultVal || '',
                checkbox: checkboxOpts || null
            });
        };
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { mDialog, mToast };
    }
})(typeof window !== 'undefined' ? window : globalThis);
