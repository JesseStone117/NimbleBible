// Use local calendar days, including around DST transitions, and the app's own ESV text.
const dailyReferences = [
    'Psalm 118:24', 'Romans 12:12', 'Psalm 56:3', '1 Corinthians 16:14',
    'Psalm 19:1', 'Philippians 4:13', 'Psalm 23:1', 'John 1:5',
    'Psalm 119:105', 'Psalm 121:2', 'Proverbs 3:5', 'Matthew 11:28',
    'Psalm 34:8', '1 John 4:19'
];
const defaults = ['Genesis 1', 'Psalm 23', 'Matthew 5', 'John 3:16'];
const descriptions = {
    'Genesis 1': 'The Creation',
    'Psalm 23': 'The Shepherd',
    'Matthew 5': 'The Beatitudes',
    'John 3:16': 'God’s Love'
};
const icons = ['sunrise', 'leaf', 'mountain', 'heart'];

function readList(key) {
    try {
        const values = JSON.parse(localStorage.getItem(key));
        if (Array.isArray(values)) return values.filter(value => typeof value === 'string');
    } catch { /* Reading still works without device storage. */ }
    return [];
}

function medallion(icon) {
    return `<span aria-hidden="true" class="medallion ${icon}"><svg class="icon"><use href="#i-${icon}"/></svg></span>`;
}

globalThis.AppHome = {
    initHome() {
        const byId = id => document.getElementById(id);
        const stored = readList('nimbleBibleShortcuts');
        this.shortcuts = stored.length === 4 && stored.every(ref => this.parsePassageReference(ref)) ? stored : defaults;
        this.recent = readList('nimbleBibleRecent').filter(ref => this.parsePassageReference(ref)).slice(0, 4);
        this.renderDailyVerse();
        this.renderShortcuts();

        byId('daily-open').addEventListener('click', () => this.openHomeReference(this.daily.label));
        byId('daily-copy').addEventListener('click', () => this.copyText(this.daily.label + ' ' + this.daily.text, 'Verse copied'));
        byId('daily-save').addEventListener('click', () => this.openSaveCollection(this.daily.range));
        byId('clear-recent').addEventListener('click', () => {
            this.recent = [];
            try { localStorage.removeItem('nimbleBibleRecent'); }
            catch { this.collectionStatus('Couldn’t clear history on this device.'); }
            this.renderRecent();
        });
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) this.renderDailyVerse();
        });

        const dialog = byId('shortcuts-dialog');
        const error = byId('shortcut-error');
        const fields = icons.map((icon, i) => {
            const label = document.createElement('label');
            label.innerHTML = medallion(icon) +
                `<input aria-label="Passage ${i + 1}" required maxlength="80" autocomplete="off" spellcheck="false">`;
            byId('shortcut-fields').appendChild(label);
            return label.querySelector('input');
        });
        const fill = values => {
            fields.forEach((field, i) => { field.value = values[i]; });
            error.hidden = true;
        };
        byId('edit-shortcuts').addEventListener('click', () => {
            fill(this.shortcuts);
            dialog.showModal();
        });
        byId('cancel-shortcuts').addEventListener('click', () => dialog.close());
        byId('reset-shortcuts').addEventListener('click', () => fill(defaults));
        byId('shortcuts-form').addEventListener('submit', event => {
            event.preventDefault();
            const labels = [];
            for (const field of fields) {
                const match = this.passageSearchMatch(field.value.trim());
                if (!match || labels.includes(match.label)) {
                    error.hidden = false;
                    error.textContent = match ? 'Choose a different passage for each shortcut.' : 'Enter a valid reference, such as John 3:16.';
                    field.select();
                    field.focus();
                    return;
                }
                labels.push(match.label);
            }
            try {
                localStorage.setItem('nimbleBibleShortcuts', JSON.stringify(labels));
            } catch {
                error.hidden = false;
                error.textContent = 'Couldn’t save shortcuts on this device.';
                return;
            }
            this.shortcuts = labels;
            this.renderShortcuts();
            dialog.close();
        });
    },

    renderDailyVerse() {
        const today = new Date();
        const day = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) / 86400000;
        const label = dailyReferences[day % dailyReferences.length];
        if (this.daily?.label === label) return;
        const { range, verse } = this.passageSearchMatch(label);
        const text = verse.text.replace(/\s+/g, ' ').trim();
        this.daily = { range, label, text };
        const quote = document.getElementById('daily-verse');
        quote.textContent = `“${text}”`;
        quote.classList.toggle('long', text.length > 65);
        document.getElementById('daily-ref').textContent = label;
        this.updateDailyBookmark();
    },

    updateDailyBookmark() {
        if (!this.daily) return;
        const saved = this.collectionVerseIndex.has(this.collectionVerseKey(this.daily.range.start));
        document.getElementById('daily-save').setAttribute('aria-pressed', String(saved));
    },

    openHomeReference(label) {
        const { testament, book, chapter, verse, range } = this.passageSearchMatch(label);
        this.state.testament = testament;
        this.state.book = book;
        this.openVerseView(chapter, verse.number, false, false, range && { range });
    },

    passageButton(label, icon, description, scrollPosition = 0) {
        const button = document.createElement('button');
        button.className = 'shortcut';
        button.classList.toggle('long-ref', label.length > 13);
        button.innerHTML = medallion(icon) + '<span><strong></strong><small></small></span>';
        button.querySelector('strong').textContent = label;
        button.querySelector('small').textContent = description;
        button.addEventListener('click', () => {
            this.openHomeReference(label);
            if (scrollPosition > 0) {
                this.els.verseContent.scrollTop = scrollPosition;
                this.saveCurrentTabState();
            }
        });
        return button;
    },

    renderShortcuts() {
        document.getElementById('shortcut-list').replaceChildren(...this.shortcuts.map((ref, i) =>
            this.passageButton(ref, icons[i], descriptions[ref] || (ref.includes(':') ? 'Read passage' : 'Read chapter'))));
    },

    rememberChapter() {
        if (!this.recent) return;
        const { book, chapter } = this.state;
        const ref = `${book.name} ${chapter.number}`;
        if (this.recent[0] === ref) return;
        this.recent = [ref, ...this.recent.filter(item => item !== ref)].slice(0, 4);
        try { localStorage.setItem('nimbleBibleRecent', JSON.stringify(this.recent)); }
        catch { /* Keep this session's history in memory. */ }
    },

    renderRecent() {
        const section = document.getElementById('recent-section');
        if (!section || !this.recent) return;
        section.hidden = !this.recent.length;
        const tab = this.state.tabs.find(item => item.id === this.state.activeTabId);
        const history = tab?.navigationHistory || [];
        document.getElementById('recent-list').replaceChildren(...this.recent.map(ref => {
            // Only resume within this tab, and never apply a multi-chapter offset to one chapter.
            let position = 0;
            for (let i = history.length - 1; i >= 0; i--) {
                const entry = history[i];
                if (entry.view !== 'verseView' || entry.bookName + ' ' + entry.chapterNumber !== ref) continue;
                const end = entry.range?.end;
                if (!end || (end.bookName === entry.bookName && end.chapterNumber === entry.chapterNumber)) {
                    position = entry.scrollPosition;
                }
                break;
            }
            const button = this.passageButton(ref, 'history', position > 0 ? 'Resume reading' : 'Read chapter', position);
            button.insertAdjacentHTML('beforeend', '<svg class="icon" aria-hidden="true"><use href="#i-arrow-right"/></svg>');
            return button;
        }));
    }
};
