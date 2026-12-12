/**
 * @jest-environment jsdom
 */

require('../js/app-tabs.js');
require('../js/app-collections.js');
require('../js/app-search.js');

const genesis = {
    name: 'Genesis',
    chapters: [
        { number: 1, verses: [
            { number: 1, text: 'In the beginning, God created the heavens and the earth.' },
            { number: 2, text: 'The earth was without form and void.' },
            { number: 3, text: 'And God said, “Let there be light,” and there was light.' }
        ] },
        { number: 2, verses: [{ number: 1, text: 'Thus the heavens and the earth were finished.' }] }
    ]
};

let app, input, results;

beforeEach(() => {
    jest.useFakeTimers();
    globalThis.DataManager = {
        books: [genesis],
        getTestamentBooks: () => [genesis]
    };
    document.body.innerHTML = '<dialog id="search-modal" class="hidden"></dialog>';
    app = {
        ...AppTabs, ...AppCollections, ...AppSearch,
        bookAbbreviations: { Genesis: 'GEN' },
        state: { search: { query: '', batchSize: 2 } }
    };
    app.initSearch();
    const modal = document.querySelector('#search-modal');
    modal.showModal = () => { modal.open = true; };
    modal.close = () => { modal.open = false; };
    input = modal.querySelector('#search-input');
    results = modal.querySelector('#search-results');
    app.els = { searchModal: modal, searchInput: input, searchClearBtn: modal.querySelector('#search-clear-btn'), searchResults: results };
    app.openSearch(null, false);
});

afterEach(() => {
    jest.useRealTimers();
    delete globalThis.DataManager;
});

function type(query) {
    input.value = query;
    input.dispatchEvent(new Event('input'));
}

test('matches literal words case-insensitively, highlights repeated occurrences, and batches results', () => {
    app.performSearch('earth');
    expect(app.state.search.matches).toHaveLength(3);
    expect(results.querySelectorAll('.search-result-item')).toHaveLength(2);
    app.maybeLoadMoreSearchResults();
    expect(results.querySelectorAll('.search-result-item')).toHaveLength(3);
    app.performSearch('LIGHT');
    expect(results.querySelectorAll('mark')).toHaveLength(2);
});

test('query text never becomes HTML or a regular expression', () => {
    app.performSearch('<img src=x onerror=alert(1)>');
    expect(results.querySelector('img')).toBeNull();
    type('.*');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(app.state.search.matches).toHaveLength(0);
    expect(input.value).toBe('.*');
});

test('Enter resolves a pending query before opening a normalized passage', () => {
    app._navigateToResult = jest.fn();
    type('Gen1:2–2:1');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(app._navigateToResult).toHaveBeenCalledWith('Old Testament', 'Genesis', 1, 2, {
        start: expect.objectContaining({ chapterNumber: 1, verseNumber: 2 }),
        end: expect.objectContaining({ chapterNumber: 2, verseNumber: 1 })
    });
    expect(app.els.searchModal.open).toBe(false);
});

test('book and chapter lookups are distinct from verse highlights', () => {
    app.performSearch('Gen');
    expect(results.querySelector('.search-book').textContent).toContain('Genesis');
    app.performSearch('Genesis 1');
    expect(app.state.search.matches[0]).toMatchObject({ label: 'Genesis 1', range: null });
    app.performSearch('Genesis 1:1');
    expect(app.state.search.matches[0].range.start.verseNumber).toBe(1);
});

test('clearing a pending query cancels stale matches and leaves the field focused', () => {
    type('earth');
    app.els.searchClearBtn.click();
    jest.runOnlyPendingTimers();
    expect(document.activeElement).toBe(input);
    expect(app.state.search.query).toBe('');
    expect(results.querySelector('mark')).toBeNull();
});
