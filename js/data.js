const canonicalOrder = [
    "Genesis", "Exodus", "Leviticus", "Numbers", "Deuteronomy", "Joshua", "Judges", "Ruth", "1 Samuel", "2 Samuel", "1 Kings", "2 Kings", "1 Chronicles", "2 Chronicles", "Ezra", "Nehemiah", "Esther", "Job", "Psalm", "Proverbs", "Ecclesiastes", "Song Of Solomon", "Isaiah", "Jeremiah", "Lamentations", "Ezekiel", "Daniel", "Hosea", "Joel", "Amos", "Obadiah", "Jonah", "Micah", "Nahum", "Habakkuk", "Zephaniah", "Haggai", "Zechariah", "Malachi",
    "Matthew", "Mark", "Luke", "John", "Acts", "Romans", "1 Corinthians", "2 Corinthians", "Galatians", "Ephesians", "Philippians", "Colossians", "1 Thessalonians", "2 Thessalonians", "1 Timothy", "2 Timothy", "Titus", "Philemon", "Hebrews", "James", "1 Peter", "2 Peter", "1 John", "2 John", "3 John", "Jude", "Revelation"
];

async function fetchScripture() {
    // The build provides content-addressed assets. Keep raw JSON for development
    // and for browsers without native gzip decompression.
    if (typeof __COMPRESSED_BIBLE__ !== 'undefined' && typeof DecompressionStream === 'function') {
        try {
            const response = await fetch(__COMPRESSED_BIBLE__, { cache: 'force-cache' });
            if (response.ok) {
                const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
                return await new Response(stream).json();
            }
        } catch {
            // Some browsers and hosting configurations cannot stream the .bin file.
        }
    }
    const response = await fetch('./data/esv.json');
    if (!response.ok) throw new Error(`Scripture request failed (${response.status})`);
    return response.json();
}

const DataManager = {
    bibleData: null,
    books: [],

    async init() {
        try {
            this.bibleData = await fetchScripture();
            this.processData();
            return true;
        } catch (error) {
            console.error('Failed to load Bible data:', error);
            return false;
        }
    },

    processData() {
        // Integer keys already enumerate in numeric order. Keep the original
        // verse numbers because a chapter may skip some numbers.
        this.books = canonicalOrder.map(name => ({
            name,
            chapters: Object.keys(this.bibleData[name]).map(chapter => {
                const text = this.bibleData[name][chapter];
                return {
                    number: Number(chapter),
                    verses: Object.keys(text).map(verse => ({ number: Number(verse), text: text[verse] }))
                };
            })
        }));
    },

    getTestamentBooks(testament) {
        return testament === 'Old Testament' ? this.books.slice(0, 39) : this.books.slice(39);
    },

    getBook(name) {
        return this.books.find(b => b.name === name);
    },

    getChapter(bookName, chapterNum) {
        const book = this.getBook(bookName);
        if (!book) return null;
        return book.chapters.find(c => c.number === chapterNum);
    }
};

globalThis.DataManager = DataManager;
