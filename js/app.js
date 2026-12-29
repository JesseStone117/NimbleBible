const DataManager = globalThis.DataManager || (typeof window !== 'undefined' ? window.DataManager : undefined);
const AudioManager = globalThis.AudioManager || (typeof window !== 'undefined' ? window.AudioManager : undefined);

const App = {
    state: {
        currentView: 'home',
        testament: null,
        book: null,
        chapter: null,
        nimble: {
            active: false,
            timer: null,
            currentItem: null,
            progressCleanup: null,
            progressDelayTimer: null,
            verseAnchor: null,
            verseDragEnd: null,
            lastPoint: null,
            boundaryArrivalPoint: null,
            scrollCallback: null,
            rangeStartRef: null,
            rangeEndRef: null,
            boundaryNavigationTimer: null,
            boundaryNavigationDirection: 0,
            boundaryNavigationHint: null
        },
        verseSelection: {
            singleSelected: null,
            rangeStart: null,
            rangeEnd: null
        },
        // Tabs state
        tabs: [],
        activeTabId: null,
        nextTabId: 1,
        collections: [],
        collectionSettings: { showMarkers: true, textSize: 'standard' },
        verseRangeDrag: {
            scrollDirection: 0,
            animationId: null,
            anchorVerse: null,
            lastPoint: null
        },
        // Search state
        search: {
            query: '',
            matches: [],
            renderedCount: 0,
            batchSize: 60,
            scrollTop: 0
        },
        // Nimble scroll state for smooth scrolling
        nimbleScrollDirection: 0,
        nimbleScrollAnimationId: null
    },

    bookAbbreviations: {
        'Genesis': 'GEN', 'Exodus': 'EXO', 'Leviticus': 'LEV', 'Numbers': 'NUM',
        'Deuteronomy': 'DEU', 'Joshua': 'JOS', 'Judges': 'JDG', 'Ruth': 'RUT',
        '1 Samuel': '1SA', '2 Samuel': '2SA', '1 Kings': '1KI', '2 Kings': '2KI',
        '1 Chronicles': '1CH', '2 Chronicles': '2CH', 'Ezra': 'EZR', 'Nehemiah': 'NEH',
        'Esther': 'EST', 'Job': 'JOB', 'Psalm': 'PSA', 'Proverbs': 'PRO',
        'Ecclesiastes': 'ECC', 'Song Of Solomon': 'SOS', 'Isaiah': 'ISA', 'Jeremiah': 'JER',
        'Lamentations': 'LAM', 'Ezekiel': 'EZE', 'Daniel': 'DAN', 'Hosea': 'HOS',
        'Joel': 'JOE', 'Amos': 'AMO', 'Obadiah': 'OBA', 'Jonah': 'JON',
        'Micah': 'MIC', 'Nahum': 'NAH', 'Habakkuk': 'HAB', 'Zephaniah': 'ZEP',
        'Haggai': 'HAG', 'Zechariah': 'ZEC', 'Malachi': 'MAL',
        'Matthew': 'MAT', 'Mark': 'MAR', 'Luke': 'LUK', 'John': 'JHN',
        'Acts': 'ACT', 'Romans': 'ROM', '1 Corinthians': '1CO', '2 Corinthians': '2CO',
        'Galatians': 'GAL', 'Ephesians': 'EPH', 'Philippians': 'PHP', 'Colossians': 'COL',
        '1 Thessalonians': '1TH', '2 Thessalonians': '2TH', '1 Timothy': '1TI', '2 Timothy': '2TI',
        'Titus': 'TIT', 'Philemon': 'PHM', 'Hebrews': 'HEB', 'James': 'JAM',
        '1 Peter': '1PE', '2 Peter': '2PE', '1 John': '1JO', '2 John': '2JO',
        '3 John': '3JO', 'Jude': 'JUD', 'Revelation': 'REV'
    },

    storageKey: 'nimbleBibleState',

    saveStateToLocalStorage() {
        try {
            const stateToSave = {
                tabs: this.state.tabs,
                activeTabId: this.state.activeTabId,
                nextTabId: this.state.nextTabId
            };
            localStorage.setItem(this.storageKey, JSON.stringify(stateToSave));
        } catch (error) {
            console.error('Failed to save state to localStorage:', error);
        }
    },

    loadStateFromLocalStorage() {
        try {
            const savedData = localStorage.getItem(this.storageKey);
            if (savedData) {
                const parsed = JSON.parse(savedData);
                if (parsed.tabs && parsed.tabs.length > 0) {
                    this.state.tabs = parsed.tabs;
                    this.state.activeTabId = parsed.activeTabId;
                    this.state.nextTabId = parsed.nextTabId;
                    return true;
                }
            }
        } catch (error) {
            console.error('Failed to load state from localStorage:', error);
        }
        return false;
    },

    async init() {
        const status = document.getElementById('load-status');
        if (!await DataManager.init()) {
            status.innerHTML = 'Couldn’t load Scripture. Check your connection. <button>Retry</button>';
            status.querySelector('button').addEventListener('click', () => {
                status.textContent = 'Loading Scripture…';
                this.init();
            });
            return;
        }

        this.initSearch();
        this.cacheElements();
        this.setTheme(document.documentElement.dataset.theme);
        this.initCollections();
        this.initHome();
        this.bindEvents();
        this.setupHistory();

        if (this.loadStateFromLocalStorage()) {
            const active = this.state.tabs.find(t => t.id === this.state.activeTabId) || this.state.tabs[0];
            this.switchTab(active.id, true);
        } else {
            this.renderHome();
        }
        const url = new URL(location.href);
        const testament = url.searchParams.get('testament');
        if (testament === 'ot' || testament === 'nt') {
            url.searchParams.delete('testament');
            history.replaceState(history.state, '', url);
            this.openBookList(testament === 'ot' ? 'Old Testament' : 'New Testament');
        }
        this.els.app.inert = false;
        this.els.app.setAttribute('aria-busy', 'false');
        status.remove();
    },

    setTheme(theme) {
        document.documentElement.dataset.theme = theme;
        const dark = theme === 'dark';
        const toggle = document.getElementById('theme-btn');
        toggle.title = dark ? 'Use light theme' : 'Use dark theme';
        toggle.setAttribute('aria-label', toggle.title);
        toggle.querySelector('use').setAttribute('href', dark ? '#i-sun' : '#i-moon');
        document.querySelector('[name="theme-color"]').content = dark ? '#101622' : '#f6f8fc';
        try { localStorage.setItem('nimbleBibleTheme', theme); }
        catch { /* The theme still applies for this session. */ }
    },

    setupHistory() {
        // Push initial state
        history.replaceState({
            view: 'homeView',
            testament: null,
            book: null,
            chapter: null
        }, '', '');

        // Browser back button handler
        window.addEventListener('popstate', (e) => {
            // If search is open, close it (the 'search' state was just popped)
            if (this.els.searchModal && this.els.searchModal.classList.contains('active')) {
                this.closeSearch();
                return;
            }
            if (e.state?.view === 'search') {
                this.openSearch(null, false);
                return;
            }
            document.querySelector('dialog[open]')?.close();
            const tab = this.state.tabs.find(item => item.id === e.state?.tabId);
            if (tab?.navigationHistory?.[e.state.navigationIndex]) {
                this.saveCurrentTabState();
                this.state.activeTabId = tab.id;
                tab.navigationIndex = e.state.navigationIndex;
                this.restoreTabNavigation(tab);
            } else this.goBack();
        });
    },

    cacheElements() {
        this.els = {
            app: document.getElementById('app'),
            homeView: document.getElementById('home-view'),
            bookView: document.getElementById('book-view'),
            chapterView: document.getElementById('chapter-view'),
            verseListView: document.getElementById('verse-list-view'),
            verseView: document.getElementById('verse-view'),

            bookList: document.getElementById('book-list'),
            chapterList: document.getElementById('chapter-list'),
            verseList: document.getElementById('verse-list'),
            verseContent: document.getElementById('verse-content'),
            copyVerseBtn: document.getElementById('copy-verse-btn'),
            saveCollectionBtn: document.getElementById('save-collection-btn'),

            testamentTitle: document.getElementById('testament-title'),
            bookTitle: document.getElementById('book-title'),
            verseListTitle: document.getElementById('verse-list-title'),
            chapterTitle: document.getElementById('chapter-title'),

            btnOT: document.getElementById('btn-ot'),
            btnNT: document.getElementById('btn-nt'),

            // Toolbar elements
            audioToolbar: document.getElementById('audio-toolbar'),
            audioPlayBtn: document.getElementById('audio-play-btn'),
            audioRange: document.getElementById('audio-range'),
            audioTime: document.getElementById('audio-time'),

            // Tabs elements
            tabsBar: document.getElementById('tabs-bar'),
            tabsContainer: document.getElementById('tabs-container'),
            tabOptionsBtn: document.getElementById('tab-options-btn'),

            // Search elements
            searchModal: document.getElementById('search-modal'),
            searchInput: document.getElementById('search-input'),
            searchDismissBtn: document.getElementById('search-dismiss-btn'),
            searchClearBtn: document.getElementById('search-clear-btn'),
            searchResults: document.getElementById('search-results')
        };
    },

    bindEvents() {
        // WebKit gestures and trackpad pinches can bypass mobile viewport limits.
        for (const type of ['gesturestart', 'gesturechange']) {
            document.addEventListener(type, event => event.preventDefault(), { passive: false });
        }
        document.addEventListener('wheel', event => {
            if (event.ctrlKey) event.preventDefault();
        }, { passive: false });

        const onClick = (selector, callback) => document.querySelectorAll(selector)
            .forEach(button => button.addEventListener('click', callback));
        onClick('#save-collection-btn', () => this.openSaveCollection());
        onClick('.menu-btn', event => {
            this.openLibrary();
            event.currentTarget.setAttribute('aria-expanded', 'true');
        });
        onClick('[data-settings]', () => this.openLibrary('settings'));
        onClick('#theme-btn', () => this.setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
        onClick('[data-home]', () => {
            this.goHome();
            this.els.homeView.scrollTop = 0;
        });
        onClick('[data-books]', () => this.openBookList('All books'));
        onClick('[data-filter]', event => this.openBookList(event.currentTarget.dataset.filter));
        onClick('#read-book', () => this.openVerseView(this.state.book.chapters[0]));
        onClick('#read-chapter', () => this.openVerseView(this.state.chapter));
        onClick('#choose-chapter', () => this.openChapterList(this.state.book));
        onClick('#prev-chapter', () => this.changeChapter(-1));
        onClick('#next-chapter', () => this.changeChapter(1));
        onClick('#focus-reader, #enter-focus', () => this.toggleFocusMode());
        onClick('#choose-verse', () => this.openVerseList(this.state.chapter));
        onClick('#picker-title', event => {
            const toggle = event.currentTarget;
            toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true'));
        });
        document.addEventListener('click', event => {
            if (!event.target.closest('#picker-title')) this.closeNavigationTools();
        });
        onClick('#tab-options-btn', () => this.showAllTabsOptionsMenu());
        onClick('#copy-verse-btn', () => this.copySelectedVerses());
        onClick('.back-btn', () => this.goBack());
        onClick('.forward-btn', () => this.goForward());
        onClick('.search-btn, #mobile-search, #reader-search', () => this.openSearch());

        // Update the in-memory entry during scrolling, leaving storage writes to navigation and pagehide.
        this.els.verseContent.addEventListener('scroll', () => {
            if (this.state.currentView === 'verseView') this.captureNavigationScroll();
        });
        window.addEventListener('resize', () => {
            if (this.state.currentView !== 'verseView') return;
            const tab = this.ensureTabNavigation();
            this.restoreReadingAnchor(tab?.navigationHistory[tab.navigationIndex]?.anchor);
        });
        // Preserve the reading position even when no navigation happens before closing.
        window.addEventListener('pagehide', () => this.saveCurrentTabState());
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) this.saveCurrentTabState();
        });
        document.addEventListener('keydown', event => {
            if (event.defaultPrevented || event.isComposing || document.querySelector('dialog[open]') ||
                event.target.closest?.('input, select, textarea, [contenteditable]')) return;
            if (event.key === 'Escape' && this.closeNavigationTools()) return;
            if (event.key === '/' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k')) {
                event.preventDefault();
                this.openSearch();
            } else if (this.state.currentView === 'verseView' && !event.altKey && !event.ctrlKey && !event.metaKey) {
                if (event.key === 'Escape') {
                    if (this.els.app.classList.contains('focused')) this.toggleFocusMode();
                    else this.clearVerseSelection();
                }
                if (event.key.toLowerCase() === 'f' && !event.repeat) this.toggleFocusMode();
                if (event.key === 'ArrowLeft') this.changeChapter(-1);
                if (event.key === 'ArrowRight') this.changeChapter(1);
            }
        });

        for (const button of [this.els.btnOT, this.els.btnNT]) {
            const { testament } = button.dataset;
            button.addEventListener('click', () => this.openBookList(testament));
            this.bindNimbleTrigger(button, { testament });
        }
        const nimble = document.getElementById('nimble-nav-btn');
        nimble.addEventListener('click', () => this.startReadingTab());
        this.bindNimbleTrigger(nimble, { fromNewTab: true });

        // Ignore both fingers of a pinch until a fresh single touch starts.
        document.addEventListener('touchstart', event => {
            this.multiTouch = event.touches.length > 1;
            if (this.multiTouch && this.state.nimble.active) this.endNimbleMode(true);
        }, { capture: true, passive: true });

        // Finish a long-press gesture even if its starting button is no longer visible.
        document.addEventListener('touchmove', event => {
            if (event.touches.length > 1) {
                if (event.cancelable) event.preventDefault();
                return;
            }
            if (this.state.nimble.active) this.handleNimbleMove(event);
        }, { passive: false });
        document.addEventListener('mousemove', event => {
            if (this.state.nimble.active) this.handleNimbleMove(event);
        });
        const finishGesture = event => {
            if (!this.state.nimble.active) return;
            if (event.cancelable) event.preventDefault();
            this.endNimbleMode(event.type === 'touchcancel');
        };
        document.addEventListener('touchend', finishGesture, { passive: false });
        document.addEventListener('touchcancel', finishGesture);
        document.addEventListener('mouseup', finishGesture);

        this.bindAudioControls();
    },

    closeNavigationTools() {
        const toggle = document.querySelector('#picker-title[aria-expanded="true"]');
        if (!toggle) return false;
        toggle.setAttribute('aria-expanded', 'false');
        return true;
    },

    toggleFocusMode() {
        this.closeNavigationTools();
        const focused = this.els.app.classList.toggle('focused');
        this.updateReadingTools();
        const toggle = document.getElementById('focus-reader');
        toggle.title = focused ? 'Exit focus mode (Esc)' : 'Focus mode (F)';
        toggle.setAttribute('aria-pressed', String(focused));
        toggle.setAttribute('aria-label', focused ? 'Exit focus mode' : 'Focus mode');
        toggle.querySelector('use').setAttribute('href', focused ? '#i-collapse' : '#i-expand');
    },

    hasVerseSelection() {
        return this.state.verseSelection.singleSelected !== null ||
            (this.state.verseSelection.rangeStart !== null && this.state.verseSelection.rangeEnd !== null);
    },

    updateCopyButtonState() {
        this.updateCollectionSaveButton();
        if (!this.els.copyVerseBtn) return;

        const enabled = this.hasVerseSelection() || this.els.saveCollectionBtn?.disabled === false;
        this.updateReadingTools();
        this.els.copyVerseBtn.disabled = !enabled;
        this.els.copyVerseBtn.classList.toggle('disabled', !enabled);
    },

    updateReadingTools() {
        const { app, audioToolbar, toolbarToggleBtn } = this.els;
        if (!audioToolbar || !toolbarToggleBtn) return;
        const selection = this.hasVerseSelection();
        // A fresh selection opens its actions. A manual collapse lasts until deselection.
        if (!selection) this.selectionToolsDismissed = false;
        const focused = app.classList.contains('focused');
        const expanded = focused ? selection || audioToolbar.classList.contains('listening')
            : this.toolsPinned || (selection && !this.selectionToolsDismissed);
        const opening = audioToolbar.hidden && expanded;
        audioToolbar.hidden = !expanded;
        const selectedId = this.state.verseSelection.singleSelectedId;
        if (opening && selectedId) {
            document.getElementById(selectedId)?.scrollIntoView?.({ block: 'nearest' });
        }
        toolbarToggleBtn.setAttribute('aria-expanded', String(expanded));
        toolbarToggleBtn.title = expanded ? 'Hide reading tools' : 'Show reading tools · Listen, save or copy';
        toolbarToggleBtn.setAttribute('aria-label', toolbarToggleBtn.title);
    },

    bindAudioControls() {
        const { audioPlayBtn, audioRange, toolbarToggleBtn, audioToolbar, libraryDialog } = this.els;
        toolbarToggleBtn.addEventListener('click', () => {
            libraryDialog.close();
            this.toolsPinned = audioToolbar.hidden;
            this.selectionToolsDismissed = !this.toolsPinned;
            this.updateReadingTools();
        });
        audioPlayBtn.addEventListener('click', () => AudioManager.togglePlayPause());
        audioRange.addEventListener('input', () => {
            AudioManager.seekToVerse(Number(audioRange.value));
        });
        AudioManager.onError = message => this.collectionStatus(message);
        AudioManager.onVerseChange = (verse, index) => {
            this.activeAudioVerse?.classList.remove('audio-active');
            this.activeAudioVerse = verse === null ? null : this.audioElements?.[index];
            if (this.activeAudioVerse) {
                this.activeAudioVerse.classList.add('audio-active');
                const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
                this.activeAudioVerse.scrollIntoView?.({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
            }
            this.updateAudioUI();
        };
        AudioManager.onProgressUpdate = () => this.updateAudioUI();
        AudioManager.onPlayStateChange = (playing, paused) => {
            this.els.audioToolbar.classList.toggle('listening', playing || paused);
            this.els.toolbarToggleBtn.classList.toggle('playing', playing);
            this.updateReadingTools();
            audioPlayBtn.classList.toggle('playing', playing);
            audioPlayBtn.title = playing ? 'Pause' : paused ? 'Resume'
                : AudioManager.selectionEnd !== null ? 'Listen to selection'
                : AudioManager.selection ? `Listen from verse ${AudioManager.getCurrentVerseNumber()}` : 'Listen to chapter';
            audioPlayBtn.setAttribute('aria-label', audioPlayBtn.title);
        };
    },

    updateAudioUI() {
        this.els.audioRange.value = AudioManager.currentVerseIndex;
        this.els.audioRange.style.setProperty('--progress', AudioManager.getProgress() + '%');
        this.els.audioTime.textContent = AudioManager.getTimeDisplay();
        this.els.audioRange.setAttribute('aria-valuetext', this.els.audioTime.textContent);
    },

    initAudioForChapter() {
        this.audioElements = Array.from(this.els.verseContent.querySelectorAll('.verse:not(.omitted)'));
        this.els.audioRange.max = Math.max(0, this.audioElements.length - 1);
        const start = this.audioElements.findIndex(el => el.matches('.passage-start, .nimble-target'));
        AudioManager.setVerses(this.audioElements.map(({ verse, dataset }) => ({
            ...verse,
            reference: `${dataset.bookName} ${dataset.chapterNumber}:${verse.number}`
        })), Math.max(0, start));
    },

    syncAudioSelection() {
        if (!this.audioElements) return;
        const selected = el => el.matches('.selected, .range-selected');
        AudioManager.setSelection(this.audioElements.findIndex(selected), this.audioElements.findLastIndex(selected));
    },

    stopAudio() {
        AudioManager.stop();
    },

    bindNimbleTrigger(element, context) {
        let pressTimer, progressCleanup, progressDelayTimer;
        let hasMoved = false, hasTriggered = false;
        let startX = 0, startY = 0;

        const start = (e) => {
            if (e.button > 0 || e.touches?.length > 1) return;
            hasTriggered = false;
            hasMoved = false;
            if (e.touches && e.touches.length > 0) {
                startX = e.touches[0].clientX;
                startY = e.touches[0].clientY;
            }

            // Delay the indicator so a quick tap never flashes it.
            progressDelayTimer = setTimeout(() => {
                progressCleanup = this.showProgress(element, 400);
            }, 100);
            pressTimer = setTimeout(() => {
                if (!hasMoved && !(e.touches && this.multiTouch)) {
                    hasTriggered = true;
                    this.startNimbleMode(context);
                }
            }, 500);
        };

        const move = (e) => {
            if (!e.touches || e.touches.length === 0) return;
            const deltaX = Math.abs(e.touches[0].clientX - startX);
            const deltaY = Math.abs(e.touches[0].clientY - startY);
            if (deltaX > 10 || deltaY > 10) {
                hasMoved = true;
                cancel();
            }
        };

        const cancel = () => {
            clearTimeout(pressTimer);
            clearTimeout(progressDelayTimer);
            if (progressCleanup) progressCleanup();
        };

        element.addEventListener('click', event => {
            if (hasTriggered && event.detail > 0) event.stopImmediatePropagation();
            hasTriggered = false;
        }, true);
        element.addEventListener('touchstart', start, { passive: true });
        element.addEventListener('touchmove', move, { passive: true });
        element.addEventListener('touchend', cancel);
        element.addEventListener('touchcancel', cancel);
        element.addEventListener('contextmenu', event => event.preventDefault());
        element.addEventListener('mousedown', start);
        element.addEventListener('mouseup', cancel);
        element.addEventListener('mouseleave', cancel);
    }
};

Object.assign(
    App,
    globalThis.AppNavigation,
    globalThis.AppNimble,
    globalThis.AppVerseSelection,
    globalThis.AppTabs,
    globalThis.AppSearch,
    globalThis.AppCollections,
    globalThis.AppHome,
    globalThis.AppBackup
);

globalThis.App = App;

document.addEventListener('DOMContentLoaded', () => {
    App.init();
});
