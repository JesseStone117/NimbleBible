const { gzipSync } = require('node:zlib');
const scripture = require('../data/esv.json');
require('../js/data.js');

beforeEach(() => {
    jest.spyOn(globalThis, 'fetch');
});

afterEach(() => {
    jest.restoreAllMocks();
    delete globalThis.__COMPRESSED_BIBLE__;
});

test('development reads the original JSON and preserves exact chapter and verse numbers', async () => {
    fetch.mockResolvedValueOnce(Response.json(scripture));
    expect(await DataManager.init()).toBe(true);
    expect(fetch).toHaveBeenCalledWith('./data/esv.json');
    expect(DataManager.getTestamentBooks('Old Testament')).toHaveLength(39);
    expect(DataManager.getTestamentBooks('New Testament')[0].name).toBe('Matthew');
    const reconstructed = Object.fromEntries(DataManager.books.map(book => [
        book.name, Object.fromEntries(book.chapters.map(chapter => [
            chapter.number, Object.fromEntries(chapter.verses.map(verse => [verse.number, verse.text]))
        ]))
    ]));
    expect(reconstructed).toEqual(scripture);
});

test('production streams the compressed asset without downloading JSON as well', async () => {
    globalThis.__COMPRESSED_BIBLE__ = '/data/esv-version.bin';
    fetch.mockResolvedValueOnce(new Response(gzipSync(JSON.stringify(scripture), { level: 1 })));
    expect(await DataManager.init()).toBe(true);
    expect(fetch.mock.calls.map(([path]) => path)).toEqual(['/data/esv-version.bin']);
    expect(DataManager.getChapter('Psalm', 119).verses[104].text).toBe(scripture.Psalm[119][105]);
});

test('a failed compressed request falls back to the original JSON', async () => {
    globalThis.__COMPRESSED_BIBLE__ = '/data/esv-version.bin';
    fetch.mockResolvedValueOnce(new Response('Missing', { status: 404 }))
        .mockResolvedValueOnce(Response.json(scripture));
    expect(await DataManager.init()).toBe(true);
    expect(fetch.mock.calls.map(([path]) => path)).toEqual(['/data/esv-version.bin', './data/esv.json']);
});

test('browsers without gzip support request only the JSON asset', async () => {
    globalThis.__COMPRESSED_BIBLE__ = '/data/esv-version.bin';
    const decompressor = globalThis.DecompressionStream;
    try {
        globalThis.DecompressionStream = undefined;
        fetch.mockResolvedValueOnce(Response.json(scripture));
        expect(await DataManager.init()).toBe(true);
        expect(fetch.mock.calls.map(([path]) => path)).toEqual(['./data/esv.json']);
    } finally {
        globalThis.DecompressionStream = decompressor;
    }
});
