globalThis.AppCollections = {
    collectionStorageKey: 'nimbleBibleCollections',

    collectionIcon(name) {
        return `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
    },

    collectionElement(tag, className = '', text = '') {
        const element = document.createElement(tag);
        element.className = className;
        element.textContent = text;
        return element;
    },

    collectionDialog(id, title) {
        const dialog = this.collectionElement('dialog', 'collection-dialog');
        dialog.id = id;
        dialog.setAttribute('aria-labelledby', `${id}-title`);
        dialog.innerHTML = `
            <div class="library-shell">
                <header class="library-heading">
                    <button class="collection-icon-button collection-back" aria-label="Back to collections" hidden>${this.collectionIcon('arrow-left')}</button>
                    <h2 id="${id}-title" tabindex="-1"></h2>
                    <button class="collection-icon-button panel-close" aria-label="Close">${this.collectionIcon('x')}</button>
                </header>
                <p class="collection-message" data-collection-message role="alert" hidden></p>
                <div class="library-content"></div>
            </div>`;
        dialog.querySelector('h2').textContent = title;
        dialog.querySelector('.panel-close').addEventListener('click', () => dialog.close());
        dialog.querySelector('.collection-back').addEventListener('click', () => {
            if (dialog.dataset.page !== 'voices') return this.openLibrary('collections');
            this.openLibrary('settings');
            dialog.querySelector('.voice-picker-open').focus();
        });
        dialog.addEventListener('click', event => {
            if (event.target === dialog) dialog.close();
        });
        this.els.app.appendChild(dialog);
        return dialog;
    },

    createLibraryDrawer() {
        const dialog = this.collectionDialog('library-dialog', 'NimbleBible');
        dialog.querySelector('.panel-close').insertAdjacentHTML('beforebegin', `
            <button class="collection-icon-button" id="toolbar-toggle-btn" aria-label="Show reading tools" aria-expanded="false" aria-controls="audio-toolbar">
                ${this.collectionIcon('headphones')}
            </button>`);
        dialog.querySelector('.library-heading').insertAdjacentHTML('afterend', `
            <nav class="library-nav" aria-label="Main menu">
                <button data-library-page="collections">${this.collectionIcon('bookmark')}Collections</button>
                <button data-library-page="settings">${this.collectionIcon('settings')}Settings</button>
            </nav>`);
        dialog.querySelector('.library-shell').insertAdjacentHTML('beforeend', `
            <nav class="library-actions" aria-label="Passage navigation">
                <button data-home>${this.collectionIcon('home')}Home</button>
                <button class="back-btn">${this.collectionIcon('arrow-left')}Back</button>
                <button class="forward-btn">${this.collectionIcon('arrow-right')}Forward</button>
                <button id="choose-verse" aria-label="Choose verse">${this.collectionIcon('book')}Verse</button>
                <button id="enter-focus" aria-label="Focus mode">${this.collectionIcon('expand')}Focus</button>
            </nav>`);

        dialog.querySelectorAll('[data-library-page]').forEach(button => {
            button.addEventListener('click', () => this.openLibrary(button.dataset.libraryPage));
        });
        // Dismiss before navigating so the dialog returns focus to the original view.
        dialog.querySelector('.library-actions').addEventListener('click', event => {
            if (event.target.closest('button:enabled')) dialog.close();
        }, true);
        dialog.addEventListener('close', () => {
            if (dialog.open) return;
            globalThis.AudioManager?.stopPreview();
            document.querySelectorAll('[aria-controls="library-dialog"]').forEach(button => {
                button.setAttribute('aria-expanded', 'false');
            });
        });
        return dialog;
    },

    initCollections() {
        this.loadCollections();
        this.els.libraryDialog = this.createLibraryDrawer();
        this.els.toolbarToggleBtn = this.els.libraryDialog.querySelector('#toolbar-toggle-btn');
        this.els.saveCollectionDialog = this.collectionDialog('save-collection-dialog', 'Save to collection');
        const status = this.collectionElement('div', 'collection-status');
        status.id = 'collection-status';
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');
        this.els.app.appendChild(status);
        // Clear a previous toast before handling the next control, including keyboard clicks.
        this.els.app.addEventListener('click', () => status.classList.remove('visible'), true);
        this.applyCollectionSettings();
    },

    loadCollections() {
        this.state.collections = [];
        this.state.collectionSettings = { showMarkers: true, textSize: 'standard' };
        try {
            const saved = JSON.parse(localStorage.getItem(this.collectionStorageKey) || 'null');
            if (saved?.version === 1 && Array.isArray(saved.collections)) {
                this.state.collections = saved.collections.filter(collection =>
                    typeof collection?.id === 'string' && typeof collection.name === 'string' &&
                    collection.name.trim() && Array.isArray(collection.passages)
                ).map(collection => ({
                    id: collection.id,
                    name: collection.name.trim().slice(0, 80),
                    passages: collection.passages.filter(passage =>
                        typeof passage?.id === 'string' && this.validCollectionRange(passage)
                    ).map(passage => ({ id: passage.id, ...this.normalizePassageRange(passage.start, passage.end) }))
                }));
                this.state.collectionSettings = {
                    showMarkers: saved.settings?.showMarkers !== false,
                    textSize: ['small', 'standard', 'large'].includes(saved.settings?.textSize) ? saved.settings.textSize : 'standard'
                };
                if (saved.settings?.omitVerseNumbers === false) this.state.collectionSettings.omitVerseNumbers = false;
                if (globalThis.AudioManager?.hasVoice(saved.settings?.readingVoice)) {
                    this.state.collectionSettings.readingVoice = saved.settings.readingVoice;
                }
                if (saved.settings?.textFont === 'sans') this.state.collectionSettings.textFont = 'sans';
            }
        } catch (error) {
            console.error('Could not load collections:', error);
        }
        this.rebuildCollectionIndex();
    },

    validCollectionRange(range) {
        return !!range?.start && !!range?.end && this.isValidPassageRef(range.start) && this.isValidPassageRef(range.end);
    },

    commitCollections(collections, settings = this.state.collectionSettings) {
        try {
            localStorage.setItem(this.collectionStorageKey, JSON.stringify({ version: 1, collections, settings }));
        } catch (error) {
            this.collectionError('Couldn’t save your changes. Your device storage may be full.');
            return false;
        }
        const collectionsChanged = collections !== this.state.collections;
        const markersChanged = settings.showMarkers !== this.state.collectionSettings.showMarkers;
        this.state.collections = collections;
        this.state.collectionSettings = settings;
        if (collectionsChanged) this.rebuildCollectionIndex();
        this.applyCollectionSettings(collectionsChanged || markersChanged);
        if (collectionsChanged) this.updateDailyBookmark?.();
        return true;
    },

    collectionError(message) {
        const element = document.querySelector('dialog[open] [data-collection-message]');
        if (element) {
            element.textContent = message;
            element.hidden = false;
        } else this.collectionStatus(message);
    },

    collectionStatus(message) {
        const status = document.getElementById('collection-status');
        if (!status) return;
        clearTimeout(this.collectionStatusTimer);
        status.textContent = message;
        status.classList.add('visible');
        this.collectionStatusTimer = setTimeout(() => status.classList.remove('visible'), 3000);
    },

    collectionId() {
        // Mobile browsers can lack randomUUID when the app is served over a local network.
        return crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join('-');
    },

    createCollection(name, range = null) {
        name = name.trim();
        if (!name || name.length > 80) {
            this.collectionError('Enter a collection name between 1 and 80 characters.');
            return null;
        }
        if (this.state.collections.some(collection => collection.name.toLowerCase() === name.toLowerCase())) {
            this.collectionError('A collection with that name already exists.');
            return null;
        }
        if (range && !this.validCollectionRange(range)) return null;
        const collection = { id: this.collectionId(), name, passages: [] };
        if (range) collection.passages.push({ id: this.collectionId(), ...this.normalizePassageRange(range.start, range.end) });
        return this.commitCollections([...this.state.collections, collection]) ? collection : null;
    },

    addPassageToCollection(collectionId, range) {
        const collection = this.state.collections.find(item => item.id === collectionId);
        if (!collection || !this.validCollectionRange(range)) return false;
        const normalized = this.normalizePassageRange(range.start, range.end);
        if (this.collectionHasPassage(collection, normalized)) return true;
        const passage = { id: this.collectionId(), ...normalized };
        return this.commitCollections(this.state.collections.map(item => item.id === collectionId
            ? { ...item, passages: [...item.passages, passage] } : item));
    },

    collectionHasPassage(collection, range) {
        return collection.passages.some(passage => this.isSamePassagePoint(passage.start, range.start) &&
            this.isSamePassagePoint(passage.end, range.end));
    },

    collectionVerseKey(ref) {
        return `${ref.bookName}:${ref.chapterNumber}:${ref.verseNumber}`;
    },

    rebuildCollectionIndex() {
        this.collectionVerseIndex = new Map();
        for (const collection of this.state.collections) {
            for (const passage of collection.passages) {
                for (const segment of this.getPassageSegments(passage)) {
                    for (const verse of segment.verses) {
                        const key = this.collectionVerseKey({ bookName: segment.book.name, chapterNumber: segment.chapter.number, verseNumber: verse.number });
                        if (!this.collectionVerseIndex.has(key)) this.collectionVerseIndex.set(key, new Set());
                        this.collectionVerseIndex.get(key).add(collection.id);
                    }
                }
            }
        }
    },

    verseElementRef(element) {
        return {
            testament: element.dataset.testament || this.state.testament,
            bookName: element.dataset.bookName || this.state.book?.name,
            chapterNumber: Number(element.dataset.chapterNumber || this.state.chapter?.number),
            verseNumber: Number(element.dataset.verseNumber)
        };
    },

    getCollectionSaveRange() {
        if (this.state.currentView !== 'verseView' || !this.els.verseContent) return null;
        let verses = Array.from(this.els.verseContent.querySelectorAll('.verse.selected, .verse.range-selected'));
        if (!verses.length) verses = Array.from(this.els.verseContent.querySelectorAll('.verse.passage-selected, .verse.nimble-target, .verse.nimble-target-visited'));
        if (!verses.length) return null;
        return this.normalizePassageRange(this.verseElementRef(verses[0]), this.verseElementRef(verses[verses.length - 1]));
    },

    updateCollectionSaveButton() {
        const button = this.els.saveCollectionBtn;
        if (!button) return;
        const range = this.getCollectionSaveRange();
        const memberships = range && this.collectionVerseIndex?.get(this.collectionVerseKey(range.start));
        const bookmarked = !!memberships?.size && (this.isSamePassagePoint(range.start, range.end) ||
            this.state.collections.some(collection => memberships.has(collection.id) &&
                collection.passages.some(passage => this.comparePassageRefs(passage.start, range.start) <= 0 &&
                    this.comparePassageRefs(passage.end, range.end) >= 0)));
        button.disabled = !range;
        button.classList.toggle('bookmarked', bookmarked);
        button.setAttribute('aria-pressed', String(bookmarked));
        button.setAttribute('aria-label', bookmarked ? 'Passage bookmarked. Save to collection' : 'Save passage to collection');
    },

    updateVerseCollectionMarker(element) {
        element.querySelector('.verse-collection-marker')?.remove();
        element.classList.remove('has-collection');
        if (this.state.collectionSettings?.showMarkers === false) return;
        const ref = this.verseElementRef(element);
        const ids = this.collectionVerseIndex?.get(this.collectionVerseKey(ref));
        if (!ids?.size) return;
        const names = this.state.collections.filter(collection => ids.has(collection.id)).map(collection => collection.name);
        const marker = this.collectionElement('button', 'verse-collection-marker');
        marker.type = 'button';
        marker.innerHTML = this.collectionIcon('bookmark');
        marker.title = `In ${names.join(', ')}`;
        marker.setAttribute('aria-label', `Saved in ${names.join(', ')}. View collections`);
        for (const type of ['touchstart', 'touchend', 'mousedown', 'mouseup']) {
            marker.addEventListener(type, event => event.stopPropagation());
        }
        marker.addEventListener('click', event => {
            event.stopPropagation();
            this.openLibrary('memberships', ref);
        });
        element.classList.add('has-collection');
        element.appendChild(marker);
    },

    applyCollectionSettings(refreshMarkers = true) {
        const settings = this.state.collectionSettings || { showMarkers: true, textSize: 'standard' };
        document.documentElement.style.setProperty('--reading-font-size', { small: '1rem', standard: '1.1rem', large: '1.3rem' }[settings.textSize]);
        document.documentElement.style.setProperty('--reading-font-family', settings.textFont === 'sans' ? 'var(--sans)' : 'var(--serif)');
        globalThis.AudioManager?.setVoice(settings.readingVoice);
        if (!refreshMarkers) return;
        this.els.verseContent?.querySelectorAll('.verse').forEach(element => this.updateVerseCollectionMarker(element));
        this.updateCollectionSaveButton();
    },

    formatCollectionRange(range) {
        const { start, end } = range;
        const first = `${start.bookName} ${start.chapterNumber}:${start.verseNumber}`;
        if (this.isSamePassagePoint(start, end)) return first;
        const last = start.bookName !== end.bookName ? `${end.bookName} ${end.chapterNumber}:${end.verseNumber}`
            : start.chapterNumber !== end.chapterNumber ? `${end.chapterNumber}:${end.verseNumber}` : end.verseNumber;
        return `${first}–${last}`;
    },

    collectionCreateForm(onCreate, saveRange = null) {
        const form = this.collectionElement('form', 'collection-create-form');
        const label = this.collectionElement('label', '', 'New collection');
        const input = this.collectionElement('input');
        input.name = 'collectionName';
        input.required = true;
        input.maxLength = 80;
        input.placeholder = 'e.g. Hope';
        input.autocomplete = 'off';
        label.appendChild(input);
        const button = this.collectionElement('button', 'collection-primary', saveRange ? 'Create & save' : 'Create');
        button.type = 'submit';
        form.append(label, button);
        input.addEventListener('input', () => {
            form.closest('dialog').querySelector('[data-collection-message]').hidden = true;
        });
        form.addEventListener('submit', event => {
            event.preventDefault();
            const collection = this.createCollection(input.value, saveRange);
            if (collection) onCreate(collection);
        });
        return form;
    },

    openLibrary(page = 'collections', context = null) {
        const dialog = this.els.libraryDialog;
        const title = dialog.querySelector('h2');
        const content = dialog.querySelector('.library-content');
        const collection = page === 'detail' && this.state.collections.find(item => item.id === context);
        if (page === 'detail' && !collection) return this.openLibrary('collections');

        dialog.querySelector('[data-collection-message]').hidden = true;
        globalThis.AudioManager?.stopPreview();
        dialog.dataset.page = page;
        const back = dialog.querySelector('.collection-back');
        back.hidden = !['detail', 'memberships', 'voices'].includes(page);
        back.setAttribute('aria-label', page === 'voices' ? 'Back to settings' : 'Back to collections');
        title.textContent = page === 'voices' ? 'Reading voice'
            : collection?.name || (page === 'memberships' ? 'Saved in' : 'NimbleBible');
        const activePage = page === 'settings' || page === 'voices' ? 'settings' : 'collections';
        dialog.querySelectorAll('[data-library-page]').forEach(button => {
            if (button.dataset.libraryPage === activePage) button.setAttribute('aria-current', 'page');
            else button.removeAttribute('aria-current');
        });
        content.replaceChildren();
        if (page === 'settings') this.renderReadingSettings(content);
        else if (page === 'voices') this.renderVoicePicker(content);
        else if (collection) this.renderCollectionDetail(content, collection);
        else this.renderCollectionList(content, context);
        if (!dialog.open) dialog.showModal();
        else if (!document.activeElement?.matches('[data-library-page]')) title.focus();
        content.scrollTop = 0;
        if (page === 'voices') content.querySelector('input:checked')?.scrollIntoView?.({ block: 'nearest' });
    },

    renderReadingSettings(content) {
        content.innerHTML = `
            <form class="reading-settings">
                <fieldset>
                    <legend>Appearance</legend>
                    <div class="reading-options">
                        <label><input type="radio" name="theme" value="light">${this.collectionIcon('sun')}Light</label>
                        <label><input type="radio" name="theme" value="dark">${this.collectionIcon('moon')}Dark</label>
                    </div>
                </fieldset>
                <fieldset>
                    <legend>Reading font</legend>
                    <div class="reading-options">
                        <label><input type="radio" name="textFont" value="serif"><span>Serif</span></label>
                        <label><input type="radio" name="textFont" value="sans">Sans serif</label>
                    </div>
                </fieldset>
                <label class="collection-setting">Reading text size
                    <select name="textSize">
                        <option value="small">Small</option>
                        <option value="standard">Standard</option>
                        <option value="large">Large</option>
                    </select>
                </label>
                <p class="reading-sample"></p>
                <button type="button" class="collection-setting voice-picker-open" aria-describedby="voice-note">
                    Reading voice <span></span>${this.collectionIcon('chevron-right')}
                </button>
                <p class="collection-muted" id="voice-note">First play downloads about 70 MB. Each voice is saved for offline use after you play it.</p>
                <label class="collection-setting">Show saved verse markers
                    <input type="checkbox" name="showMarkers" role="switch">
                </label>
                <label class="collection-setting">Omit verse numbers when copying
                    <input type="checkbox" name="omitVerseNumbers" role="switch" aria-describedby="copy-note">
                </label>
                <p class="collection-muted" id="copy-note">The passage reference is always included.</p>
                <p class="collection-muted">Tap a verse to select it, or hold and drag across several verses. Then choose Play, Save or Copy.</p>
            </form>`;
        const form = content.querySelector('form');
        form.querySelector('.reading-sample').textContent = DataManager.getChapter('Genesis', 1)?.verses[0]?.text || '';
        const picker = form.querySelector('.voice-picker-open');
        const selected = globalThis.AudioManager?.voiceOptions.find(item => item.name === this.state.collectionSettings.readingVoice);
        picker.querySelector('span').textContent = selected ? `${selected.name} (${selected.accent})` : 'Easton (US)';
        picker.addEventListener('click', () => this.openLibrary('voices'));
        const fields = form.elements;
        const sync = () => {
            fields.theme.value = document.documentElement.dataset.theme || 'light';
            fields.textFont.value = this.state.collectionSettings.textFont || 'serif';
            fields.textSize.value = this.state.collectionSettings.textSize;
            fields.showMarkers.checked = this.state.collectionSettings.showMarkers;
            fields.omitVerseNumbers.checked = this.state.collectionSettings.omitVerseNumbers !== false;
        };
        sync();
        form.addEventListener('change', event => {
            content.closest('dialog').querySelector('[data-collection-message]').hidden = true;
            if (event.target.name === 'theme') {
                this.setTheme(fields.theme.value);
                return;
            }
            const settings = { textSize: fields.textSize.value, showMarkers: fields.showMarkers.checked };
            if (!fields.omitVerseNumbers.checked) settings.omitVerseNumbers = false;
            const voice = this.state.collectionSettings.readingVoice;
            if (voice) settings.readingVoice = voice;
            if (fields.textFont.value === 'sans') settings.textFont = 'sans';
            if (!this.commitCollections(this.state.collections, settings)) sync();
        }, true);
        this.renderBackupSettings(content);
    },

    renderVoicePicker(content) {
        const audio = globalThis.AudioManager;
        const selected = audio.voiceOptions.find(item => item.name === audio.voice);
        const sample = DataManager.getChapter('Genesis', 1).verses[0].text;
        content.innerHTML = `
            <div class="voice-accents" role="group" aria-label="Accent">
                <button data-accent="US">American</button>
                <button data-accent="UK">British</button>
            </div>
            <div class="voice-list" role="radiogroup" aria-label="Reading voice"></div>`;
        const list = content.querySelector('.voice-list');
        const accents = content.querySelectorAll('[data-accent]');
        const showAccent = accent => {
            audio.stopPreview();
            for (const button of accents) {
                button.setAttribute('aria-pressed', String(button.dataset.accent === accent));
            }
            for (const group of list.children) group.hidden = group.dataset.region !== accent;
            content.scrollTop = 0;
        };
        for (const button of accents) button.addEventListener('click', () => showAccent(button.dataset.accent));

        for (const region of ['US', 'UK']) {
            for (const gender of ['Male', 'Female']) {
                const group = this.collectionElement('section', 'voice-group');
                group.dataset.region = region;
                group.appendChild(this.collectionElement('h3', '', gender));
                for (const voice of audio.voiceOptions) {
                    if (voice.accent !== region || voice.gender !== gender) continue;
                    const row = this.collectionElement('div', 'voice-row');
                    row.innerHTML = `
                        <label><input type="radio" name="readingVoice" value="${voice.name}">${voice.name}</label>
                        <small role="status"></small>
                        <button class="voice-preview" aria-label="Preview ${voice.name}">
                            ${this.collectionIcon('play')}${this.collectionIcon('stop')}
                        </button>`;
                    const input = row.querySelector('input');
                    input.checked = voice.name === selected.name;
                    input.addEventListener('change', () => {
                        const settings = { ...this.state.collectionSettings, readingVoice: voice.name };
                        if (voice.name === 'Easton') delete settings.readingVoice;
                        if (!this.commitCollections(this.state.collections, settings)) {
                            list.querySelector('input[value="' + audio.voice + '"]').checked = true;
                        }
                    });
                    const button = row.querySelector('button');
                    const update = status => {
                        const active = status !== null;
                        button.classList.toggle('active', active);
                        button.setAttribute('aria-label', (active ? 'Stop preview of ' : 'Preview ') + voice.name);
                        row.querySelector('small').textContent = active ? status || 'Playing' : '';
                    };
                    button.addEventListener('click', () => {
                        content.closest('dialog').querySelector('[data-collection-message]').hidden = true;
                        audio.previewVoice(voice.name, sample, update, message => this.collectionError(message));
                    });
                    group.appendChild(row);
                }
                list.appendChild(group);
            }
        }
        showAccent(selected.accent);
    },

    collectionRow(collection, onClick, saving = false, saved = false) {
        const row = this.collectionElement('button', 'collection-row');
        row.innerHTML = `
            <span class="collection-icon">${this.collectionIcon('bookmark')}</span>
            <span><strong></strong><small class="collection-muted"></small></span>
            ${this.collectionIcon(saved ? 'check' : saving ? 'plus' : 'chevron-right')}`;
        const count = collection.passages.length;
        row.querySelector('strong').textContent = collection.name;
        row.querySelector('small').textContent = saved ? 'Already saved' : `${count} ${count === 1 ? 'passage' : 'passages'}`;
        row.disabled = saved;
        row.addEventListener('click', onClick);
        return row;
    },

    renderCollectionList(content, ref) {
        let collections = this.state.collections;
        if (ref) {
            const memberships = this.collectionVerseIndex.get(this.collectionVerseKey(ref));
            collections = collections.filter(collection => memberships?.has(collection.id));
            content.appendChild(this.collectionElement('p', 'collection-reference', this.formatCollectionRange({ start: ref, end: ref })));
        } else {
            const range = this.getCollectionSaveRange();
            if (range) {
                const save = this.collectionElement('button', 'collection-secondary', `Save ${this.formatCollectionRange(range)}`);
                save.addEventListener('click', () => this.openSaveCollection());
                content.appendChild(save);
            }
            if (!collections.length && !range) {
                content.appendChild(this.collectionElement('p', 'collection-muted', 'Select a verse while reading and choose Save to add it to a collection.'));
            }
            content.appendChild(this.collectionCreateForm(collection => this.openLibrary('detail', collection.id)));
        }
        for (const collection of collections) {
            content.appendChild(this.collectionRow(collection, () => this.openLibrary('detail', collection.id)));
        }
    },

    collectionPreview({ start, end }) {
        // Only a short excerpt of the first chapter is visible, even for long ranges.
        const { verses } = DataManager.getChapter(start.bookName, start.chapterNumber);
        const continues = end.bookName !== start.bookName || end.chapterNumber !== start.chapterNumber;
        let excerpt = '';
        for (const verse of verses) {
            if (verse.number < start.verseNumber) continue;
            if (!continues && verse.number > end.verseNumber) break;
            excerpt += (excerpt ? ' ' : '') + verse.text;
            if (excerpt.length > 180) return excerpt.slice(0, 180) + '…';
        }
        return excerpt + (continues ? '…' : '');
    },

    renderCollectionDetail(content, collection) {
        const openAll = this.collectionElement('button', 'collection-secondary', 'Open all passages in tabs');
        openAll.disabled = !collection.passages.length;
        openAll.addEventListener('click', () => this.openAllCollectionPassages(collection.id));
        content.appendChild(openAll);
        if (!collection.passages.length) {
            content.appendChild(this.collectionElement('p', 'collection-muted', 'No passages yet. Select a verse while reading and choose Save to add it to this collection.'));
        }
        for (const passage of collection.passages) {
            const row = this.collectionElement('div', 'collection-passage');
            const open = this.collectionElement('button', 'collection-passage-open');
            const label = this.formatCollectionRange(passage);
            const preview = this.collectionPreview(passage);
            open.append(this.collectionElement('strong', '', label),
                this.collectionElement('span', 'collection-preview', preview));
            open.addEventListener('click', () => this.openCollectedPassage(passage));

            const remove = this.collectionElement('button', 'collection-icon-button');
            remove.innerHTML = this.collectionIcon('trash');
            remove.title = 'Remove passage';
            remove.setAttribute('aria-label', `Remove ${label} from ${collection.name}`);
            remove.addEventListener('click', () => {
                const remaining = collection.passages.filter(saved => saved.id !== passage.id);
                const next = this.state.collections.map(item => item.id === collection.id ? { ...item, passages: remaining } : item);
                if (!this.commitCollections(next)) return;

                this.openLibrary('detail', collection.id);
                const notice = this.collectionElement('div', 'collection-undo', `Removed ${label}`);
                const undo = this.collectionElement('button', '', 'Undo');
                undo.addEventListener('click', () => {
                    const restored = this.state.collections.map(item => item.id === collection.id ? collection : item);
                    if (this.commitCollections(restored)) this.openLibrary('detail', collection.id);
                });
                notice.appendChild(undo);
                content.prepend(notice);
                undo.focus();
            });
            row.append(open, remove);
            content.appendChild(row);
        }
        const removeCollection = this.collectionElement('button', 'collection-delete', 'Delete collection');
        removeCollection.addEventListener('click', () => {
            if (!removeCollection.dataset.confirmed) {
                removeCollection.dataset.confirmed = 'true';
                removeCollection.textContent = 'Confirm deletion';
                const cancel = this.collectionElement('button', 'collection-cancel', 'Cancel');
                cancel.addEventListener('click', () => this.openLibrary('detail', collection.id));
                removeCollection.after(cancel);
                cancel.focus();
                return;
            }
            if (this.commitCollections(this.state.collections.filter(item => item.id !== collection.id))) this.openLibrary('collections');
        });
        content.appendChild(removeCollection);
    },

    openSaveCollection(range = this.getCollectionSaveRange()) {
        if (!range) return;
        this.els.libraryDialog?.close();
        const dialog = this.els.saveCollectionDialog;
        dialog.querySelector('[data-collection-message]').hidden = true;
        const content = dialog.querySelector('.library-content');
        content.replaceChildren(this.collectionElement('p', 'collection-reference', this.formatCollectionRange(range)),
            this.collectionElement('p', 'collection-preview', this.collectionPreview(range)));
        const finish = collection => {
            dialog.close();
            this.collectionStatus(`Saved to ${collection.name}`);
        };
        for (const collection of this.state.collections) {
            content.appendChild(this.collectionRow(collection, () => {
                if (this.addPassageToCollection(collection.id, range)) finish(collection);
            }, true, this.collectionHasPassage(collection, range)));
        }
        content.appendChild(this.collectionCreateForm(finish, range));
        if (!dialog.open) dialog.showModal();
        content.scrollTop = 0;
    },

    openCollectedPassage(passage) {
        if (!this.validCollectionRange(passage)) return;
        this.els.libraryDialog.close();
        this.openPassageRangesInTabs([passage]);
        return this.state.activeTabId;
    },

    openAllCollectionPassages(collectionId) {
        const collection = this.state.collections.find(item => item.id === collectionId);
        if (!collection?.passages.length) return 0;
        this.els.libraryDialog.close();
        return this.openPassageRangesInTabs(collection.passages);
    }
};
