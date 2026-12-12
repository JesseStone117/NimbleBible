/**
 * @jest-environment jsdom
 */

require('../js/app-tabs.js');
require('../js/app-collections.js');

let app;
const query = selector => document.querySelector(selector);

beforeEach(() => {
    document.body.innerHTML = `
        <span id="tab-count"></span>
        <div id="tabs-bar"><div id="tabs-container"></div></div>
        <div id="verse-content"></div>`;
    const books = ['Psalm', 'John'].map(name => ({
        name, chapters: [{ number: 1, verses: [{ number: 1 }, { number: 2 }] }]
    }));
    globalThis.DataManager = { books, getTestamentBooks: () => books };
    app = {
        ...AppTabs, ...AppCollections,
        bookAbbreviations: { John: 'JHN', Psalm: 'PSA' },
        els: {
            tabsBar: query('#tabs-bar'), tabsContainer: query('#tabs-container'),
            verseContent: query('#verse-content')
        },
        state: {
            tabs: [
                { id: 1 },
                { id: 2, bookName: 'Psalm', chapterNumber: 1, verseNumber: 1, verseRangeEnd: 2 },
                { id: 3, bookName: 'John', chapterNumber: 1, verseNumber: 2 }
            ],
            activeTabId: 2, nextTabId: 4
        },
        ensureTabNavigation: jest.fn(),
        updateNavigationButtons: jest.fn(),
        saveCurrentTabState: jest.fn(),
        saveStateToLocalStorage: jest.fn(),
        restoreTabNavigation() { this.renderTabs(); },
        copyText: jest.fn()
    };
    app.renderTabs();
});

afterEach(() => { delete globalThis.DataManager; });

test('the manager switches tabs, closes one in place, and presents the current count', () => {
    app.showAllTabsOptionsMenu();
    expect(query('.tab-open-link[aria-current="page"]').textContent.trim()).toBe('Psalm 1:1–2');
    query('[aria-label="Close Home"]').click();
    expect(query('#tab-count').textContent).toBe('2');
    expect(query('#tabs-bar').dataset.count).toBe('2');
    expect(query('.tab-open-list').children).toHaveLength(2);
    query('.tab-open-row:last-child .tab-open-link').click();
    expect(query('dialog')).toBeNull();
    expect(query('.tab-item.active').textContent).toBe('John 1:2');
});

test('copy skips blank tabs and uses readable, pasteable references', () => {
    app.showAllTabsOptionsMenu();
    query('#copy-all-tabs-btn').click();
    expect(app.copyText).toHaveBeenCalledWith('Psalm 1:1–2, John 1:2', expect.any(String));
    expect(query('dialog')).toBeNull();
});

test('invalid references leave the entire batch editable, then open once corrected', () => {
    app.showAllTabsOptionsMenu();
    const input = query('#passage-tabs-input');
    const submit = query('#open-passage-tabs-btn');
    expect(submit.disabled).toBe(true);
    input.value = 'Psalms 1:1, Jn 1:3';
    input.dispatchEvent(new Event('input'));
    submit.click();
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(app.state.tabs.map(tab => tab.id)).toEqual([1, 2, 3]);
    input.value = 'Psalms 1:1, Jn 1:2';
    input.dispatchEvent(new Event('input'));
    submit.click();
    expect(app.state.tabs.map(tab => tab.id)).toEqual([2, 3, 4, 5]);
    expect(app.state.activeTabId).toBe(4);
    expect(query('.tab-item.active').textContent).toBe('Psalm 1:1');
    expect(query('dialog')).toBeNull();
});

test('keyboard reordering preserves each tab button, focus, and passage', () => {
    const button = query('.tab-item.active');
    button.focus();
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true }));
    expect(app.state.tabs.map(tab => tab.id)).toEqual([1, 3, 2]);
    expect(query('.tab-item:last-child')).toBe(button);
    expect(document.activeElement).toBe(button);
    expect(button.textContent).toBe('Psalm 1:1–2');
    expect(app.saveStateToLocalStorage).toHaveBeenCalled();
});
