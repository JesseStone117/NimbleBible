/** @jest-environment jsdom */

const fs = require('node:fs');
const path = require('node:path');
const get = selector => document.querySelector(selector);
const settings = { textSize: 'large', textFont: 'sans', showMarkers: false, omitVerseNumbers: false, readingVoice: 'Marlowe' };
let exported;

beforeAll(async () => {
    document.documentElement.innerHTML = fs.readFileSync(path.resolve(__dirname, '../index.html'), 'utf8');
    document.documentElement.dataset.theme = 'light';
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    for (const moduleName of ['data', 'audio', 'app-navigation', 'app-nimble', 'app-verse-selection',
        'app-tabs', 'app-search', 'app-collections', 'app-home', 'app-backup', 'app']) {
        require('../js/' + moduleName);
    }
    DataManager.init = async () => {
        DataManager.bibleData = require('../data/esv.json');
        DataManager.processData();
        return true;
    };
    await App.init();

    get('#edit-shortcuts').click();
    get('#shortcut-fields input').value = 'Romans 8:1-4';
    get('#shortcuts-form .primary-btn').click();
    App.createCollection('Hope', App.parsePassageReference('Malachi 4:6-Matthew 1:1'));
    App.commitCollections(App.state.collections, settings);
    App.openPassageReferencesInTabs('John 3:36-4:2, Psalm 23:1');
    App.els.verseContent.scrollTop = 137;
    exported = JSON.stringify(App.createBackup());
});

beforeEach(() => {
    App.resetTabs();
    App.setTheme('dark');
    App.commitCollections([], { textSize: 'standard', showMarkers: true });
    get('#clear-recent').click();
    get('#edit-shortcuts').click();
    get('#reset-shortcuts').click();
    get('#shortcuts-form .primary-btn').click();
    localStorage.setItem('unrelated', 'keep');
});

test('a JSON round trip restores the library, preferences, history and open passages', () => {
    const backup = JSON.parse(exported);
    expect(backup).toMatchObject({ app: 'NimbleBible', version: 1 });
    App.restoreBackup(backup);

    expect(document.documentElement.dataset.theme).toBe('light');
    expect(App.state.collectionSettings).toEqual(settings);
    expect(AudioManager.voice).toBe('Marlowe');
    expect(App.collectionVerseIndex.has('Matthew:1:1')).toBe(true);
    expect(get('#shortcut-list strong').textContent).toBe('Romans 8:1–4');
    expect(App.recent).toEqual(['John 3']);
    expect(App.state.currentPassageRange).toEqual(App.parsePassageReference('John 3:36-4:2'));
    expect(App.els.verseContent.scrollTop).toBe(137);
    expect(localStorage.getItem('unrelated')).toBe('keep');
    expect(localStorage.getItem('nimbleBibleTheme')).toBe('light');
    expect(JSON.parse(localStorage.getItem('nimbleBibleShortcuts'))).toEqual(backup.shortcuts);
    expect(JSON.parse(localStorage.getItem('nimbleBibleRecent'))).toEqual(backup.recent);
    expect(JSON.parse(localStorage.getItem(App.collectionStorageKey))).toMatchObject({ collections: backup.collections, settings });
    expect(JSON.parse(localStorage.getItem(App.storageKey))).toMatchObject(backup.reading);

    App.goBack();
    expect(App.state.currentView).toBe('verseListView');
    App.goForward();
    expect(App.els.verseContent.scrollTop).toBe(137);
    App.switchTab(backup.reading.tabs[1].id);
    expect(get('#chapter-title').textContent).toBe('Psalm 23');
});

test('backups from before the copy setting omit inline verse numbers by default', () => {
    const backup = JSON.parse(exported);
    delete backup.settings.omitVerseNumbers;
    App.restoreBackup(backup);
    App.openLibrary('settings');
    expect(get('[name="omitVerseNumbers"]').checked).toBe(true);
    App.els.libraryDialog.close();
});

test.each([
    ['unknown voice', data => { data.settings.readingVoice = 'unknown'; }],
    ['invalid copy preference', data => { data.settings.omitVerseNumbers = 'off'; }],
    ['unknown version', data => { data.version = 99; }],
    ['invalid theme', data => { data.theme = 'unknown'; }],
    ['duplicate tab ID', data => { data.reading.tabs[1].id = data.reading.tabs[0].id; }],
    ['invalid history index', data => { data.reading.tabs[0].navigationIndex = -1; }],
    ['unknown book in an open tab', data => { data.reading.tabs[0].bookName = 'Unknown'; }],
    ['invalid reading preference', data => { data.settings.textSize = 'unknown'; }],
    ['invalid shortcut', data => { data.shortcuts[1] = 'Psalm 999'; }],
    ['invalid recent chapter', data => { data.recent[0] = 'John 999'; }],
    ['invalid saved passage', data => { data.collections[0].passages[0].end.verseNumber = 999; }]
])('rejects %s before replacing local data', (_, corrupt) => {
    const backup = JSON.parse(exported);
    corrupt(backup);
    const before = { ...localStorage };
    expect(() => App.restoreBackup(backup)).toThrow();
    expect({ ...localStorage }).toEqual(before);
    expect(App.state.currentView).toBe('homeView');
    expect(App.state.collections).toEqual([]);
});

test('rolls back earlier writes if device storage fills up during import', () => {
    const before = { ...localStorage };
    const write = Storage.prototype.setItem;
    let writes = 0;
    const spy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
        if (++writes === 3) throw new DOMException('Full', 'QuotaExceededError');
        write.call(this, key, value);
    });
    try {
        expect(() => App.restoreBackup(JSON.parse(exported))).toThrow();
        expect(writes).toBeGreaterThanOrEqual(3);
        expect({ ...localStorage }).toEqual(before);
        expect(App.state.currentView).toBe('homeView');
        expect(App.state.collections).toEqual([]);
    } finally {
        spy.mockRestore();
    }
});
