// Restore only the app's own data. A backup never supplies storage keys.
function writeBackup(entries) {
    const previous = [];
    try {
        for (const [key, value] of entries) {
            const old = localStorage.getItem(key);
            localStorage.setItem(key, value);
            previous.push([key, old]);
        }
    } catch (error) {
        // Unwind in reverse order so the previous values fit even after a quota error.
        for (const [key, old] of previous.reverse()) {
            if (old === null) localStorage.removeItem(key);
            else localStorage.setItem(key, old);
        }
        throw error;
    }
}

function uniqueIds(items) {
    return new Set(items.map(item => item.id)).size === items.length;
}

globalThis.AppBackup = {
    createBackup() {
        this.saveCurrentTabState();
        const { tabs, activeTabId, nextTabId, collections, collectionSettings } = this.state;
        return {
            app: 'NimbleBible',
            version: 1,
            exportedAt: new Date().toISOString(),
            theme: document.documentElement.dataset.theme,
            settings: collectionSettings,
            collections,
            shortcuts: this.shortcuts,
            recent: this.recent,
            reading: { tabs, activeTabId, nextTabId }
        };
    },

    validateBackup(data) {
        const check = condition => {
            if (!condition) throw new Error('Invalid NimbleBible backup');
        };
        check(data?.app === 'NimbleBible' && data.version === 1);
        const { settings, collections, shortcuts, recent, reading } = data;
        check(['light', 'dark'].includes(data.theme));
        check(typeof settings?.showMarkers === 'boolean' &&
            (settings.omitVerseNumbers === undefined || typeof settings.omitVerseNumbers === 'boolean') &&
            ['small', 'standard', 'large'].includes(settings.textSize) &&
            (settings.readingVoice === undefined || globalThis.AudioManager.hasVoice(settings.readingVoice)) &&
            [undefined, 'serif', 'sans'].includes(settings.textFont));

        const reference = label => typeof label === 'string' && this.parsePassageReference(label);
        check(Array.isArray(shortcuts) && shortcuts.length === 4 && shortcuts.every(reference));
        check(Array.isArray(recent) && recent.length <= 4 && recent.every(reference));

        const validPoint = point => point && point.testament === this.getTestamentForBook(point.bookName) &&
            this.isValidPassageRef(point);
        const validRange = range => validPoint(range?.start) && validPoint(range?.end) &&
            this.comparePassageRefs(range.start, range.end) <= 0;
        const validId = id => typeof id === 'string' && id.length > 0;
        check(Array.isArray(collections) && uniqueIds(collections));
        for (const collection of collections) {
            check(validId(collection.id) && typeof collection.name === 'string' &&
                collection.name.trim() && collection.name.length <= 80);
            check(Array.isArray(collection.passages) && uniqueIds(collection.passages));
            check(collection.passages.every(item => validId(item.id) && validRange(item)));
        }

        const validEntry = entry => {
            if (entry.scrollPosition != null && !Number.isFinite(entry.scrollPosition)) return false;
            if (entry.range != null && (entry.view !== 'verseView' || !validRange(entry.range) ||
                !this.isSamePassagePoint(entry, entry.range.start))) return false;
            if (entry.view === 'homeView') return !entry.testament && !entry.bookName && !entry.chapterNumber;
            if (entry.view === 'bookView') {
                return !entry.bookName && !entry.chapterNumber &&
                    ['Old Testament', 'New Testament', 'All books'].includes(entry.testament);
            }
            if (entry.testament !== this.getTestamentForBook(entry.bookName)) return false;
            if (entry.view === 'chapterView') return !!DataManager.getBook(entry.bookName);
            if (entry.view === 'verseListView') return !!DataManager.getChapter(entry.bookName, entry.chapterNumber);
            return entry.view === 'verseView' && this.isValidPassageRef(entry);
        };
        check(Array.isArray(reading?.tabs) && reading.tabs.length && uniqueIds(reading.tabs));
        check(reading.tabs.some(tab => tab.id === reading.activeTabId));
        check(Number.isSafeInteger(reading.nextTabId));
        for (const tab of reading.tabs) {
            check(Number.isSafeInteger(tab.id) && tab.id > 0 && tab.id < reading.nextTabId);
            if (tab.view != null) check(validEntry(tab));
            // Batch-opened passages get their navigation history on first visit.
            const { navigationHistory, navigationIndex } = tab.navigationHistory == null
                ? this.ensureTabNavigation({ ...tab }) : tab;
            check(Array.isArray(navigationHistory) && Number.isInteger(navigationIndex) &&
                navigationIndex >= 0 && navigationIndex < navigationHistory.length);
            check(navigationHistory.every(validEntry));
            const current = navigationHistory[navigationIndex];
            check(tab.testament === current.testament && tab.bookName === current.bookName &&
                tab.chapterNumber === current.chapterNumber);
        }
    },

    restoreBackup(data) {
        this.validateBackup(data);
        const { collections, settings, shortcuts, recent, theme } = data;
        const { tabs, activeTabId, nextTabId } = data.reading;
        writeBackup([
            [this.storageKey, JSON.stringify({ tabs, activeTabId, nextTabId })],
            [this.collectionStorageKey, JSON.stringify({ version: 1, collections, settings })],
            ['nimbleBibleShortcuts', JSON.stringify(shortcuts)],
            ['nimbleBibleRecent', JSON.stringify(recent)],
            ['nimbleBibleTheme', theme]
        ]);

        // Replace the live state too, so a pagehide save can't overwrite the restored tabs.
        this.stopAudio();
        Object.assign(this.state, { tabs, activeTabId, nextTabId, collections, collectionSettings: settings });
        this.shortcuts = shortcuts;
        this.recent = recent;
        this.setTheme(theme);
        this.rebuildCollectionIndex();
        this.applyCollectionSettings(false);
        this.renderShortcuts();
        this.updateDailyBookmark();
        this.switchTab(activeTabId, true);
        this.renderRecent();
    },

    renderBackupSettings(content) {
        const section = this.collectionElement('section', 'backup-settings');
        section.innerHTML = `
            <h3>Backup and restore</h3>
            <p class="collection-muted">Save your collections, tabs, reading history, shortcuts and settings in a JSON file.</p>
            <div class="backup-actions">
                <button class="primary-btn" id="export-data">${this.collectionIcon('download')}Export data</button>
                <button class="text-btn" id="import-data">${this.collectionIcon('upload')}Import data</button>
                <input type="file" accept=".json,application/json" hidden>
            </div>
            <p role="alert" hidden></p>
            <div class="backup-confirm" role="group" aria-labelledby="backup-question" aria-describedby="backup-summary" hidden>
                <strong id="backup-question">Replace your data on this device?</strong>
                <p id="backup-summary"></p>
                <p>Export your current data first if you want to keep a copy.</p>
                <div class="backup-actions">
                    <button class="text-btn">Cancel</button>
                    <button class="primary-btn">Replace data</button>
                </div>
            </div>`;
        content.appendChild(section);
        const input = section.querySelector('input');
        const choose = section.querySelector('#import-data');
        const error = section.querySelector('[role="alert"]');
        const confirm = section.querySelector('.backup-confirm');
        const [cancel, replace] = confirm.querySelectorAll('button');
        let pending;

        const showError = message => {
            error.textContent = message;
            error.hidden = false;
            error.scrollIntoView({ block: 'nearest' });
        };
        section.querySelector('#export-data').addEventListener('click', () => {
            error.hidden = true;
            try {
                const data = this.createBackup();
                const file = new Blob([JSON.stringify(data)], { type: 'application/json' });
                const link = document.createElement('a');
                link.href = URL.createObjectURL(file);
                link.download = 'NimbleBible-' + data.exportedAt.slice(0, 10) + '.json';
                link.click();
                setTimeout(() => URL.revokeObjectURL(link.href), 30000);
            } catch {
                showError('Couldn’t download the backup. Check that downloads are allowed.');
            }
        });

        choose.addEventListener('click', () => input.click());
        input.addEventListener('change', async () => {
            const file = input.files[0];
            if (!file) return;
            input.value = '';
            pending = null;
            error.hidden = confirm.hidden = true;
            choose.disabled = true;
            try {
                const data = JSON.parse(await file.text());
                this.validateBackup(data);
                if (!section.isConnected || !this.els.libraryDialog.open) return;
                pending = data;
                const count = (items, label) => items.length + ' ' + label + (items.length === 1 ? '' : 's');
                confirm.querySelector('#backup-summary').textContent = file.name + ' contains ' +
                    count(data.reading.tabs, 'tab') + ' and ' + count(data.collections, 'collection') +
                    ', along with reading history, shortcuts and settings.';
                confirm.hidden = false;
                cancel.focus({ preventScroll: true });
                confirm.scrollIntoView({ block: 'nearest' });
            } catch {
                showError('Choose a valid NimbleBible backup (.json). Your data hasn’t changed.');
            } finally {
                choose.disabled = false;
            }
        });
        cancel.addEventListener('click', () => {
            pending = null;
            error.hidden = confirm.hidden = true;
            choose.focus();
        });
        replace.addEventListener('click', () => {
            if (!pending) return;
            try {
                this.restoreBackup(pending);
                pending = null;
                this.els.libraryDialog.close();
                this.collectionStatus('Backup restored');
            } catch {
                showError('Couldn’t restore the backup. Check that this device has space and allows local storage.');
            }
        });
    }
};
