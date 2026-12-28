globalThis.AppNavigation = {
    showProgress(target, duration) {
        const rect = target.getBoundingClientRect();
        const width = rect.width;
        const height = rect.height;
        const borderRadius = parseFloat(getComputedStyle(target).borderTopLeftRadius) || 10;
        const stroke = 4;
        const halfStroke = stroke / 2; // Half stroke width to center stroke on edge

        // Calculate the perimeter of the rounded rectangle
        // Perimeter = 2*(width - 2*r) + 2*(height - 2*r) + 2*π*r
        const straightWidth = width - 2 * borderRadius;
        const straightHeight = height - 2 * borderRadius;
        const arcLength = Math.PI * borderRadius;
        const perimeter = 2 * straightWidth + 2 * straightHeight + 2 * arcLength;

        // Create SVG path for rounded rectangle perimeter
        // Path follows the outside edge, offset inward by half stroke width
        // Starting from top-left (after corner), going clockwise
        // Coordinates are relative to the expanded SVG (accounting for stroke overflow)
        const svgWidth = width + stroke;
        const svgHeight = height + stroke;
        const pathData = `
            M ${borderRadius + halfStroke},${halfStroke}
            L ${svgWidth - borderRadius - halfStroke},${halfStroke}
            A ${borderRadius} ${borderRadius} 0 0 1 ${svgWidth - halfStroke},${borderRadius + halfStroke}
            L ${svgWidth - halfStroke},${svgHeight - borderRadius - halfStroke}
            A ${borderRadius} ${borderRadius} 0 0 1 ${svgWidth - borderRadius - halfStroke},${svgHeight - halfStroke}
            L ${borderRadius + halfStroke},${svgHeight - halfStroke}
            A ${borderRadius} ${borderRadius} 0 0 1 ${halfStroke},${svgHeight - borderRadius - halfStroke}
            L ${halfStroke},${borderRadius + halfStroke}
            A ${borderRadius} ${borderRadius} 0 0 1 ${borderRadius + halfStroke},${halfStroke}
        `.trim();

        const container = document.createElement('div');
        container.className = 'progress-container';
        // Adjust container positioning to account for stroke overflow on all sides
        container.style.top = `-${halfStroke}px`;
        container.style.left = `-${halfStroke}px`;
        container.style.width = `calc(100% + ${stroke}px)`;
        container.style.height = `calc(100% + ${stroke}px)`;
        container.innerHTML = `
            <svg class="progress-border" width="${svgWidth}" height="${svgHeight}" viewBox="0 0 ${svgWidth} ${svgHeight}">
                <path class="progress-border__path" stroke="white" stroke-width="${stroke}"
                    fill="transparent" d="${pathData}"
                    style="stroke-dasharray: ${perimeter} ${perimeter}; stroke-dashoffset: ${perimeter};" />
            </svg>`;

        target.appendChild(container);
        container.getBoundingClientRect();

        const path = container.querySelector('path');
        path.style.transition = `stroke-dashoffset ${duration}ms linear`;
        path.style.strokeDashoffset = '0';

        return () => {
            if (container.parentNode) container.parentNode.removeChild(container);
        };
    },

    switchView(viewId, skipHistory = false) {
        document.querySelectorAll('.view').forEach(v => {
            v.classList.add('hidden');
            v.classList.remove('active');
        });
        this.els[viewId].classList.remove('hidden');
        this.els[viewId].classList.add('active');
        this.state.currentView = viewId;

        this.els.app.setAttribute('data-current-view', viewId);
        this.closeNavigationTools();
        this.renderPath();
        if (viewId === 'homeView') {
            this.renderRecent?.();
            if (!skipHistory) this.els.homeView.scrollTop = 0;
        }
        const grid = this.els[viewId].querySelector('.grid-list');
        if (grid) grid.scrollTop = 0;
        if (!this.state.nimble.active && document.activeElement?.closest('.view.hidden')) {
            this.els[viewId].querySelector('h1, #choose-chapter')?.focus({ preventScroll: true });
        }

        if (viewId !== 'verseView') {
            if (this.els.app.classList.contains('focused')) this.toggleFocusMode();
            this.stopAudio();
        }

        if (!skipHistory) {
            this.recordTabNavigation();
            if (viewId !== 'verseView') this.updateCurrentTabFromNavigation();
        }
        this.updateNavigationButtons();
    },

    renderPath() {
        const trail = document.getElementById('breadcrumb');
        if (!trail) return;
        const { currentView, testament, book, chapter } = this.state;
        const bookView = currentView === 'bookView';
        trail.replaceChildren();
        const add = (label, navigate) => {
            if (trail.children.length) {
                trail.insertAdjacentHTML('beforeend', '<svg class="icon" aria-hidden="true"><use href="#i-chevron-right"/></svg>');
            }
            const button = document.createElement('button');
            button.textContent = label;
            button.addEventListener('click', navigate);
            trail.appendChild(button);
        };
        add('Home', () => this.goHome());
        if (testament && !bookView) add(testament, () => this.openBookList(testament));
        if (book && chapter) add(book.name, () => this.openChapterList(book));
        if (currentView === 'verseView') {
            add('Choose verse', () => this.openVerseList(chapter));
            for (const direction of [-1, 1]) {
                const button = document.getElementById(direction < 0 ? 'prev-chapter' : 'next-chapter');
                const adjacent = this.adjacentReadingChapter(direction);
                button.disabled = !adjacent;
                button.title = adjacent ? adjacent.book.name + ' ' + adjacent.chapter.number : '';
            }
            this.rememberChapter();
        }
        const title = this.els[currentView].querySelector('h1, #chapter-title')?.textContent;
        const picker = document.getElementById('picker-title');
        if (picker && ['bookView', 'chapterView', 'verseListView'].includes(currentView)) {
            picker.querySelector('span').textContent = title;
            const action = bookView ? 'Filter books' : chapter ? 'Read chapter' : 'Start reading';
            picker.setAttribute('aria-label', title + ' · ' + action);
        }
        document.title = currentView === 'homeView' ? 'NimbleBible' : title + ' · NimbleBible';
    },

    adjacentReadingChapter(direction) {
        const { book, chapter } = this.state;
        const next = book.chapters[book.chapters.indexOf(chapter) + direction];
        if (next) return { book, chapter: next };
        const adjacent = DataManager.books[DataManager.books.indexOf(book) + direction];
        if (!adjacent) return null;
        return { book: adjacent, chapter: adjacent.chapters.at(direction === 1 ? 0 : -1) };
    },

    changeChapter(direction) {
        const adjacent = this.adjacentReadingChapter(direction);
        if (!adjacent) return;
        this.state.book = adjacent.book;
        this.state.testament = this.getTestamentForBook(adjacent.book.name);
        this.openVerseView(adjacent.chapter);
    },

    navigationSnapshot() {
        return {
            view: this.state.currentView,
            testament: this.state.testament,
            bookName: this.state.book?.name || null,
            chapterNumber: this.state.chapter?.number || null,
            verseNumber: this.state.targetVerseNum || 1,
            range: this.state.currentView === 'verseView' ? this.state.currentPassageRange || null : null,
            scrollPosition: 0
        };
    },

    ensureTabNavigation(tab = this.state.tabs.find(item => item.id === this.state.activeTabId)) {
        if (!tab || tab.navigationHistory?.length) return tab;
        // Older saved tabs contain a passage only; seed its navigation hierarchy.
        const home = { view: 'homeView', testament: null, bookName: null, chapterNumber: null, verseNumber: 1, range: null, scrollPosition: 0 };
        const entries = [home];
        if (tab.testament) entries.push({ ...home, view: 'bookView', testament: tab.testament });
        if (tab.bookName) entries.push({ ...entries[entries.length - 1], view: 'chapterView', bookName: tab.bookName });
        if (tab.chapterNumber) {
            entries.push({ ...entries[entries.length - 1], view: 'verseListView', chapterNumber: tab.chapterNumber });
            if (!tab.view || tab.view === 'verseView') {
                const start = { testament: tab.testament, bookName: tab.bookName, chapterNumber: tab.chapterNumber, verseNumber: tab.verseNumber || 1 };
                const end = { ...start, testament: this.getTestamentForBook(tab.endBookName || tab.bookName), bookName: tab.endBookName || tab.bookName, chapterNumber: tab.endChapterNumber || tab.chapterNumber, verseNumber: tab.endVerseNumber || tab.verseRangeEnd || start.verseNumber };
                entries.push({ ...entries[entries.length - 1], view: 'verseView', verseNumber: start.verseNumber,
                    range: tab.verseRangeEnd || end.bookName !== start.bookName || end.chapterNumber !== start.chapterNumber ? { start, end } : null, scrollPosition: tab.scrollPosition || 0 });
            }
        }
        tab.navigationHistory = entries;
        tab.navigationIndex = entries.length - 1;
        return tab;
    },

    // Anchor to the middle of the visible passage. Line wrapping and even the
    // space available for verse numbers change when the phone enters split view.
    readingAnchor(container) {
        if (!container.clientHeight || container.scrollTop <= 0) return null;
        const center = container.scrollTop + container.clientHeight / 2;
        const rows = container.children;
        let low = 0, high = rows.length;
        while (low < high) {
            const mid = Math.floor((low + high) / 2);
            if (rows[mid].offsetTop + rows[mid].offsetHeight <= center) low = mid + 1;
            else high = mid;
        }
        const row = rows[low];
        const verse = row?.id ? row : row?.nextElementSibling;
        if (!verse?.offsetHeight) return null;
        return { id: verse.id, fraction: Math.max(0, (center - verse.offsetTop) / verse.offsetHeight) };
    },

    restoreReadingAnchor(anchor) {
        if (!anchor || typeof anchor.id !== 'string' || !Number.isFinite(anchor.fraction) ||
            anchor.fraction < 0 || anchor.fraction > 1) return false;
        const container = this.els.verseContent;
        const verse = document.getElementById(anchor.id);
        if (verse?.parentElement !== container || !verse.offsetHeight) return false;
        container.scrollTop = verse.offsetTop + verse.offsetHeight * anchor.fraction - container.clientHeight / 2;
        return true;
    },

    captureNavigationScroll() {
        if (this.restoringNavigation) return;
        const tab = this.state.tabs.find(item => item.id === this.state.activeTabId);
        const entry = tab?.navigationHistory?.[tab.navigationIndex];
        if (entry?.view !== this.state.currentView) return;
        const container = entry.view === 'homeView' ? this.els.homeView : this.els[entry.view]?.querySelector('.grid-list, #verse-content');
        if (container) {
            entry.scrollPosition = container.scrollTop;
            if (entry.view === 'verseView') entry.anchor = this.readingAnchor(container);
        }
    },

    recordTabNavigation() {
        if (this.restoringNavigation) return;
        const tab = this.ensureTabNavigation();
        if (!tab) return;
        const entry = this.navigationSnapshot();
        const previous = tab.navigationHistory[tab.navigationIndex];
        const same = previous && ['view', 'testament', 'bookName', 'chapterNumber', 'verseNumber'].every(key => previous[key] === entry[key]) &&
            JSON.stringify(previous.range) === JSON.stringify(entry.range);
        if (!same) {
            tab.navigationHistory = tab.navigationHistory.slice(0, tab.navigationIndex + 1);
            tab.navigationHistory.push(entry);
            tab.navigationIndex = tab.navigationHistory.length - 1;
            history.pushState({ view: entry.view, tabId: tab.id, navigationIndex: tab.navigationIndex }, '', '');
        }
        this.saveStateToLocalStorage();
        this.updateNavigationButtons();
    },

    updateNavigationButtons() {
        const tab = this.ensureTabNavigation();
        const homeHistory = document.getElementById('home-history');
        if (homeHistory) homeHistory.hidden = !tab || tab.navigationHistory.length < 2;
        document.querySelectorAll('.back-btn').forEach(button => {
            button.disabled = !tab || tab.navigationIndex <= 0;
        });
        document.querySelectorAll('.forward-btn').forEach(button => {
            button.disabled = !tab || tab.navigationIndex >= tab.navigationHistory.length - 1;
        });
    },

    restoreTabNavigation(tab) {
        const entry = tab.navigationHistory[tab.navigationIndex];
        if (!entry) return;
        this.restoringNavigation = true;
        try {
            this.state.testament = entry.testament;
            this.state.book = this.findBook(entry.testament, entry.bookName);
            this.state.chapter = this.state.book?.chapters.find(chapter => chapter.number === entry.chapterNumber) || null;
            this.state.targetVerseNum = entry.verseNumber;
            this.state.targetVerseRangeEnd = null;
            this.state.currentPassageRange = entry.range;
            this.closeSearch();
            if (entry.view === 'verseView' && this.state.chapter) {
                const highlight = entry.range ? { start: entry.range.start.verseNumber, end: entry.range.end.verseNumber, range: entry.range } : null;
                this.openVerseView(this.state.chapter, entry.verseNumber, true, true, highlight);
            } else if (entry.view === 'verseListView' && this.state.chapter) this.openVerseList(this.state.chapter, true);
            else if (entry.view === 'chapterView' && this.state.book) this.openChapterList(this.state.book, true);
            else if (entry.view === 'bookView' && entry.testament) this.openBookList(entry.testament, true);
            else this.switchView('homeView', true);
            const container = entry.view === 'homeView' ? this.els.homeView : this.els[entry.view]?.querySelector('.grid-list, #verse-content');
            if (container && (entry.view !== 'verseView' || !this.restoreReadingAnchor(entry.anchor))) {
                container.scrollTop = entry.scrollPosition || 0;
            }
            this.saveCurrentTabState();
            this.renderTabs();
            history.replaceState({ view: entry.view, tabId: tab.id, navigationIndex: tab.navigationIndex }, '', '');
        } finally {
            this.restoringNavigation = false;
        }
    },

    moveTabHistory(direction) {
        const tab = this.ensureTabNavigation();
        if (!tab) return;
        const index = tab.navigationIndex + direction;
        if (index < 0 || index >= tab.navigationHistory.length) return;
        this.captureNavigationScroll();
        tab.navigationIndex = index;
        this.restoreTabNavigation(tab);
    },

    goBack() {
        this.moveTabHistory(-1);
    },

    goForward() {
        this.moveTabHistory(1);
    },

    goHome() {
        // Don't navigate if we're already on home
        if (this.state.currentView === 'homeView') {
            return;
        }

        this.captureNavigationScroll();
        // Reset state
        this.state.targetVerseNum = null;
        this.state.targetVerseRangeEnd = null;
        this.state.currentPassageRange = null;
        this.state.testament = null;
        this.state.book = null;
        this.state.chapter = null;
        this.state.verseSelection = {
            singleSelected: null,
            rangeStart: null,
            rangeEnd: null
        };

        // Navigate to home
        this.switchView('homeView');
    },

    renderHome() {
        this.switchView('homeView');
    },

    openBookList(testament, skipHistory = false) {
        this.captureNavigationScroll();
        this.state.testament = testament;
        this.state.book = null;
        this.state.chapter = null;
        this.state.targetVerseNum = null;
        this.els.testamentTitle.textContent = testament;
        const heading = document.querySelector('.book-heading');
        if (heading) heading.textContent = testament;

        const books = testament === 'All books' ? DataManager.books : DataManager.getTestamentBooks(testament);
        document.querySelectorAll('[data-filter]').forEach(button => {
            button.setAttribute('aria-pressed', String(button.dataset.filter === testament));
        });
        const items = document.createDocumentFragment();

        books.forEach((book, index) => {
            const button = document.createElement('button');
            button.className = 'grid-item';
            button.textContent = book.name;
            const count = document.createElement('small');
            count.textContent = book.chapters.length;
            count.setAttribute('aria-hidden', 'true');
            button.appendChild(count);
            button.title = book.chapters.length === 1 ? '1 chapter' : book.chapters.length + ' chapters';
            button.addEventListener('click', () => this.openChapterList(book));
            button.dataset.index = index;
            button.dataset.type = 'book';
            button.data = book;

            // Bind nimble trigger for long press navigation
            this.bindNimbleTrigger(button, {
                testament: testament,
                book: book
            });

            items.appendChild(button);
        });

        this.els.bookList.replaceChildren(items);
        this.switchView('bookView', skipHistory);
    },

    openChapterList(book, skipHistory = false) {
        this.captureNavigationScroll();
        this.state.testament = this.getTestamentForBook(book.name);
        this.state.book = book;
        this.state.chapter = null;
        this.state.targetVerseNum = null;
        this.els.bookTitle.textContent = book.name;

        const items = document.createDocumentFragment();
        book.chapters.forEach((chapter, index) => {
            const button = document.createElement('button');
            button.className = 'grid-item';
            button.textContent = 'C' + chapter.number;
            button.setAttribute('aria-label', `Chapter ${chapter.number}`);
            button.addEventListener('click', () => this.openVerseList(chapter));
            button.dataset.index = index;
            button.dataset.type = 'chapter';
            button.data = chapter;

            // Bind nimble trigger for long press navigation
            this.bindNimbleTrigger(button, {
                testament: this.state.testament,
                book: book,
                chapter: chapter
            });

            items.appendChild(button);
        });

        this.els.chapterList.replaceChildren(items);
        this.switchView('chapterView', skipHistory);
    },

    openVerseList(chapter, skipHistory = false) {
        this.captureNavigationScroll();
        this.state.chapter = chapter;
        this.state.targetVerseNum = null;
        this.els.verseListTitle.textContent = `${this.state.book.name} ${chapter.number}`;

        const items = document.createDocumentFragment();
        chapter.verses.forEach((verse, index) => {
            const button = document.createElement('button');
            button.className = 'grid-item';
            button.textContent = 'v' + verse.number;
            button.setAttribute('aria-label', `Verse ${verse.number}`);
            button.addEventListener('click', () => this.openVerseView(chapter, verse.number));
            button.dataset.index = index;
            button.dataset.type = 'verse';
            button.data = verse;

            // Bind nimble trigger for long press navigation
            this.bindNimbleTrigger(button, {
                testament: this.state.testament,
                book: this.state.book,
                chapter: chapter,
                verse: verse.number
            });

            items.appendChild(button);
        });

        this.els.verseList.replaceChildren(items);
        this.switchView('verseListView', skipHistory);
    },

    openVerseView(chapter, targetVerseNum = 1, skipHistory = false, skipAutoScroll = false, highlightRange = null) {
        this.captureNavigationScroll();
        this.state.chapter = chapter;
        this.state.targetVerseNum = targetVerseNum; // Track for tab labels
        this.state.targetVerseRangeEnd = null; // Reset range end
        this.els.chapterTitle.textContent = `${this.state.book.name} ${chapter.number}`;
        this.els.chapterTitle.classList.toggle('long-title', this.els.chapterTitle.textContent.length > 11);
        const passageRange = highlightRange?.range || (highlightRange ? this.normalizePassageRange(
            this.createPassageRef(this.state.book, chapter, highlightRange.start),
            this.createPassageRef(this.state.book, chapter, highlightRange.end)
        ) : null);
        this.state.currentPassageRange = passageRange;
        const isCrossChapterRange = passageRange &&
            (passageRange.start.bookName !== passageRange.end.bookName ||
             passageRange.start.chapterNumber !== passageRange.end.chapterNumber);
        const passageSegments = isCrossChapterRange ? this.getPassageSegments(passageRange) : null;

        // Reset verse selection
        this.state.verseSelection = {
            singleSelected: null,
            rangeStart: null,
            rangeEnd: null
        };

        this.els.verseContent.innerHTML = '';
        if (passageSegments) {
            this.renderPassageRangeSegments(passageSegments);
        } else {
            chapter.verses.forEach(verse => {
                const p = this.createVerseElement(verse);

                if (!highlightRange && verse.number === targetVerseNum && targetVerseNum !== 1) {
                    // Use nimble target styling for navigated-to verses (not default verse 1)
                    p.classList.add('nimble-target');
                    // After animation completes, switch to visited state with just the stripe
                    setTimeout(() => {
                        p.classList.remove('nimble-target');
                        p.classList.add('nimble-target-visited');
                    }, 1000);
                }

                this.els.verseContent.appendChild(p);
            });
        }

        // Apply highlight range if provided (from nimble verse range drag)
        if (passageSegments) {
            this.state.targetVerseRangeEnd = passageRange.end.verseNumber;
            this.applyRenderedPassageHighlight(passageRange);
        } else if (highlightRange) {
            const rangeStart = passageRange ? passageRange.start.verseNumber : Math.min(highlightRange.start, highlightRange.end);
            const rangeEnd = passageRange ? passageRange.end.verseNumber : Math.max(highlightRange.start, highlightRange.end);
            this.state.targetVerseRangeEnd = rangeEnd;
            // Use the white stripe style (nimble-target-visited) for range highlight
            for (let i = rangeStart; i <= rangeEnd; i++) {
                const el = document.getElementById(`verse-${i}`);
                if (el) {
                    el.classList.add('nimble-target-visited', 'passage-selected');
                    if (rangeStart === rangeEnd) {
                        el.classList.add('passage-start', 'passage-end');
                    } else if (i === rangeStart) {
                        el.classList.add('passage-start');
                    } else if (i === rangeEnd) {
                        el.classList.add('passage-end');
                    } else {
                        el.classList.add('passage-middle');
                    }
                }
            }
        }

        this.switchView('verseView', skipHistory);
        this.updateCopyButtonState();
        if (!skipAutoScroll) {
            const container = this.els.verseContent;
            const target = container.querySelector('.passage-start, .nimble-target');
            container.scrollTop = target
                ? Math.max(0, target.offsetTop - (container.clientHeight - target.clientHeight) / 2)
                : 0;
        }

        // Initialize audio for this chapter
        this.initAudioForChapter();

        // Update tab state (skip if restoring from tab switch to avoid overwriting)
        if (!skipAutoScroll) {
            if (skipHistory) this.recordTabNavigation();
            this.updateCurrentTabFromNavigation();
        }
    },

    createVerseElement(verse, ref = null) {
        const p = document.createElement('div');
        p.className = 'verse';
        p.id = ref ? `verse-${ref.bookName}-${ref.chapterNumber}-${verse.number}` : `verse-${verse.number}`;
        p.dataset.verseNumber = verse.number;
        p.dataset.testament = ref ? this.getTestamentForBook(ref.bookName) : this.state.testament;
        p.dataset.bookName = ref?.bookName || this.state.book.name;
        p.dataset.chapterNumber = ref?.chapterNumber || this.state.chapter.number;
        p.verse = verse;
        const number = document.createElement('span');
        number.className = 'verse-num';
        number.textContent = verse.number;
        if (verse.text) {
            const text = document.createElement('button');
            text.className = 'verse-text';
            text.setAttribute('aria-pressed', 'false');
            text.append(number, ' ', verse.text);
            p.appendChild(text);
            this.bindVerseSelection(p, verse);
        } else {
            p.classList.add('omitted');
            p.append(number, 'Verse omitted in the ESV.');
        }
        this.updateVerseCollectionMarker(p);
        return p;
    },

    getPassageSegments(range) {
        const normalized = this.normalizePassageRange(range.start, range.end);
        const books = DataManager.books || [];
        const startBookIndex = books.findIndex(book => book.name === normalized.start.bookName);
        const endBookIndex = books.findIndex(book => book.name === normalized.end.bookName);
        if (startBookIndex === -1 || endBookIndex === -1) return [];

        const segments = [];
        for (let bookIndex = startBookIndex; bookIndex <= endBookIndex; bookIndex++) {
            const book = books[bookIndex];
            const startChapterNumber = book.name === normalized.start.bookName
                ? normalized.start.chapterNumber
                : book.chapters[0].number;
            const endChapterNumber = book.name === normalized.end.bookName
                ? normalized.end.chapterNumber
                : book.chapters[book.chapters.length - 1].number;

            book.chapters
                .filter(chapter => chapter.number >= startChapterNumber && chapter.number <= endChapterNumber)
                .forEach((segmentChapter) => {
                    const firstVerse = book.name === normalized.start.bookName && segmentChapter.number === normalized.start.chapterNumber
                        ? normalized.start.verseNumber
                        : segmentChapter.verses[0].number;
                    const lastVerse = book.name === normalized.end.bookName && segmentChapter.number === normalized.end.chapterNumber
                        ? normalized.end.verseNumber
                        : segmentChapter.verses[segmentChapter.verses.length - 1].number;
                    const verses = segmentChapter.verses.filter(verse => verse.number >= firstVerse && verse.number <= lastVerse);
                    if (verses.length > 0) {
                        segments.push({ book, chapter: segmentChapter, verses });
                    }
                });
        }

        return segments;
    },

    renderPassageRangeSegments(segments) {
        segments.forEach((segment, segmentIndex) => {
            if (segmentIndex > 0) {
                const heading = document.createElement('div');
                heading.className = 'passage-chapter-heading';
                heading.textContent = `${segment.book.name} ${segment.chapter.number}`;
                this.els.verseContent.appendChild(heading);
            }

            // Keep the surrounding chapter visible; the range controls highlighting.
            segment.chapter.verses.forEach((verse) => {
                const ref = {
                    bookName: segment.book.name,
                    chapterNumber: segment.chapter.number
                };
                this.els.verseContent.appendChild(this.createVerseElement(verse, ref));
            });
        });
    },

    applyRenderedPassageHighlight(range) {
        const verses = Array.from(this.els.verseContent.querySelectorAll('.verse')).filter(el => {
            const ref = {
                bookName: el.dataset.bookName,
                chapterNumber: Number(el.dataset.chapterNumber),
                verseNumber: Number(el.dataset.verseNumber)
            };
            return this.comparePassageRefs(ref, range.start) >= 0 &&
                this.comparePassageRefs(ref, range.end) <= 0;
        });
        verses.forEach((el, index) => {
            el.classList.add('nimble-target-visited', 'passage-selected');
            if (verses.length === 1) {
                el.classList.add('passage-start', 'passage-end');
            } else if (index === 0) {
                el.classList.add('passage-start');
            } else if (index === verses.length - 1) {
                el.classList.add('passage-end');
            } else {
                el.classList.add('passage-middle');
            }
        });
    }
};
