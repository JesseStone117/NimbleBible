// Only the model and speaker files are fetched. Scripture stays in the local worker.
const modelBase = 'https://huggingface.co/gradium/phonon-31m-en/resolve/92741c5b07d085ff840e26fea8ce43110b87852f';
const voiceBase = 'https://huggingface.co/gradium/phonon-voices/resolve/6eb682034a8b7ddf8b0cc14664975b93f1bcb403/voices';
const voiceOptions = [
    { name: 'Zoey', id: 'NbpkqMVS3CJeq2j8', accent: 'US', gender: 'Female' },
    { name: 'Juniper', id: 'NIWIOv5vTi5eRMj8', accent: 'US', gender: 'Female' },
    { name: 'Everly', id: 'vjFyp2BcCyTlUmYb', accent: 'US', gender: 'Female' },
    { name: 'Harper', id: '4SZHfMpw-p46Ywgs', accent: 'US', gender: 'Female' },
    { name: 'Hadley', id: 'bXwrkHhURL1VFJdG', accent: 'US', gender: 'Female' },
    { name: 'Delia', id: 'nGzMHMPAWGaJFHOo', accent: 'US', gender: 'Female' },
    { name: 'Marlowe', id: 'Bla6SbVMczYnOhfK', accent: 'US', gender: 'Female' },
    { name: 'Brooklyn', id: 'D6COLz20Hw7uh3UK', accent: 'US', gender: 'Female' },
    { name: 'Easton', id: 'LMDIYE0Oa377Qh6Z', accent: 'US', gender: 'Male' },
    { name: 'Micah', id: '40QrMVgAxFiUnP9f', accent: 'US', gender: 'Male' },
    { name: 'Trevor', id: '0zLApsZfVLLNaEGl', accent: 'US', gender: 'Male' },
    { name: 'Russell', id: '_6Aslh2DxfmnRLmP', accent: 'US', gender: 'Male' },
    { name: 'Preston', id: 'qIxlZ7Ei8KvWlyQH', accent: 'US', gender: 'Male' },
    { name: 'Miles', id: 'd9XCyhjo4JhkHF1d', accent: 'US', gender: 'Male' },
    { name: 'Sterling', id: '6MFfc37kq0sBjBjy', accent: 'US', gender: 'Male' },
    { name: 'Maeve', id: '6PWnV0Nq4wu7RVBT', accent: 'UK', gender: 'Female' },
    { name: 'Freya', id: 'GgfEkEJtxZR7gnpy', accent: 'UK', gender: 'Female' },
    { name: 'Pippa', id: 'uem82D50GRv2Dwma', accent: 'UK', gender: 'Female' },
    { name: 'Elodie-Rose', id: 'y9bQqIDnyxwqK01t', accent: 'UK', gender: 'Female' },
    { name: 'Imogen', id: 'gDT1nz7Ie36ZhL-C', accent: 'UK', gender: 'Female' },
    { name: 'Lottie', id: 'm9MxpY6IUGXtWp76', accent: 'UK', gender: 'Female' },
    { name: 'Bryony', id: 'gfP44RlHwr2kEwk7', accent: 'UK', gender: 'Female' },
    { name: 'Tilly', id: '4rdlkbxRv4m3UQTW', accent: 'UK', gender: 'Female' },
    { name: 'Alfie', id: 'X6NceqF285Gr04gb', accent: 'UK', gender: 'Male' },
    { name: 'Hugh', id: 'YyKcxPG7iIgS3jsK', accent: 'UK', gender: 'Male' },
    { name: 'Edwin', id: 'zUCxzrOrugTSis03', accent: 'UK', gender: 'Male' },
    { name: 'Spencer', id: 'JOW0vchyswkQUMDS', accent: 'UK', gender: 'Male' },
    { name: 'Toby', id: 'dME3IWyZBvmh1n1q', accent: 'UK', gender: 'Male' },
    { name: 'Teddy', id: 'Zn7g6NxLqXlJb7Qi', accent: 'UK', gender: 'Male' },
    { name: 'Reuben', id: 'CF0NgaMwHMMrHZn0', accent: 'UK', gender: 'Male' }
];
const voices = Object.fromEntries(voiceOptions.map(({ name, id }) => [name, voiceBase + '/' + id + '.safetensors']));

const AudioManager = {
    voiceOptions,
    preview: null,
    hasVoice(name) {
        return typeof name === 'string' && Object.hasOwn(voices, name);
    },

    voice: 'Easton',
    isPlaying: false,
    isPaused: false,
    currentVerseIndex: 0,
    verses: [],
    selection: null,
    selectionEnd: null,
    session: null,
    modelPromise: null,
    loading: '',

    onVerseChange: null,
    onProgressUpdate: null,
    onPlayStateChange: null,
    onError: null,

    async loadModel() {
        const { PhononTTS } = await import('phonon-tts');
        return PhononTTS.load({
            lang: 'en',
            device: 'cpu',
            quant: 'q8',
            model: {
                weights: { q8: modelBase + '/model.q8.gguf' },
                config: modelBase + '/config.json',
                tokenizer: modelBase + '/tokenizer.json',
                voices
            },
            // Keep the two original offline voices. Phonon fetches and caches
            // additional speakers on demand, without delaying first playback.
            voices: ['Easton', 'Freya'],
            cache: true,
            onProgress: ({ file, loaded, total, cached }) => {
                if (file !== 'weights' || cached) return;
                const percent = Math.floor(100 * loaded / (total || 64512352));
                const label = percent >= 100 ? 'Preparing…' : `Voice ${percent}%`;
                if (this.session) this.setLoading(label);
                this.preview?.onStatus(label);
            }
        });
    },

    setLoading(label) {
        if (label === this.loading) return;
        this.loading = label;
        this.notifyProgressUpdate();
    },

    setVoice(name) {
        const voice = this.hasVoice(name) ? name : 'Easton';
        if (this.voice === voice) return;
        this.voice = voice;
        this.cancelVerse();
        if (this.isPlaying) this.readVerse();
    },

    setVerses(verses, start = 0) {
        this.verses = verses || [];
        this.start = start;
        this.selection = null;
        this.stop();
    },

    setSelection(first, last) {
        if (first < 0 && !this.selection) return;
        this.selection = first < 0 ? null : { first, last };
        this.stop();
    },

    // A tap chooses where to start. Only an explicit range limits playback.
    selectionEndAt(index) {
        const range = this.selection;
        if (!range || range.first === range.last) return null;
        return index >= range.first && index <= range.last ? range.last : null;
    },

    async play() {
        if (!this.verses.length || this.isPlaying) return;
        this.stopPreview();
        const Context = this.audioContextType();
        if (!Context) {
            this.onError?.('This browser doesn’t support on-device reading aloud.');
            return;
        }

        this.isPlaying = true;
        this.isPaused = false;
        this.notifyPlayStateChange();
        let context;
        try {
            // Unlock sound directly in the tap handler, before any downloads.
            context = this.context ||= new Context();
            const ready = context.resume();
            if (!this.session) this.readVerse();
            else this.notifyProgressUpdate();
            await ready;
        } catch {
            if (!context || context === this.context) this.handleError();
        }
    },

    async pause() {
        if (!this.isPlaying) return;
        this.isPaused = true;
        this.isPlaying = false;
        this.notifyPlayStateChange();
        this.notifyProgressUpdate();
        const context = this.context;
        try {
            await context.suspend();
        } catch {
            if (context === this.context) this.handleError();
        }
    },

    audioContextType() {
        return globalThis.Worker && globalThis.WebAssembly && (globalThis.AudioContext || globalThis.webkitAudioContext);
    },

    cancelSpeech(session) {
        session.controller.abort();
        for (const source of session.sources) {
            source.onended = null;
            source.stop();
            source.disconnect();
        }
    },

    cancelVerse() {
        if (!this.session) return;
        this.cancelSpeech(this.session);
        this.session = null;
        this.loading = '';
    },

    stopPreview() {
        const preview = this.preview;
        if (!preview) return;
        this.preview = null;
        this.cancelSpeech(preview);
        preview.context.close().catch(() => {});
        preview.onStatus(null);
    },

    async previewVoice(voice, text, onStatus, onError) {
        const toggleOff = this.preview?.voice === voice;
        this.stopPreview();
        if (toggleOff || !this.hasVoice(voice)) return;
        const Context = this.audioContextType();
        if (!Context) return onError('This browser doesn’t support on-device reading aloud.');

        // Suspend the reader's clock. The preview shares its model but has its
        // own audio clock, so the reader can resume at the same position.
        if (this.isPlaying) this.pause();
        let preview;
        try {
            const context = new Context();
            preview = {
                controller: new AbortController(), sources: new Set(), context, voice, onStatus,
                onEnd: () => this.stopPreview()
            };
            this.preview = preview;
            onStatus('Loading…');
            await context.resume();
            if (preview === this.preview) await this.streamSpeech(preview, text);
        } catch {
            if (preview && preview !== this.preview) return;
            this.stopPreview();
            onError('Couldn’t preview this voice. Check your connection and try again.');
        }
    },

    stop(resetPosition = true) {
        this.stopPreview();
        this.cancelVerse();
        if (this.context) {
            this.context.close().catch(() => {});
            this.context = null;
        }
        this.isPlaying = false;
        this.isPaused = false;
        if (resetPosition) {
            this.currentVerseIndex = this.selection?.first ?? this.start ?? 0;
            this.selectionEnd = this.selectionEndAt(this.currentVerseIndex);
        }
        this.notifyPlayStateChange();
        this.onVerseChange?.(null, 0);
        this.notifyProgressUpdate();
    },

    togglePlayPause() {
        if (this.isPlaying) this.pause();
        else this.play();
    },

    seekToVerse(verseIndex) {
        if (!Number.isInteger(verseIndex) || !this.verses[verseIndex]) return;
        if (verseIndex === this.currentVerseIndex && this.session) return;

        this.cancelVerse();
        this.currentVerseIndex = verseIndex;
        // Scrubbing outside the selection listens through the chapter. Keep
        // the selected text intact for copying, saving and replaying.
        this.selectionEnd = this.selectionEndAt(verseIndex);
        this.notifyPlayStateChange();
        if (this.isPlaying) this.readVerse();
        else this.notifyVerseChange();
    },

    seekToVerseNumber(verseNumber) {
        this.seekToVerse(this.verses.findIndex(verse => verse.number === verseNumber));
    },

    async readVerse() {
        const verse = this.verses[this.currentVerseIndex];
        if (!verse) return this.stop();

        const session = {
            controller: new AbortController(), sources: new Set(), context: this.context, voice: this.voice,
            onStatus: label => this.setLoading(label),
            onEnd: () => this.advanceVerse()
        };
        this.session = session;
        this.loading = this.modelPromise ? '' : 'Loading voice…';
        this.notifyVerseChange();
        try {
            await this.streamSpeech(session, verse.text);
        } catch {
            if (session !== this.session) return;
            const loading = !this.modelPromise || globalThis.navigator?.onLine === false;
            if (this.modelPromise) {
                this.modelPromise.then(model => model.dispose());
                this.modelPromise = null;
            }
            this.handleError(loading);
        }
    },

    async streamSpeech(session, text) {
        // Seeks and previews share the worker, even during the initial download.
        this.modelPromise ||= this.loadModel().catch(error => {
            this.modelPromise = null;
            throw error;
        });
        const model = await this.modelPromise;
        const { context, voice, controller } = session;
        if (controller.signal.aborted) return;
        const options = { voice, signal: controller.signal };
        let nextTime = 0;
        for await (const pcm of model.stream(text, options)) {
            if (session.controller.signal.aborted) return;
            if (!pcm.length) continue;
            const buffer = context.createBuffer(1, pcm.length, model.sampleRate);
            buffer.copyToChannel(pcm, 0);
            const source = context.createBufferSource();
            source.buffer = buffer;
            source.connect(context.destination);
            source.onended = () => {
                source.disconnect();
                session.sources.delete(source);
                this.advanceIfDrained(session);
            };
            // Schedule on the audio clock so small gaps in worker delivery
            // don't interrupt playback. Suspend/resume freezes this clock.
            nextTime = Math.max(nextTime, context.currentTime + (nextTime ? 0.005 : 0.12));
            source.start(nextTime);
            session.sources.add(source);
            nextTime += buffer.duration;
            if (!session.started) {
                session.started = true;
                session.onStatus('');
            }
        }
        if (session.controller.signal.aborted) return;
        if (!nextTime) throw new Error('Empty speech stream');
        session.finished = true;
        this.advanceIfDrained(session);
    },

    // Generation can finish seconds before the listener hears the last sample.
    advanceIfDrained(session) {
        if (!session.controller.signal.aborted && session.finished && !session.sources.size) session.onEnd();
    },

    advanceVerse() {
        this.session = null;
        if (this.currentVerseIndex >= (this.selectionEnd ?? this.verses.length - 1)) return this.stop();
        this.currentVerseIndex++;
        if (this.isPlaying) this.readVerse();
        else this.notifyVerseChange();
    },

    handleError(loading = false) {
        this.stop(false);
        this.onError?.(loading
            ? 'Couldn’t load the voice. Check your connection and tap Play to retry.'
            : 'Couldn’t read aloud. Tap Play to try again.');
    },

    getProgress() {
        if (this.verses.length <= 1) return 0;
        return 100 * this.currentVerseIndex / (this.verses.length - 1);
    },

    getVerseIndexFromProgress(percent) {
        if (!this.verses.length || !Number.isFinite(percent)) return 0;
        const clamped = Math.max(0, Math.min(100, percent));
        return Math.round(clamped * (this.verses.length - 1) / 100);
    },

    getCurrentVerseNumber() {
        return this.verses[this.currentVerseIndex]?.number ?? null;
    },

    getTimeDisplay() {
        if (this.isPlaying && this.loading) return this.loading;
        const total = this.verses.length;
        return `Verse ${total ? this.currentVerseIndex + 1 : 0} of ${total}`;
    },

    notifyVerseChange() {
        this.onVerseChange?.(this.getCurrentVerseNumber(), this.currentVerseIndex);
    },

    notifyProgressUpdate() {
        this.onProgressUpdate?.(this.getProgress(), this.currentVerseIndex);
    },

    notifyPlayStateChange() {
        this.onPlayStateChange?.(this.isPlaying, this.isPaused);
    }
};

globalThis.AudioManager = AudioManager;
