// Only the model and speaker files are fetched. Scripture stays in the local worker.
const modelBase = 'https://huggingface.co/gradium/phonon-31m-en/resolve/92741c5b07d085ff840e26fea8ce43110b87852f';
const voiceBase = 'https://huggingface.co/gradium/phonon-voices/resolve/6eb682034a8b7ddf8b0cc14664975b93f1bcb403/voices';
const voices = {
    Easton: voiceBase + '/LMDIYE0Oa377Qh6Z.safetensors',
    Freya: voiceBase + '/GgfEkEJtxZR7gnpy.safetensors'
};

const AudioManager = {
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
            // Cache both speakers on first use so switching also works offline.
            voices: Object.keys(voices),
            cache: true,
            onProgress: ({ file, loaded, total, cached }) => {
                if (file !== 'weights' || cached || !this.session) return;
                const percent = Math.floor(100 * loaded / (total || 64512352));
                this.setLoading(percent >= 100 ? 'Preparing…' : `Voice ${percent}%`);
            }
        });
    },

    setLoading(label) {
        if (label === this.loading) return;
        this.loading = label;
        this.notifyProgressUpdate();
    },

    setVoice(name) {
        const voice = Object.hasOwn(voices, name) ? name : 'Easton';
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

    async play() {
        if (!this.verses.length || this.isPlaying) return;
        const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!Context || !globalThis.Worker || !globalThis.WebAssembly) {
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

    cancelVerse() {
        const session = this.session;
        if (!session) return;
        this.session = null;
        session.controller.abort();
        for (const source of session.sources) {
            source.onended = null;
            source.stop();
            source.disconnect();
        }
        this.loading = '';
    },

    stop(resetPosition = true) {
        this.cancelVerse();
        if (this.context) {
            this.context.close().catch(() => {});
            this.context = null;
        }
        this.isPlaying = false;
        this.isPaused = false;
        if (resetPosition) {
            this.currentVerseIndex = this.selection?.first ?? this.start ?? 0;
            this.selectionEnd = this.selection?.last ?? null;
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
        const range = this.selection;
        this.selectionEnd = range && verseIndex >= range.first && verseIndex <= range.last ? range.last : null;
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

        const session = { controller: new AbortController(), sources: new Set(), finished: false };
        this.session = session;
        this.loading = this.modelPromise ? '' : 'Loading voice…';
        this.notifyVerseChange();
        let model;
        try {
            // Concurrent seeks share a single download, even while the worker starts.
            this.modelPromise ||= this.loadModel().catch(error => {
                this.modelPromise = null;
                throw error;
            });
            model = await this.modelPromise;
            if (session !== this.session) return;
            const options = { voice: this.voice, signal: session.controller.signal };
            const context = this.context;
            let nextTime = 0;
            for await (const pcm of model.stream(verse.text, options)) {
                if (session !== this.session) return;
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
                this.setLoading('');
            }
            if (session !== this.session) return;
            if (!nextTime) throw new Error('Empty speech stream');
            session.finished = true;
            this.advanceIfDrained(session);
        } catch {
            if (session !== this.session) return;
            if (model) {
                model.dispose();
                this.modelPromise = null;
            }
            this.handleError(!model);
        }
    },

    // Generation can finish seconds before the listener hears the last sample.
    advanceIfDrained(session) {
        if (session !== this.session || !session.finished || session.sources.size) return;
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
