/**
 * @jest-environment jsdom
 */

require('../js/audio.js');
require('../js/app-collections.js');
require('../js/app-backup.js');
require('../js/app-navigation.js');
require('../js/app-tabs.js');

const chapter = {
    number: 1,
    verses: [{ number: 1, text: 'In the beginning, God created the heavens and the earth.' }]
};
const genesis = { name: 'Genesis', chapters: [chapter] };
const first = { testament: 'Old Testament', bookName: 'Genesis', chapterNumber: 1, verseNumber: 1 };
const passage = { start: first, end: first };
let app;

beforeEach(() => {
    globalThis.DataManager = {
        books: [genesis],
        getTestamentBooks: () => [genesis],
        getChapter: () => chapter
    };
    document.body.replaceChildren();
    app = {
        ...AppCollections, ...AppNavigation, ...AppTabs, ...AppBackup,
        state: { currentView: 'homeView' },
        els: { app: document.body },
        setTheme: jest.fn(),
        updateDailyBookmark: jest.fn()
    };
    app.initCollections();
    for (const dialog of document.querySelectorAll('dialog')) {
        dialog.showModal = () => { dialog.open = true; };
        dialog.close = () => { dialog.open = false; };
    }
});

afterEach(() => {
    clearTimeout(app.collectionStatusTimer);
    localStorage.clear();
    document.documentElement.removeAttribute('style');
    delete globalThis.DataManager;
});

test('saves a daily passage from home and identifies collections where it is already saved', () => {
    app.openSaveCollection(passage);
    const dialog = app.els.saveCollectionDialog;
    expect(dialog.querySelector('.collection-reference').textContent).toBe('Genesis 1:1');
    dialog.querySelector('input').value = 'Favorites';
    dialog.querySelector('form').requestSubmit();
    expect(app.updateDailyBookmark).toHaveBeenCalledTimes(1);
    expect(app.state.currentView).toBe('homeView');
    app.openSaveCollection(passage);
    expect(dialog.querySelector('.collection-row').disabled).toBe(true);
    expect(dialog.textContent).toContain('Already saved');
});

test('undo restores the removed passage and deletion can be canceled', () => {
    const collection = app.createCollection('Favorites', passage);
    app.openLibrary('detail', collection.id);
    const dialog = app.els.libraryDialog;
    dialog.querySelector('[aria-label^="Remove"]').click();
    expect(app.state.collections[0].passages).toHaveLength(0);
    dialog.querySelector('.collection-undo button').click();
    dialog.querySelector('.collection-delete').click();
    dialog.querySelector('.collection-cancel').click();
    app.loadCollections();
    expect(app.state.collections[0]).toEqual(collection);
    expect(app.collectionVerseIndex.has('Genesis:1:1')).toBe(true);
});

test('settings preview follows the saved font and delegates appearance changes to the app', () => {
    app.openLibrary('settings');
    const dialog = app.els.libraryDialog;
    dialog.querySelector('[value="dark"]').click();
    expect(app.setTheme).toHaveBeenCalledWith('dark');
    dialog.querySelector('[value="sans"]').click();
    app.loadCollections();
    app.applyCollectionSettings();
    app.openLibrary('settings');
    expect(dialog.querySelector('[value="sans"]').checked).toBe(true);
    expect(document.documentElement.style.getPropertyValue('--reading-font-family')).toBe('var(--sans)');
});
