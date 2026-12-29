/** @jest-environment jsdom */

// Use the production markup and scripture, including real book ordering.
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.resolve(__dirname, '../index.html'), 'utf8');

beforeAll(async () => {
    document.documentElement.innerHTML = html;
    document.documentElement.dataset.theme = html.match(/<html[^>]+data-theme="(\w+)"/)[1];
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () {
        this.open = false;
        this.dispatchEvent(new Event('close'));
    };
    require('../js/data');
    require('../js/audio');
    require('../js/app-navigation');
    require('../js/app-nimble');
    require('../js/app-verse-selection');
    require('../js/app-tabs');
    require('../js/app-search');
    require('../js/app-collections');
    require('../js/app-home');
    require('../js/app-backup');
    require('../js/app');
    DataManager.init = async () => {
        DataManager.bibleData = require('../data/esv.json');
        DataManager.processData();
        return true;
    };
    await App.init();
});

const get = selector => document.querySelector(selector);
const click = selector => get(selector).click();

beforeEach(() => App.goHome());

test('first visit is dark and either theme can be saved for the next visit', () => {
    expect(document.documentElement.dataset.theme).toBe('dark');
    click('#theme-btn');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem('nimbleBibleTheme')).toBe('light');
    expect(get('meta[name="theme-color"]').content).toBe('#f6f8fc');
    click('#theme-btn');
    expect(localStorage.getItem('nimbleBibleTheme')).toBe('dark');
    expect(get('meta[name="theme-color"]').content).toBe('#101622');
});

test('daily rotation stays tied to actual ESV text and the displayed verse opens directly', () => {
    jest.useFakeTimers();
    try {
        for (let i = 1; i <= 14; i++) {
            jest.setSystemTime(new Date(2026, 0, i, 12));
            App.renderDailyVerse();
            const range = App.parsePassageReference(get('#daily-ref').textContent);
            const { bookName, chapterNumber, verseNumber } = range.start;
            const original = DataManager.bibleData[bookName][chapterNumber][verseNumber];
            expect(get('#daily-verse').textContent).toBe('“' + original.replace(/\s+/g, ' ').trim() + '”');
        }
        click('#daily-open');
        expect(App.state.currentPassageRange).toEqual(App.daily.range);
        expect(get('#copy-verse-btn').disabled).toBe(false);
    } finally {
        jest.useRealTimers();
    }
});

test('custom shortcuts reject invalid entries and open the saved range after editing', () => {
    click('#edit-shortcuts');
    get('#shortcut-fields input').value = 'John 999';
    click('#shortcuts-form .primary-btn');
    expect(get('#shortcut-error').hidden).toBe(false);
    get('#shortcut-fields input').value = 'Romans 8:1-4';
    click('#shortcuts-form .primary-btn');
    expect(JSON.parse(localStorage.getItem('nimbleBibleShortcuts'))[0]).toBe('Romans 8:1–4');
    click('#shortcut-list button');
    expect(document.querySelectorAll('.passage-selected')).toHaveLength(4);
    expect(get('#chapter-title').textContent).toBe('Romans 8');
    click('.brand');
    expect(get('#recent-list strong').textContent).toBe('Romans 8');
});

test('All books preserves the canonical testament and chapter arrows cross the boundary', () => {
    click('button[data-books]');
    expect(document.querySelectorAll('#book-list button')).toHaveLength(66);
    click('#book-list button:nth-child(39)');
    click('#chapter-list button:last-child');
    click('#read-chapter');
    expect(App.state.testament).toBe('Old Testament');
    click('#next-chapter');
    expect(get('#chapter-title').textContent).toBe('Matthew 1');
    expect(App.state.testament).toBe('New Testament');
    click('#prev-chapter');
    expect(get('#chapter-title').textContent).toBe('Malachi 4');
});

test('focus mode, history and keyboard selection preserve reader state', () => {
    click('#shortcut-list button:nth-child(2)');
    click('#focus-reader');
    expect(get('#app').classList.contains('focused')).toBe(true);
    click('#verse-2 .verse-text');
    expect(get('#verse-2 .verse-text').getAttribute('aria-pressed')).toBe('true');
    expect(get('#save-collection-btn').disabled).toBe(false);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(get('#app').classList.contains('focused')).toBe(false);
    get('#verse-content').scrollTop = 150;
    click('.brand');
    click('#home-history .back-btn');
    expect(get('#verse-content').scrollTop).toBe(150);
});

test('recently read resumes the last position in this tab while quick access opens at the start', () => {
    click('#shortcut-list button:nth-child(2)');
    get('#verse-content').scrollTop = 250;
    click('.brand');
    expect(get('#recent-list small').textContent).toBe('Resume reading');
    click('#recent-list button');
    expect(get('#verse-content').scrollTop).toBe(250);
    click('.brand');
    click('#shortcut-list button:nth-child(2)');
    expect(get('#verse-content').scrollTop).toBe(0);
});

test('the bottom bar reserves the space between the tab manager and Nimble for passage tabs', () => {
    expect(Array.from(get('.main-nav').children, el => el.id)).toEqual([
        'tab-options-btn', 'tabs-container', 'nimble-nav-btn'
    ]);
    expect(get('#audio-toolbar').nextElementSibling).toBe(get('#tabs-bar'));
    expect(get('#tabs-bar #tab-options-btn')).not.toBeNull();
    expect(get('#new-tab-btn')).toBeNull();
    expect(get('#tabs-bar').closest('.view')).toBeNull();
    expect(get('#tabs-container .tab-item.active')).not.toBeNull();
});

test('tapping the bottom Nimble button keeps the current passage in its own tab', () => {
    click('#shortcut-list button:nth-child(2)');
    const readingTab = App.state.activeTabId;
    click('.main-nav #nimble-nav-btn');
    expect(App.state.currentView).toBe('homeView');
    expect(App.state.activeTabId).not.toBe(readingTab);
    App.switchTab(readingTab);
    expect(get('#chapter-title').textContent).toBe('Psalm 23');
});

test('holding Nimble brings the testament choices into reach and suppresses the release click', () => {
    jest.useFakeTimers();
    const button = get('#nimble-nav-btn');
    const testament = get('#btn-ot');
    testament.scrollIntoView = jest.fn();
    try {
        button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        jest.advanceTimersByTime(499);
        expect(App.state.nimble.active).toBe(false);
        expect(get('#app.nimble-active')).toBeNull();
        jest.advanceTimersByTime(1);
        expect(App.state.nimble.active).toBe(true);
        expect(document.querySelectorAll('.nimble-active .view.active .big-btn')).toHaveLength(2);
        expect(testament.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
        button.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
        expect(App.state.nimble.active).toBe(false);
        expect(get('#search-modal').open).toBe(false);
        expect(get('#nimble-nav-btn .progress-container')).toBeNull();
        expect(get('#app.nimble-active')).toBeNull();
    } finally {
        delete testament.scrollIntoView;
        jest.useRealTimers();
    }
});

test('moving between Testaments transfers the hover and cancelling clears both cues', () => {
    jest.useFakeTimers();
    const original = document.elementFromPoint;
    try {
        App.startNimbleMode({ fromNewTab: true });
        for (const selector of ['#btn-ot', '#btn-nt']) {
            document.elementFromPoint = () => get(selector + ' strong');
            App.handleNimbleMove({ touches: [{ clientX: 10, clientY: 10 }] });
            jest.advanceTimersByTime(200);
            expect(get('.big-btn.active')).toBe(get(selector));
            expect(document.querySelectorAll('.big-btn .progress-container')).toHaveLength(1);
            expect(get(selector + ' .progress-container')).not.toBeNull();
        }
        document.dispatchEvent(new Event('touchcancel'));
        jest.advanceTimersByTime(700);
        expect(get('#app.nimble-active, .big-btn.active, .big-btn .progress-container')).toBeNull();
        expect(App.state.currentView).toBe('homeView');
    } finally {
        document.elementFromPoint = original;
        jest.useRealTimers();
    }
});

test('pinching the reader neither zooms nor selects a verse, and a fresh tap still works', () => {
    App.openHomeReference('John 3');
    const verse = get('#verse-1 .verse-text');
    const touch = (type, count) => {
        const touches = Array.from({ length: count }, (_, clientX) => ({ clientX, clientY: 0 }));
        const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches });
        verse.dispatchEvent(event);
        return event.defaultPrevented;
    };
    expect(get('meta[name="viewport"]').content).toContain('maximum-scale=1');
    touch('touchstart', 1);
    expect(touch('touchmove', 1)).toBe(false);
    touch('touchstart', 2);
    expect(touch('touchmove', 2)).toBe(true);
    touch('touchend', 1);
    touch('touchend', 0);
    expect(App.hasVerseSelection()).toBe(false);
    touch('touchstart', 1);
    touch('touchend', 0);
    expect(App.state.verseSelection.singleSelected).toBe(1);
    App.clearVerseSelection();
});

test('trackpad pinch and WebKit zoom gestures are cancelled without blocking normal wheel scrolling', () => {
    const options = { cancelable: true, bubbles: true };
    expect(document.dispatchEvent(new WheelEvent('wheel', options))).toBe(true);
    expect(document.dispatchEvent(new WheelEvent('wheel', { ...options, ctrlKey: true }))).toBe(false);
    expect(document.dispatchEvent(new Event('gesturestart', options))).toBe(false);
});

test('an interrupted hold on the verse grid leaves the grid open', () => {
    click('#btn-ot');
    click('#book-list button');
    click('#chapter-list button');
    App.startNimbleMode({ testament: 'Old Testament', book: App.state.book, chapter: App.state.chapter, verse: 1 });
    document.dispatchEvent(new Event('touchcancel'));
    expect(App.state.nimble.active).toBe(false);
    expect(App.state.currentView).toBe('verseListView');
    expect(document.querySelector('.nimble-anchor')).toBeNull();
});

test('only the verse picker prefixes numbers and the reader keeps plain verse numbers', () => {
    App.openChapterList(DataManager.getBook('Psalm'));
    const chapter = get('#chapter-list [aria-label="Chapter 119"]');
    expect(chapter.textContent).toBe('119');
    chapter.click();
    const verse = get('#verse-list [aria-label="Verse 176"]');
    expect(verse.textContent).toBe('v176');
    verse.click();
    expect(get('#chapter-title').textContent).toBe('Psalm 119');
    expect(get('#verse-176 .verse-num').textContent).toBe('176');
});

test('the menu opens the same collections and settings drawer across views', () => {
    const drawer = get('#library-dialog');
    for (const selector of ['.masthead .menu-btn', '.path .menu-btn', '#reader-menu']) {
        if (selector === '.path .menu-btn') click('#btn-nt');
        if (selector === '#reader-menu') App.openHomeReference('John 3');
        click(selector);
        expect(drawer.open).toBe(true);
        expect(get('.library-nav [aria-current]').dataset.libraryPage).toBe('collections');
        click('[data-library-page="settings"]');
        expect(get('.library-nav [aria-current]').dataset.libraryPage).toBe('settings');
        expect(drawer.querySelector('[name="omitVerseNumbers"]')).not.toBeNull();
        expect(drawer.querySelector('#export-data')).not.toBeNull();
        click('[data-library-page="collections"]');
        expect(drawer.querySelector('.collection-create-form')).not.toBeNull();
        click('#library-dialog .panel-close');
        expect(get(selector).getAttribute('aria-expanded')).toBe('false');
    }
    click('#reader-menu');
    click('#choose-verse');
    expect(drawer.open).toBe(false);
    expect(App.state.currentView).toBe('verseListView');
    click('.path .menu-btn');
    click('.library-actions .back-btn');
    expect(App.state.currentView).toBe('verseView');
    expect(drawer.open).toBe(false);
});

test('reading tools follow selection, stay pinned on request and collapse in focus mode', () => {
    App.openHomeReference('John 3');
    const tools = get('#audio-toolbar');
    const toggle = get('#library-dialog #toolbar-toggle-btn');
    expect(tools.hidden).toBe(true);
    click('#verse-1 .verse-text');
    expect(tools.hidden).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    click('#verse-1 .verse-text');
    expect(tools.hidden).toBe(true);
    click('#reader-menu');
    toggle.click();
    expect(get('#library-dialog').open).toBe(false);
    expect(tools.hidden).toBe(false);
    click('#verse-2 .verse-text');
    click('#verse-2 .verse-text');
    expect(tools.hidden).toBe(false);
    click('#reader-menu');
    expect(get('#reader-menu').getAttribute('aria-expanded')).toBe('true');
    click('#enter-focus');
    expect(tools.hidden).toBe(true);
    expect(get('#reader-menu').getAttribute('aria-expanded')).toBe('false');
    click('#focus-reader');
    expect(tools.hidden).toBe(false);
    click('#reader-menu');
    toggle.click();
    expect(get('#library-dialog').open).toBe(false);
    expect(tools.hidden).toBe(true);
});

test('releasing on the highlighted verse before the range timer opens that verse', () => {
    click('#btn-nt');
    click('#book-list button:nth-child(4)');
    click('#chapter-list button:nth-child(3)');
    click('#picker-title');
    App.startNimbleMode({ testament: App.state.testament, book: App.state.book, chapter: App.state.chapter });
    expect(get('#picker-title').getAttribute('aria-expanded')).toBe('false');
    App.highlightItem(get('#verse-list button:nth-child(16)'));
    App.endNimbleMode();
    expect(App.state.targetVerseNum).toBe(16);
    expect(get('#verse-16').classList.contains('nimble-target')).toBe(true);
});

test('copy defaults to one reference and clean text, with optional numbering that survives reload', () => {
    App.openHomeReference('John 3:16-17');
    const write = jest.spyOn(App, 'copyText').mockImplementation(() => {});
    try {
        const [a, b] = App.state.chapter.verses.slice(15, 17).map(v => v.text);
        click('#copy-verse-btn');
        expect(write).toHaveBeenLastCalledWith('John 3:16–17 ' + a + ' ' + b, 'Passage copied');
        App.openLibrary('settings');
        const toggle = get('[name="omitVerseNumbers"]');
        expect(toggle.checked).toBe(true);
        toggle.click();
        App.loadCollections();
        App.openLibrary('settings');
        expect(get('[name="omitVerseNumbers"]').checked).toBe(false);
        click('#copy-verse-btn');
        expect(write).toHaveBeenLastCalledWith('John 3:16-17 16 ' + a + ' 17 ' + b, 'Passage copied');
        click('[name="omitVerseNumbers"]');
        App.loadCollections();
        App.els.libraryDialog.close();
        click('#copy-verse-btn');
        expect(write).toHaveBeenLastCalledWith('John 3:16–17 ' + a + ' ' + b, 'Passage copied');
    } finally {
        write.mockRestore();
    }
});

test('a split-screen resize and returning to a tab retain the verse in the middle of the reader', () => {
    App.openHomeReference('John 3:16');
    const panel = get('#verse-content');
    let rowHeight = 80;
    Object.defineProperty(panel, 'clientHeight', { configurable: true, get: () => 300 });
    const top = jest.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function () {
        return (Number(this.dataset.verseNumber) - 1) * rowHeight;
    });
    const height = jest.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => rowHeight);
    try {
        panel.scrollTop = 15.5 * rowHeight - 150;
        panel.dispatchEvent(new Event('scroll'));
        rowHeight = 110;
        window.dispatchEvent(new Event('resize'));
        expect(panel.scrollTop).toBe(15.5 * rowHeight - 150);
        const original = App.state.activeTabId;
        App.createNewTab();
        rowHeight = 70;
        App.switchTab(original);
        expect(panel.scrollTop).toBe(15.5 * rowHeight - 150);
    } finally {
        top.mockRestore();
        height.mockRestore();
        delete panel.clientHeight;
    }
});

test('listening follows a tapped verse, a backwards selection and then the chapter', () => {
    App.openHomeReference('John 11:35');
    expect(AudioManager.getCurrentVerseNumber()).toBe(35);
    click('#verse-36 .verse-text');
    expect(AudioManager.selection).toEqual({ first: 35, last: 35 });
    expect(get('#audio-play-btn').getAttribute('aria-label')).toBe('Listen from verse 36');
    expect(AudioManager.selectionEnd).toBeNull();
    expect(get('#audio-range').value).toBe('35');
    App.setVerseRangeSelection(37, 35);
    expect(AudioManager.selection).toEqual({ first: 34, last: 36 });
    expect(get('#audio-play-btn').getAttribute('aria-label')).toBe('Listen to selection');
    expect(AudioManager.selectionEnd).toBe(36);
    expect(get('#audio-time').textContent).toBe('Verse 35 of 57');
    App.clearVerseSelection();
    expect(AudioManager.selection).toBeNull();
    expect(AudioManager.getCurrentVerseNumber()).toBe(35);
    expect(get('#audio-play-btn').getAttribute('aria-label')).toBe('Listen to chapter');
});

test('the picker includes all 30 standard English voices and preserves other settings', () => {
    App.openLibrary('settings');
    expect(get('.voice-picker-open').textContent).toContain('Teddy (UK)');
    click('.voice-picker-open');
    const options = [...document.querySelectorAll('[name="readingVoice"]')];
    expect(new Set(options.map(field => field.value)).size).toBe(30);
    expect(new Set(AudioManager.voiceOptions.map(item => item.id)).size).toBe(30);
    expect(get('[name="readingVoice"]:checked').value).toBe('Teddy');
    expect(get('[data-accent="UK"]').getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelectorAll('.voice-preview')).toHaveLength(30);
    for (const accent of ['US', 'UK']) {
        click(`[data-accent="${accent}"]`);
        expect(document.querySelectorAll('.voice-group:not([hidden]) input')).toHaveLength(15);
        expect(get('.voice-group:not([hidden])').dataset.region).toBe(accent);
    }
    click('[value="Elodie-Rose"]');
    expect(AudioManager.voice).toBe('Elodie-Rose');
    App.loadCollections();
    expect(App.state.collectionSettings.readingVoice).toBe('Elodie-Rose');
    click('#library-dialog .collection-back');
    expect(get('.voice-picker-open').textContent).toContain('Elodie-Rose (UK)');
    expect(get('[name="omitVerseNumbers"]').checked).toBe(true);
    click('[name="omitVerseNumbers"]');
    expect(AudioManager.voice).toBe('Elodie-Rose');
    click('[name="omitVerseNumbers"]');
    click('.voice-picker-open');
    expect(get('[data-accent="UK"]').getAttribute('aria-pressed')).toBe('true');
    click('[data-accent="US"]');
    click('[value="Easton"]');
    expect(AudioManager.voice).toBe('Easton');
    App.loadCollections();
    expect(App.state.collectionSettings.readingVoice).toBe('Easton');
    click('[data-accent="UK"]');
    click('[value="Teddy"]');
    expect(AudioManager.modelPromise).toBeNull();
    get('#library-dialog').close();
});

test('preview buttons audition the reading sample without changing the selection', () => {
    App.openLibrary('settings');
    click('.voice-picker-open');
    click('[data-accent="US"]');
    const preview = jest.spyOn(AudioManager, 'previewVoice').mockImplementation((name, text, update) => update(''));
    try {
        click('[aria-label="Preview Sterling"]');
        expect(preview).toHaveBeenCalledWith('Sterling', DataManager.getChapter('Genesis', 1).verses[0].text,
            expect.any(Function), expect.any(Function));
        expect(get('.voice-preview.active').getAttribute('aria-label')).toBe('Stop preview of Sterling');
        expect(get('[name="readingVoice"]:checked').value).toBe('Teddy');
        expect(AudioManager.voice).toBe('Teddy');
    } finally {
        preview.mockRestore();
        get('#library-dialog').close();
    }
});

test('each audio slider step advances exactly one verse', () => {
    App.openHomeReference('Psalm 119');
    const slider = get('#audio-range');
    expect(slider.max).toBe('175');
    expect(slider.step).toBe('1');
    slider.value = '1';
    const verse = get('#verse-2');
    verse.scrollIntoView = jest.fn();
    window.matchMedia = jest.fn(() => ({ matches: true }));
    slider.dispatchEvent(new Event('input'));
    expect(get('#audio-time').textContent).toBe('Verse 2 of 176');
    expect(verse.classList.contains('audio-active')).toBe(true);
});
