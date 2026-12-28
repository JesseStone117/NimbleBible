function tabIcon(name) {
    return `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}

// Only the strip scrolls during a drag. Keep the captured button mounted until release.
function startTabDrag(app, button) {
    const strip = button.parentElement;
    const tabs = Array.from(strip.children);
    const origin = tabs.indexOf(button);
    const hint = document.createElement('div');
    hint.className = 'tab-drag-hint';
    hint.setAttribute('role', 'status');
    hint.style.setProperty('--tab-count', tabs.length);

    // Build the miniature tabs once. Only the dragged tile moves in the preview.
    for (const tab of app.state.tabs) {
        const tile = document.createElement('span');
        tile.setAttribute('aria-hidden', 'true');
        if (tab.bookName) {
            tile.textContent = app.getBookAbbreviation(tab.bookName);
            if (tab.chapterNumber) {
                const ref = document.createElement('b');
                ref.textContent = tab.chapterNumber + (tab.verseNumber ? ':' + tab.verseNumber : '');
                tile.appendChild(ref);
            }
        } else if (tab.testament === 'Old Testament' || tab.testament === 'New Testament') {
            tile.textContent = tab.testament === 'Old Testament' ? 'OT' : 'NT';
        } else {
            tile.innerHTML = tabIcon(tab.testament ? 'book' : 'home');
        }
        hint.appendChild(tile);
    }
    const moving = hint.children[origin];
    moving.className = 'tab-drag-moving';
    const others = Array.from(hint.children).filter(tile => tile !== moving);
    app.els.tabsBar.appendChild(hint);
    button.classList.add('dragging');

    let target, x, y, frame, lastTime;
    const showTarget = index => {
        const next = index === origin ? null : tabs[index];
        if (next === target) return;
        target?.classList.remove('tab-drop-target');
        target = next;
        target?.classList.add('tab-drop-target');
        hint.children[origin].classList.remove('tab-drag-origin');
        hint.insertBefore(moving, others[index] || null);
        if (target) hint.children[origin].classList.add('tab-drag-origin');
        hint.setAttribute('aria-label', button.getAttribute('aria-label') + ', ' + (index + 1) + ' of ' + tabs.length);
        if (hint.scrollHeight > hint.clientHeight) moving.scrollIntoView({ block: 'nearest' });
    };
    showTarget(origin);

    const update = time => {
        const { left, right, top, bottom, width } = strip.getBoundingClientRect();
        // Tolerate a thumb drifting just above the strip or onto an end button.
        const inRow = y >= top - 24 && y <= bottom + 24;
        const edge = Math.min(56, width / 5);
        const point = Math.max(left, Math.min(right, x));
        const depth = !inRow || !edge ? 0
            : (Math.max(0, point - right + edge) - Math.max(0, left + edge - point)) / edge;

        // A stationary finger can point at a new tab on every animation frame.
        if (time != null) {
            frame = null;
            const seconds = Math.max(0, Math.min(0.04, (time - lastTime) / 1000));
            strip.scrollLeft += Math.sign(depth) * (70 + 390 * depth ** 2) * seconds;
        }
        const limit = strip.scrollWidth - strip.clientWidth;
        const canScroll = depth < 0 ? strip.scrollLeft > 0 : depth > 0 && strip.scrollLeft < limit - 0.5;
        if (canScroll && frame == null) {
            lastTime = time ?? performance.now();
            frame = requestAnimationFrame(update);
        }

        // Include gaps and end padding instead of losing the drop between buttons.
        const index = tabs.findIndex(item => item.getBoundingClientRect().right > point);
        showTarget(inRow ? (index < 0 ? tabs.length - 1 : index) : origin);
    };

    return {
        move(clientX, clientY) {
            x = clientX;
            y = clientY;
            update();
        },
        get target() { return target; },
        get moved() { return x != null; },
        stop() {
            if (frame != null) cancelAnimationFrame(frame);
            target?.classList.remove('tab-drop-target');
            button.classList.remove('dragging');
            hint.remove();
        }
    };
}

function openTabDialog(title, content) {
    const dialog = document.createElement('dialog');
    dialog.className = 'tab-options-overlay';
    dialog.setAttribute('aria-labelledby', 'tab-dialog-title');
    dialog.innerHTML = `
        <div class="tab-options-popup">
            <header class="tab-dialog-heading">
                <h2 id="tab-dialog-title"></h2>
                <button class="tab-options-cancel" aria-label="Close dialog">${tabIcon('x')}</button>
            </header>
            ${content}
        </div>`;
    dialog.querySelector('h2').textContent = title;
    const dismiss = () => {
        dialog.close?.();
        dialog.remove();
    };
    dialog.querySelector('.tab-options-cancel').addEventListener('click', dismiss);
    dialog.addEventListener('close', () => dialog.remove());
    dialog.addEventListener('click', event => {
        if (event.target === dialog) dismiss();
    });
    document.body.appendChild(dialog);
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute('open', '');
    return { dialog, dismiss };
}

globalThis.AppTabs = {
    showAllTabsOptionsMenu() {
        const { dialog, dismiss } = openTabDialog('Reading tabs', `
            <div class="tab-open-list" aria-label="Open tabs" role="group"></div>
            <button class="tab-add">${tabIcon('plus')} New tab</button>
            <form class="tab-passages-form">
                <label for="passage-tabs-input">Open passages in separate tabs</label>
                <div class="passage-edit-row">
                    <input id="passage-tabs-input" placeholder="John 3:16, Psalm 23"
                        autocomplete="off" spellcheck="false" aria-describedby="tab-batch-error">
                    <button id="open-passage-tabs-btn" class="tab-submit" disabled>Open</button>
                </div>
                <p class="passage-edit-error" id="tab-batch-error" role="alert" hidden></p>
            </form>
            <footer class="tab-dialog-footer">
                <button id="copy-all-tabs-btn">${tabIcon('copy')} Copy references</button>
                <button id="close-all-tabs-btn" class="tab-danger">${tabIcon('trash')} Close all</button>
            </footer>
        `);
        const list = dialog.querySelector('.tab-open-list');
        const copy = dialog.querySelector('#copy-all-tabs-btn');
        const closeAll = dialog.querySelector('#close-all-tabs-btn');
        const renderList = () => {
            list.replaceChildren();
            const tabs = this.state.tabs;
            const blank = tabs.length === 1 && this.isBlankTab(tabs[0]);
            closeAll.disabled = blank;
            copy.disabled = !tabs.some(tab => tab.chapterNumber);

            tabs.forEach((tab, index) => {
                const label = this.getTabTitle(tab);
                const active = tab.id === this.state.activeTabId;
                const row = document.createElement('div');
                row.className = 'tab-open-row';
                row.innerHTML = `
                    <button class="tab-open-link">
                        ${tabIcon(this.isHomeTab(tab) ? 'home' : 'book')}
                        <span></span>${active ? tabIcon('check') : ''}
                    </button>
                    <button class="tab-edit">${tabIcon('edit')}</button>
                    <button class="tab-close">${tabIcon('x')}</button>`;
                const [link, edit, close] = row.querySelectorAll('button');
                link.querySelector('span').textContent = label;
                link.setAttribute('aria-current', active ? 'page' : 'false');
                edit.title = `Edit ${label}`;
                close.title = `Close ${label}`;
                edit.setAttribute('aria-label', edit.title);
                close.setAttribute('aria-label', close.title);
                close.disabled = blank;
                link.addEventListener('click', () => {
                    dismiss();
                    this.switchTab(tab.id);
                });
                edit.addEventListener('click', () => {
                    dismiss();
                    this.showTabOptionsMenu(tab);
                });
                close.addEventListener('click', () => {
                    this.deleteTab(tab.id);
                    renderList();
                    list.children[Math.min(index, list.children.length - 1)].querySelector('.tab-open-link').focus();
                });
                list.appendChild(row);
            });
        };
        renderList();
        list.querySelector('[aria-current="page"]')?.scrollIntoView?.({ block: 'center' });
        dialog.querySelector('.tab-add').addEventListener('click', () => {
            dismiss();
            this.startReadingTab();
        });

        const input = dialog.querySelector('#passage-tabs-input');
        const error = dialog.querySelector('#tab-batch-error');
        const submit = dialog.querySelector('#open-passage-tabs-btn');
        input.addEventListener('input', () => {
            submit.disabled = !input.value.trim();
            input.removeAttribute('aria-invalid');
            error.hidden = true;
        });
        dialog.querySelector('form').addEventListener('submit', event => {
            event.preventDefault();
            if (this.openPassageReferencesInTabs(input.value)) return dismiss();
            error.textContent = 'Check each passage and separate them with commas.';
            error.hidden = false;
            input.setAttribute('aria-invalid', 'true');
            input.focus();
        });
        copy.addEventListener('click', () => {
            const labels = this.state.tabs.filter(tab => tab.chapterNumber).map(tab => this.getTabTitle(tab));
            dismiss();
            this.copyText(labels.join(', '), 'References copied');
        });
        closeAll.addEventListener('click', () => {
            dismiss();
            this.resetTabs();
        });
    },

    resetTabs() {
        const home = { id: this.state.nextTabId++, testament: null, bookName: null, chapterNumber: null, scrollPosition: 0 };
        this.state.tabs = [home];
        this.state.activeTabId = home.id;
        this.goHome();
        this.renderTabs();
        this.saveStateToLocalStorage();
    },

    getTabTitle(tab) {
        if (!tab.chapterNumber) return tab.bookName || tab.testament || 'Home';
        if (!tab.verseNumber) return `${tab.bookName} ${tab.chapterNumber}`;
        const start = { bookName: tab.bookName, chapterNumber: tab.chapterNumber, verseNumber: tab.verseNumber };
        const end = {
            bookName: tab.endBookName || tab.bookName,
            chapterNumber: tab.endChapterNumber || tab.chapterNumber,
            verseNumber: tab.endVerseNumber || tab.verseRangeEnd || tab.verseNumber
        };
        return this.formatCollectionRange({ start, end });
    },

    getBookAbbreviation(bookName) {
        return this.bookAbbreviations[bookName] || bookName.substring(0, 3).toUpperCase();
    },

    createPassageRef(book, chapter, verseNumber) {
        if (!book || !chapter || !verseNumber) return null;
        return {
            testament: this.state.testament,
            bookName: book.name,
            chapterNumber: chapter.number,
            verseNumber
        };
    },

    findBook(testament, bookName) {
        if (!testament || !bookName) return null;
        return DataManager.getTestamentBooks(testament).find(book => book.name === bookName) || null;
    },

    isSamePassagePoint(a, b) {
        return !!a && !!b &&
            a.testament === b.testament &&
            a.bookName === b.bookName &&
            a.chapterNumber === b.chapterNumber &&
            a.verseNumber === b.verseNumber;
    },

    comparePassageRefs(a, b) {
        const books = DataManager.books || [];
        const bookA = books.findIndex(book => book.name === a.bookName);
        const bookB = books.findIndex(book => book.name === b.bookName);
        if (bookA !== bookB) return bookA - bookB;
        if (a.chapterNumber !== b.chapterNumber) return a.chapterNumber - b.chapterNumber;
        return a.verseNumber - b.verseNumber;
    },

    normalizePassageRange(start, end) {
        return this.comparePassageRefs(start, end) <= 0
            ? { start, end }
            : { start: end, end: start };
    },

    applyPassageRangeToTab(tab, range) {
        tab.testament = range.start.testament;
        tab.bookName = range.start.bookName;
        tab.chapterNumber = range.start.chapterNumber;
        tab.verseNumber = range.start.verseNumber;
        tab.verseRangeEnd = range.end.verseNumber;
        tab.endBookName = range.end.bookName;
        tab.endChapterNumber = range.end.chapterNumber;
        tab.endVerseNumber = range.end.verseNumber;
    },

    isHomeTab(tab) {
        return !!tab && !tab.bookName && !tab.chapterNumber && !tab.testament;
    },

    isBlankTab(tab) {
        return this.isHomeTab(tab) && (!tab.navigationHistory || tab.navigationHistory.length <= 1);
    },

    dedupeHomeTabs() {
        const homeTabs = this.state.tabs.filter(tab => this.isBlankTab(tab));
        if (homeTabs.length <= 1) return;

        const activeTab = this.state.tabs.find(tab => tab.id === this.state.activeTabId);
        const keepHomeTabId = activeTab && this.isHomeTab(activeTab)
            ? activeTab.id
            : homeTabs[0].id;

        this.state.tabs = this.state.tabs.filter(tab => !this.isBlankTab(tab) || tab.id === keepHomeTabId);
    },

    getTabLabel(tab) {
        if (!tab.bookName || !tab.chapterNumber) {
            return tab.bookName ? this.getBookAbbreviation(tab.bookName) : tab.testament || 'Home';
        }
        let label = `${this.getBookAbbreviation(tab.bookName)}${tab.chapterNumber}`;
        if (tab.verseNumber) {
            label += `:${tab.verseNumber}`;
            if (tab.endBookName && tab.endChapterNumber && tab.endVerseNumber &&
                (tab.endBookName !== tab.bookName || tab.endChapterNumber !== tab.chapterNumber)) {
                const endBook = tab.endBookName !== tab.bookName
                    ? `${this.getBookAbbreviation(tab.endBookName)}${tab.endChapterNumber}`
                    : `${tab.endChapterNumber}`;
                label += `-${endBook}:${tab.endVerseNumber}`;
            } else if (tab.verseRangeEnd && tab.verseRangeEnd !== tab.verseNumber) {
                label += `-${tab.verseRangeEnd}`;
            }
        }
        return label;
    },

    openPassageReferencesInTabs(input) {
        const refs = (input || '')
            .split(/[,\n]/)
            .map(ref => ref.trim())
            .filter(Boolean)
            .map(ref => this.parsePassageReference(ref));
        return this.openPassageRangesInTabs(refs);
    },

    openPassageRangesInTabs(refs) {
        // Preserve every requested passage or let the reader correct the batch.
        if (!refs.length || refs.some(ref => !ref)) return 0;

        this.saveCurrentTabState();
        this.state.tabs = this.state.tabs.filter(tab => !this.isBlankTab(tab));

        refs.forEach((range) => {
            const tab = { id: this.state.nextTabId++ };
            this.applyPassageRangeToTab(tab, range);
            this.state.tabs.push(tab);
        });

        this.state.activeTabId = this.state.tabs[this.state.tabs.length - refs.length].id;
        this.switchTab(this.state.activeTabId, true);
        return refs.length;
    },

    parsePassageReference(reference) {
        const raw = (reference || '').trim().replace(/[–—]/g, '-');
        if (!raw) return null;

        const match = this.matchBookFromReference(raw);
        if (!match) return null;

        const startBook = match.book;
        const rest = raw.slice(match.length).trim();
        const parts = rest.split(/\s*-\s*/);
        const endBookMatch = parts.length === 2 ? this.matchBookFromReference(parts[1]) : null;
        if (endBookMatch) {
            const first = parts[0].match(/^(\d+)\s*:\s*(\d+)$/);
            const last = parts[1].slice(endBookMatch.length).trim().match(/^(\d+)\s*:\s*(\d+)$/);
            if (!first || !last) return null;
            const start = { testament: this.getTestamentForBook(startBook.name), bookName: startBook.name, chapterNumber: Number(first[1]), verseNumber: Number(first[2]) };
            const end = { testament: this.getTestamentForBook(endBookMatch.book.name), bookName: endBookMatch.book.name, chapterNumber: Number(last[1]), verseNumber: Number(last[2]) };
            if (!this.isValidPassageRef(start) || !this.isValidPassageRef(end)) return null;
            return this.normalizePassageRange(start, end);
        }
        if (/^\d+$/.test(rest)) {
            const chapter = startBook.chapters.find(item => item.number === Number(rest));
            if (!chapter?.verses.length) return null;
            const start = { testament: this.getTestamentForBook(startBook.name), bookName: startBook.name, chapterNumber: chapter.number, verseNumber: chapter.verses[0].number };
            return { start, end: { ...start, verseNumber: chapter.verses[chapter.verses.length - 1].number } };
        }
        const refMatch = rest.match(/^(\d+)\s*:?\s*(\d+)(?:\s*-\s*(?:(\d+)\s*:)?\s*(\d+))?$/);
        if (!refMatch) return null;

        const startChapter = parseInt(refMatch[1], 10);
        const startVerse = parseInt(refMatch[2], 10);
        const endChapter = refMatch[3] ? parseInt(refMatch[3], 10) : startChapter;
        const endVerse = refMatch[4] ? parseInt(refMatch[4], 10) : startVerse;
        const testament = this.getTestamentForBook(startBook.name);

        const start = {
            testament,
            bookName: startBook.name,
            chapterNumber: startChapter,
            verseNumber: startVerse
        };
        const end = {
            testament,
            bookName: startBook.name,
            chapterNumber: endChapter,
            verseNumber: endVerse
        };

        if (!this.isValidPassageRef(start) || !this.isValidPassageRef(end)) return null;
        return this.normalizePassageRange(start, end);
    },

    matchBookFromReference(reference) {
        const compactReference = reference.toLowerCase().replace(/\s+/g, '');
        if (this.referenceBooks !== DataManager.books) {
            this.referenceBooks = DataManager.books;
            const aliases = { Psalm: ['Psalms', 'Ps'], John: ['Jn', 'Jhn'] };
            this.referenceLabels = this.referenceBooks
                .flatMap(book => [book.name, this.getBookAbbreviation(book.name), ...(aliases[book.name] || [])]
                    .map(label => ({ book, label: label.toLowerCase().replace(/\s+/g, '') })))
                .sort((a, b) => b.label.length - a.label.length);
        }

        for (const { book, label } of this.referenceLabels) {
            if (compactReference.startsWith(label)) {
                return { book, length: this.getOriginalPrefixLength(reference, label) };
            }
        }

        return null;
    },

    getOriginalPrefixLength(reference, compactLabel) {
        let consumed = 0;
        for (let i = 0; i < reference.length; i++) {
            if (!/\s/.test(reference[i])) consumed++;
            if (consumed === compactLabel.length) return i + 1;
        }
        return compactLabel.length;
    },

    getTestamentForBook(bookName) {
        const index = (DataManager.books || []).findIndex(book => book.name === bookName);
        return index >= 0 && index < 39 ? 'Old Testament' : 'New Testament';
    },

    isValidPassageRef(ref) {
        const book = this.findBook(ref.testament, ref.bookName);
        const chapter = book?.chapters.find(ch => ch.number === ref.chapterNumber);
        return !!chapter && chapter.verses.some(verse => verse.number === ref.verseNumber);
    },

    startReadingTab() {
        // A blank tab is already ready for a new passage.
        if (this.state.currentView === 'homeView') this.openSearch();
        else this.createNewTab();
    },

    createNewTab() {
        // Save current tab state before creating new one
        this.saveCurrentTabState();

        // Check if there's already a home tab (a tab with no book/chapter)
        const existingHomeTab = this.state.tabs.find(t => this.isHomeTab(t));
        if (existingHomeTab) {
            // Reuse existing home tab
            this.switchTab(existingHomeTab.id);
            this.renderTabs();
            return;
        }

        // Create new tab
        const newTab = {
            id: this.state.nextTabId++,
            testament: null,
            bookName: null,
            chapterNumber: null,
            verseNumber: null,
            scrollPosition: 0
        };

        this.state.tabs.push(newTab);
        this.state.activeTabId = newTab.id;

        this.saveStateToLocalStorage(); // Persist

        // Navigate to home
        this.goHome();
        this.renderTabs();
    },

    saveCurrentTabState() {
        if (this.state.activeTabId === null) return;

        const currentTab = this.state.tabs.find(t => t.id === this.state.activeTabId);
        if (!currentTab) return;

        this.captureNavigationScroll();
        currentTab.view = this.state.currentView;
        currentTab.testament = this.state.testament;
        currentTab.bookName = this.state.book?.name || null;
        currentTab.chapterNumber = this.state.chapter?.number || null;
        currentTab.verseNumber = this.state.targetVerseNum || null;
        currentTab.verseRangeEnd = this.state.targetVerseRangeEnd || null;
        const range = this.state.currentView === 'verseView' ? this.state.currentPassageRange : null;
        currentTab.endBookName = range?.end.bookName || currentTab.bookName;
        currentTab.endChapterNumber = range?.end.chapterNumber || currentTab.chapterNumber;
        currentTab.endVerseNumber = range?.end.verseNumber || currentTab.verseRangeEnd || currentTab.verseNumber;

        // Save scroll position if in verse view
        if (this.state.currentView === 'verseView' && this.els.verseContent) {
            currentTab.scrollPosition = this.els.verseContent.scrollTop;
        }

        // Prevent duplicate home tabs from appearing
        this.dedupeHomeTabs();

        this.saveStateToLocalStorage(); // Persist
    },

    switchTab(tabId, restoreHistory = false) {
        if (tabId === this.state.activeTabId && !restoreHistory) return;

        // Save current tab state if we aren't bootstrapping
        if (!restoreHistory) {
            this.saveCurrentTabState();
        }

        // Switch to new tab
        const tab = this.state.tabs.find(t => t.id === tabId);
        if (!tab) return;

        this.state.activeTabId = tabId;
        const firstVisit = tab.verseNumber && !tab.navigationHistory && tab.scrollPosition == null;
        this.ensureTabNavigation(tab);
        this.restoreTabNavigation(tab);
        if (firstVisit) {
            this.els.verseContent.querySelector('.passage-start')?.scrollIntoView?.({ block: 'center' });
            this.saveCurrentTabState();
        }
    },

    updateCurrentTabFromNavigation() {
        // Called when user navigates to update the current tab
        if (this.state.activeTabId === null) {
            // Create initial tab if none exists
            const initialTab = {
                id: this.state.nextTabId++,
                testament: this.state.testament,
                bookName: this.state.book?.name || null,
                chapterNumber: this.state.chapter?.number || null,
                verseNumber: this.state.targetVerseNum || null,
                scrollPosition: 0
            };
            this.state.tabs.push(initialTab);
            this.state.activeTabId = initialTab.id;
        }
        this.saveCurrentTabState();
        this.renderTabs();
    },

    createTabButton(tab) {
        const button = document.createElement('button');
        button.className = 'tab-item';
        button.dataset.tabId = tab.id;
        button.setAttribute('aria-keyshortcuts', 'Alt+ArrowLeft Alt+ArrowRight');
        button.innerHTML = `<span></span>${tabIcon('chevron-down')}`;
        button.addEventListener('click', event => {
            if (event.detail && button.dataset.suppressClick) return;
            if (tab.id === this.state.activeTabId) this.showTabOptionsMenu(tab);
            else this.switchTab(tab.id);
        });
        button.addEventListener('keydown', event => {
            if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
            event.preventDefault();
            const neighbor = event.key === 'ArrowLeft' ? button.previousElementSibling : button.nextElementSibling;
            if (!neighbor) return;
            if (event.altKey) {
                this.reorderTab(tab.id, Number(neighbor.dataset.tabId));
                button.focus();
            } else neighbor.focus();
        });
        this.bindTabLongPress(button, tab);
        return button;
    },

    renderTabs(revealTab) {
        const container = this.els.tabsContainer;
        if (!container) return;
        this.dedupeHomeTabs();

        // Reuse buttons and their gesture handlers as the reader navigates.
        this.tabButtons ??= new WeakMap();
        this.state.tabs.forEach((tab, index) => {
            let button = this.tabButtons.get(tab);
            if (!button) {
                button = this.createTabButton(tab);
                this.tabButtons.set(tab, button);
            }
            const label = this.getTabTitle(tab);
            const active = tab.id === this.state.activeTabId;
            if (button.firstElementChild.textContent !== label || active !== button.classList.contains('active')) {
                button.firstElementChild.textContent = label;
                button.dataset.compact = this.getTabLabel(tab);
                button.setAttribute('aria-label', label);
                button.title = active ? `Edit ${label}` : label;
                button.classList.toggle('active', active);
                button.setAttribute('aria-current', active ? 'page' : 'false');
                button.setAttribute('aria-haspopup', active ? 'dialog' : 'false');
            }
            const current = container.children[index];
            if (button !== current) container.insertBefore(button, current || null);
        });
        while (container.childElementCount > this.state.tabs.length) container.lastElementChild.remove();

        this.ensureTabNavigation();
        this.updateNavigationButtons();
        this.updateTabsBarVisibility();
        const reveal = this.tabButtons.get(revealTab) || container.querySelector('.active');
        reveal?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    },

    reorderTab(sourceTabId, targetTabId) {
        const sourceIndex = this.state.tabs.findIndex(tab => tab.id === sourceTabId);
        const targetIndex = this.state.tabs.findIndex(tab => tab.id === targetTabId);
        if (sourceIndex === -1 || targetIndex === -1 || sourceIndex === targetIndex) return false;

        const [tab] = this.state.tabs.splice(sourceIndex, 1);
        this.state.tabs.splice(targetIndex, 0, tab);
        this.renderTabs(tab);
        this.saveStateToLocalStorage();
        return true;
    },

    bindTabLongPress(button, tab) {
        let press;
        const cancel = () => {
            if (!press) return;
            clearTimeout(press.timer);
            press.drag?.stop();
            window.removeEventListener('blur', cancel);
            window.removeEventListener('pointerdown', otherPointer);
            press = null;
        };
        const otherPointer = event => {
            if (event.pointerId !== press.pointerId) cancel();
        };
        button.addEventListener('pointerdown', event => {
            if (!event.isPrimary || event.button !== 0) return;
            delete button.dataset.suppressClick;
            button.setPointerCapture(event.pointerId);
            press = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
            window.addEventListener('blur', cancel);
            window.addEventListener('pointerdown', otherPointer);
            press.timer = setTimeout(() => {
                press.drag = startTabDrag(this, button);
                button.dataset.suppressClick = 'true';
                navigator.vibrate?.(20);
            }, 500);
        });
        button.addEventListener('pointermove', event => {
            if (!press || press.pointerId !== event.pointerId) return;
            const { clientX: x, clientY: y } = event;
            const distance = Math.hypot(x - press.x, y - press.y);
            if (!press.drag) {
                if (distance > 10) {
                    button.dataset.suppressClick = 'true';
                    cancel();
                }
                return;
            }
            if (press.drag.moved || distance >= 5) press.drag.move(x, y);
        });
        button.addEventListener('touchmove', event => {
            if (press?.drag && event.cancelable) event.preventDefault();
        }, { passive: false });
        // A touch release can otherwise click through to the editor opened on pointerup.
        button.addEventListener('touchend', event => {
            if (button.dataset.suppressClick && event.cancelable) event.preventDefault();
        }, { passive: false });
        button.addEventListener('contextmenu', event => event.preventDefault());
        button.addEventListener('pointercancel', cancel);
        button.addEventListener('lostpointercapture', cancel);
        button.addEventListener('pointerup', event => {
            if (!press || press.pointerId !== event.pointerId) return;
            const { drag } = press;
            cancel();
            if (!drag) return;
            if (drag.target) this.reorderTab(tab.id, Number(drag.target.dataset.tabId));
            else if (!drag.moved) this.showTabOptionsMenu(tab);
        });
    },

    showTabOptionsMenu(tab) {
        const { dialog, dismiss } = openTabDialog('Edit tab', `
            <div class="tab-passages-form">
                <label for="edit-tab-passage">Passage or chapter</label>
                <div class="passage-edit-row">
                    <input id="edit-tab-passage" placeholder="John 3:16–18" autocomplete="off"
                        spellcheck="false" aria-describedby="passage-edit-error" autofocus>
                    <button id="save-tab-passage-btn" class="tab-submit" disabled>Update</button>
                </div>
                <p id="passage-edit-error" class="passage-edit-error" role="alert" hidden></p>
            </div>
            <footer class="tab-dialog-footer">
                <button id="copy-single-tab-btn">${tabIcon('copy')} Copy reference</button>
                <button class="tab-danger" id="close-single-tab-btn">${tabIcon('trash')} Close tab</button>
            </footer>
        `);
        const input = dialog.querySelector('#edit-tab-passage');
        if (tab.chapterNumber) input.value = this.getTabTitle(tab);
        const updateButton = dialog.querySelector('#save-tab-passage-btn');
        const error = dialog.querySelector('.passage-edit-error');
        const originalRange = this.parsePassageReference(input.value);
        const validateInput = () => {
            const range = this.parsePassageReference(input.value);
            const unchanged = range && originalRange && this.isSamePassagePoint(range.start, originalRange.start) &&
                this.isSamePassagePoint(range.end, originalRange.end);
            updateButton.disabled = !range || !!unchanged;
            const invalid = !!input.value.trim() && !range;
            input.setAttribute('aria-invalid', String(invalid));
            error.textContent = invalid ? 'Enter a valid passage, such as John 3:16-18.' : '';
            error.hidden = !invalid;
            return updateButton.disabled ? null : range;
        };
        input.addEventListener('input', validateInput);
        validateInput();
        const saveRange = () => {
            const range = validateInput();
            if (!range) return;
            if (tab.id !== this.state.activeTabId) this.switchTab(tab.id);
            this.saveCurrentTabState();
            this.state.testament = range.start.testament;
            this.state.book = this.findBook(range.start.testament, range.start.bookName);
            const chapter = this.state.book.chapters.find(ch => ch.number === range.start.chapterNumber);
            this.openVerseView(chapter, range.start.verseNumber, false, false, {
                start: range.start.verseNumber, end: range.end.verseNumber, range
            });
            this.applyPassageRangeToTab(tab, range);
            this.renderTabs();
            this.saveStateToLocalStorage();
            dismiss();
        };
        updateButton.addEventListener('click', saveRange);
        input.addEventListener('keydown', event => {
            if (event.key !== 'Enter' || event.isComposing) return;
            // Avoid activating the opener when the dialog restores focus.
            event.preventDefault();
            saveRange();
        });

        const copy = dialog.querySelector('#copy-single-tab-btn');
        copy.disabled = !tab.chapterNumber;
        copy.addEventListener('click', () => {
            dismiss();
            this.copyText(this.getTabTitle(tab), 'Reference copied');
        });
        dialog.querySelector('#close-single-tab-btn').addEventListener('click', () => {
            dismiss();
            this.deleteTab(tab.id);
        });
    },

    deleteTab(tabId) {
        const tabIndex = this.state.tabs.findIndex(t => t.id === tabId);
        if (tabIndex === -1) return;
        if (this.state.tabs.length === 1) return this.resetTabs();

        this.state.tabs.splice(tabIndex, 1);
        if (this.state.activeTabId === tabId) {
            const nextTab = this.state.tabs[Math.min(tabIndex, this.state.tabs.length - 1)];
            this.switchTab(nextTab.id, true);
        } else {
            this.renderTabs();
            this.saveStateToLocalStorage();
        }
    },

    updateTabsBarVisibility() {
        const count = this.state.tabs.length;
        const badge = document.getElementById('tab-count');
        if (badge) {
            badge.textContent = count;
            this.els.tabOptionsBtn?.setAttribute('aria-label', `Manage tabs (${count})`);
        }
        if (this.els.tabsBar) {
            this.els.tabsBar.dataset.count = count;
            this.els.tabsBar.classList.toggle('hidden', !count);
        }
    }
};
