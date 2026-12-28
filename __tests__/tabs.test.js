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

describe('long-press tab dragging', () => {
    let strip, button;
    const pointer = (type, clientX) => {
        const event = new MouseEvent(type, { clientX, clientY: 22, bubbles: true });
        button.dispatchEvent(Object.assign(event, { pointerId: 1, isPrimary: true }));
    };

    beforeEach(() => {
        jest.useFakeTimers();
        strip = app.els.tabsContainer;
        button = query('.tab-item.active');
        button.setPointerCapture = jest.fn();
        // Three 100px tabs in a 160px strip, centered on the middle one.
        strip.getBoundingClientRect = () => ({ left: 40, right: 200, top: 0, bottom: 44, width: 160 });
        let offset = 70;
        Object.defineProperties(strip, {
            clientWidth: { value: 160 },
            scrollWidth: { value: 300 },
            scrollLeft: {
                get: () => offset,
                set: value => { offset = Math.max(0, Math.min(140, value)); }
            }
        });
        Array.from(strip.children).forEach((item, i) => {
            item.getBoundingClientRect = () => ({ right: 40 + (i + 1) * 100 - offset });
        });
        pointer('pointerdown', 120);
    });

    afterEach(() => {
        pointer('pointercancel', 120);
        jest.useRealTimers();
    });

    test('scrolls past tabs while held, reverses, and commits exactly the previewed order on release', () => {
        jest.advanceTimersByTime(500);
        const hint = query('.tab-drag-hint');
        const preview = () => Array.from(hint.children, tile => tile.textContent);
        const moving = query('.tab-drag-moving');
        expect(preview()).toEqual(['', 'PSA1:1', 'JHN1:2']);
        expect(hint.children[1]).toBe(moving);
        expect(hint.firstElementChild.querySelector('use').getAttribute('href')).toBe('#i-home');
        pointer('pointermove', 169);
        expect(query('.tab-drop-target')).toBeNull();
        jest.advanceTimersByTime(400);
        expect(strip.scrollLeft).toBeGreaterThan(70);
        expect(preview()).toEqual(['', 'JHN1:2', 'PSA1:1']);
        expect(hint.lastElementChild).toBe(moving);
        expect(hint.children[1].classList.contains('tab-drag-origin')).toBe(true);
        pointer('pointermove', 120);
        const paused = strip.scrollLeft;
        jest.advanceTimersByTime(200);
        expect(strip.scrollLeft).toBe(paused);
        pointer('pointermove', 41);
        jest.advanceTimersByTime(500);
        expect(strip.scrollLeft).toBe(0);
        expect(preview()).toEqual(['PSA1:1', '', 'JHN1:2']);
        expect(hint.firstElementChild).toBe(moving);
        expect(hint.getAttribute('aria-label')).toContain('1 of 3');
        expect(app.state.tabs.map(tab => tab.id)).toEqual([1, 2, 3]);
        pointer('pointerup', 41);
        expect(app.state.tabs.map(tab => tab.id)).toEqual([2, 1, 3]);
        expect(app.state.activeTabId).toBe(2);
        expect(query('.tab-drag-hint, .tab-drop-target, .dragging')).toBeNull();
    });

    test('cancelling stops the animation and leaves the order unchanged', () => {
        jest.advanceTimersByTime(500);
        pointer('pointermove', 199);
        jest.advanceTimersByTime(48);
        pointer('pointercancel', 199);
        const stopped = strip.scrollLeft;
        jest.advanceTimersByTime(500);
        expect(stopped).toBeGreaterThan(70);
        expect(strip.scrollLeft).toBe(stopped);
        expect(app.state.tabs.map(tab => tab.id)).toEqual([1, 2, 3]);
        expect(query('.tab-drag-hint, .tab-drop-target, .dragging')).toBeNull();
    });

    test('releasing a stationary hold opens the editor without clicking through to its actions', () => {
        jest.advanceTimersByTime(500);
        pointer('pointerup', 120);
        const release = new Event('touchend', { bubbles: true, cancelable: true });
        button.dispatchEvent(release);
        expect(release.defaultPrevented).toBe(true);
        expect(query('#edit-tab-passage').value).toBe('Psalm 1:1–2');
        expect(query('.tab-drag-hint')).toBeNull();
    });

    test('a quick swipe never enters drag mode', () => {
        pointer('pointermove', 80);
        jest.advanceTimersByTime(600);
        expect(query('.tab-drag-hint, .dragging')).toBeNull();
        expect(strip.scrollLeft).toBe(70);
    });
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
