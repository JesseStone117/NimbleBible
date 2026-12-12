globalThis.AppSearch = {
    initSearch() {
        const dialog = document.getElementById('search-modal');
        dialog.innerHTML = `
            <div class="search-panel">
                <div class="search-heading">
                    <h2>Search the Bible</h2>
                    <button id="search-dismiss-btn" aria-label="Close search">
                        <svg class="icon" aria-hidden="true"><use href="#i-x"/></svg>
                    </button>
                </div>
                <div class="search-field">
                    <svg class="icon" aria-hidden="true"><use href="#i-search"/></svg>
                    <input id="search-input" role="searchbox" aria-label="Book, passage, or keyword" aria-controls="search-results"
                        placeholder="Book, passage, or keyword" maxlength="200" autocomplete="off"
                        enterkeyhint="search" autocapitalize="off" spellcheck="false" autofocus>
                    <button id="search-clear-btn" aria-label="Clear search" hidden>
                        <svg class="icon" aria-hidden="true"><use href="#i-x"/></svg>
                    </button>
                </div>
                <p class="search-status" role="status"></p>
                <div id="search-results" class="search-results"></div>
            </div>`;

        const input = dialog.querySelector('#search-input');
        const results = dialog.querySelector('#search-results');
        const clear = dialog.querySelector('#search-clear-btn');
        const dismiss = () => {
            if (history.state?.view === 'search') history.back();
            else this.closeSearch();
        };
        dialog.querySelector('#search-dismiss-btn').addEventListener('click', dismiss);
        dialog.addEventListener('click', event => {
            if (event.target === dialog) dismiss();
        });
        dialog.addEventListener('cancel', event => {
            event.preventDefault();
            dismiss();
        });
        this.bindSearchSwipe(dialog.querySelector('.search-heading'), dismiss);

        const useQuery = value => {
            input.value = value;
            clear.hidden = !value;
            this.performSearch(value);
            input.focus();
        };
        clear.addEventListener('click', () => useQuery(''));
        input.addEventListener('input', () => {
            clear.hidden = !input.value;
            clearTimeout(this.searchTimer);
            if (input.value.trim().length < 2) this.performSearch(input.value);
            else this.searchTimer = setTimeout(() => this.performSearch(input.value), 100);
        });

        results.addEventListener('scroll', () => this.maybeLoadMoreSearchResults(), { passive: true });
        results.addEventListener('click', event => {
            const button = event.target.closest('button');
            if (!button) return;
            if (button.dataset.keyword) return useQuery(button.dataset.keyword);
            const match = this.state.search.matches[button.dataset.result];
            if (!match) return;
            const { testament, book, chapter, verse, label } = match;
            let range = match.range;
            // A text match on verse one should be highlighted, unlike a chapter lookup.
            if (verse && !label) {
                const ref = { testament, bookName: book.name, chapterNumber: chapter.number, verseNumber: verse.number };
                range = { start: ref, end: ref };
            }
            this.openSearchResult(testament, book.name, chapter?.number, verse?.number, range);
        });
        dialog.addEventListener('keydown', event => {
            if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
            if (event.target === input && ['Enter', 'ArrowDown'].includes(event.key)) {
                event.preventDefault();
                if (input.value.trim() !== this.state.search.query) this.performSearch(input.value);
                const first = results.querySelector('button');
                if (event.key === 'ArrowDown') first?.focus();
                else if (this.state.search.query && this.state.search.matches.length) first?.click();
            } else if (results.contains(event.target) && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
                event.preventDefault();
                const buttons = Array.from(results.querySelectorAll('button'));
                const next = buttons.indexOf(event.target) + (event.key === 'ArrowUp' ? -1 : 1);
                (next < 0 ? input : buttons[next])?.focus();
            }
        });
    },

    // Only the heading is a swipe target, so selecting input text and scrolling still work.
    bindSearchSwipe(heading, dismiss) {
        let origin;
        heading.addEventListener('pointerdown', event => {
            if (!event.isPrimary || event.pointerType !== 'touch' || event.target.closest('button')) return;
            heading.setPointerCapture(event.pointerId);
            origin = event.clientY;
        });
        heading.addEventListener('pointerup', event => {
            if (heading.hasPointerCapture(event.pointerId) && event.clientY - origin > 80) dismiss();
        });
    },

    openSearch(initialQuery = null, pushHistory = true) {
        const { searchModal, searchInput, searchClearBtn, searchResults } = this.els;
        if (!searchModal || searchModal.open) return;

        if (pushHistory) history.pushState({ view: 'search' }, '', '');
        if (initialQuery !== null) searchInput.value = initialQuery;
        searchClearBtn.hidden = !searchInput.value;
        if (!searchResults.hasChildNodes() || this.state.search.query !== searchInput.value.trim()) {
            this.performSearch(searchInput.value);
        }
        searchModal.classList.remove('hidden');
        searchModal.classList.add('active');
        searchModal.showModal();
        searchInput.select();
        searchResults.scrollTop = this.state.search.scrollTop;
    },

    closeSearch() {
        const { searchModal, searchResults } = this.els;
        if (!searchModal?.open) return;
        clearTimeout(this.searchTimer);
        this.state.search.scrollTop = searchResults.scrollTop;
        searchModal.close();
        searchModal.classList.remove('active');
        searchModal.classList.add('hidden');

        // popstate has now consumed the dialog's history entry. Opening a result
        // before that point would race the browser's own Back navigation.
        const result = this.pendingSearchResult;
        this.pendingSearchResult = null;
        if (result) this._navigateToResult(...result);
    },

    passageSearchMatch(query) {
        const range = this.parsePassageReference(query);
        if (!range) return null;
        const { testament, bookName, chapterNumber, verseNumber } = range.start;
        const book = this.findBook(testament, bookName);
        const chapter = book.chapters.find(item => item.number === chapterNumber);
        const verse = chapter.verses.find(item => item.number === verseNumber);
        const wholeChapter = /^\d+$/.test(query.slice(this.matchBookFromReference(query).length).trim());
        return {
            testament, book, chapter, verse,
            range: wholeChapter ? null : range,
            label: wholeChapter ? `${bookName} ${chapterNumber}` : this.formatCollectionRange(range)
        };
    },

    performSearch(value) {
        clearTimeout(this.searchTimer);
        const search = this.state.search;
        const query = (value || '').trim();
        search.query = query;
        search.scrollTop = 0;
        search.matches = [];
        search.pattern = null;

        if (!query) {
            search.matches = ['Psalm 23', 'John 3:16', 'Romans 8:28']
                .map(ref => this.passageSearchMatch(ref)).filter(Boolean);
        } else {
            const passage = this.passageSearchMatch(query);
            if (passage) {
                search.matches.push(passage);
            } else {
                const prefix = query.toLowerCase().replace(/\s+/g, '');
                const alias = this.matchBookFromReference(query);
                for (const book of DataManager.books) {
                    if (book.name.toLowerCase().replace(/\s+/g, '').startsWith(prefix) ||
                        (alias?.book === book && alias.length === query.length)) {
                        search.matches.push({ book, testament: this.getTestamentForBook(book.name) });
                    }
                }
                if (query.length >= 2) this.searchVerseText(query);
            }
        }
        this.renderSearchResults();
    },

    searchVerseText(query) {
        // Compile one literal matcher per query instead of making lower-case copies
        // of all 31,000+ verses on every keystroke.
        const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['’]/g, "['’]");
        const pattern = new RegExp(`(${escaped})`, 'i');
        this.state.search.pattern = pattern;
        for (const book of DataManager.books) {
            const testament = this.getTestamentForBook(book.name);
            for (const chapter of book.chapters) {
                for (const verse of chapter.verses) {
                    if (pattern.test(verse.text)) {
                        this.state.search.matches.push({ testament, book, chapter, verse });
                    }
                }
            }
        }
    },

    renderSearchResults() {
        const { searchResults, searchModal } = this.els;
        const { matches, query } = this.state.search;
        const status = searchModal.querySelector('.search-status');
        searchResults.replaceChildren();
        searchResults.scrollTop = 0;
        this.state.search.renderedCount = 0;

        if (!query) status.textContent = 'Suggested passages';
        else if (!matches.length) status.textContent = 'No results';
        else if (matches[0].label) status.textContent = 'Go to passage';
        else status.textContent = `${matches.length.toLocaleString()} ${matches.length === 1 ? 'result' : 'results'}`;

        if (!matches.length && query) {
            const empty = document.createElement('p');
            empty.className = 'search-no-results';
            empty.textContent = query.length < 2 ? 'Type at least two letters to search verses.'
                : 'Check the spelling or try a reference like John 3:16–18.';
            searchResults.appendChild(empty);
        }
        this.appendSearchResultsBatch();
        if (!query || !matches.length) {
            const words = document.createElement('div');
            words.className = 'search-keywords';
            for (const word of ['Faith', 'Hope', 'Love', 'Grace', 'Peace']) {
                const button = document.createElement('button');
                button.textContent = word;
                button.dataset.keyword = word;
                words.appendChild(button);
            }
            searchResults.appendChild(words);
        }
    },

    appendSearchResultsBatch() {
        const { matches, batchSize, renderedCount, pattern } = this.state.search;
        const end = Math.min(renderedCount + batchSize, matches.length);
        const fragment = document.createDocumentFragment();
        for (let i = renderedCount; i < end; i++) {
            const { book, chapter, verse, label } = matches[i];
            const item = document.createElement('button');
            item.className = 'search-result-item';
            item.dataset.result = i;
            item.innerHTML = `
                <span class="search-result-ref"></span>
                <span class="search-result-text"></span>
                <svg class="icon" aria-hidden="true"><use href="#i-arrow-right"/></svg>`;
            const ref = item.querySelector('.search-result-ref');
            const text = item.querySelector('.search-result-text');
            if (!chapter) {
                ref.textContent = book.name;
                text.textContent = book.chapters.length === 1 ? '1 chapter' : `${book.chapters.length} chapters`;
                item.classList.add('search-book');
            } else if (label) {
                ref.textContent = label;
                text.textContent = verse.text;
                item.classList.add('search-passage');
            } else {
                ref.textContent = `${book.name} ${chapter.number}:${verse.number}`;
                // The capturing group leaves matched substrings at odd indexes.
                verse.text.split(pattern).forEach((part, index) => {
                    if (index % 2) {
                        const mark = document.createElement('mark');
                        mark.textContent = part;
                        text.appendChild(mark);
                    } else text.append(part);
                });
            }
            fragment.appendChild(item);
        }
        this.els.searchResults.appendChild(fragment);
        this.state.search.renderedCount = end;
    },

    maybeLoadMoreSearchResults() {
        const { renderedCount, matches } = this.state.search;
        const results = this.els.searchResults;
        if (renderedCount < matches.length &&
            results.scrollTop + results.clientHeight >= results.scrollHeight - 240) {
            this.appendSearchResultsBatch();
        }
    },

    openSearchResult(testament, bookName, chapterNumber, verseNumber, range = null) {
        const result = [testament, bookName, chapterNumber, verseNumber, range];
        if (this.els.searchModal?.open && history.state?.view === 'search') {
            if (this.pendingSearchResult) return;
            this.pendingSearchResult = result;
            history.back();
        } else {
            this.closeSearch();
            this._navigateToResult(...result);
        }
    },

    _navigateToResult(testament, bookName, chapterNumber, verseNumber, range = null) {
        const book = this.findBook(testament, bookName);
        const chapter = book?.chapters.find(item => item.number === chapterNumber);
        if (!book || (chapterNumber && !chapter)) return;

        this.saveCurrentTabState();
        const activeTab = this.state.tabs.find(tab => tab.id === this.state.activeTabId);
        if (!this.isHomeTab(activeTab)) {
            const tab = { id: this.state.nextTabId++, scrollPosition: 0 };
            this.state.tabs.push(tab);
            this.state.activeTabId = tab.id;
        }
        this.state.testament = testament;
        this.state.book = book;
        if (chapter) {
            const highlight = range ? { start: range.start.verseNumber, end: range.end.verseNumber, range } : null;
            this.openVerseView(chapter, verseNumber, false, false, highlight);
        } else {
            this.openChapterList(book);
        }
    }
};
