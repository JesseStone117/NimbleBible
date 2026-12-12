/** Read one verse at a time using the device's speech synthesizer. */
const AudioManager = {
    isSupported: false,
    isPlaying: false,
    isPaused: false,
    currentVerseIndex: 0,
    verses: [],
    utterance: null,
    voicesLoaded: false,
    preferredVoice: null,

    onVerseChange: null,
    onProgressUpdate: null,
    onPlayStateChange: null,
    onError: null,

    init() {
        const synth = globalThis.speechSynthesis;
        this.isSupported = typeof globalThis.SpeechSynthesisUtterance === 'function' &&
            ['speak', 'pause', 'resume', 'cancel'].every(method => typeof synth?.[method] === 'function');
        if (!this.isSupported) return;

        synth.addEventListener?.('voiceschanged', () => this.loadVoices());
        this.loadVoices();
    },

    loadVoices() {
        // An empty initial list is normal. The default voice can still work.
        let voices;
        try {
            voices = globalThis.speechSynthesis?.getVoices?.() || [];
        } catch {
            // Voice enumeration may be restricted even when speak() works.
            voices = [];
        }
        this.voicesLoaded = voices.length > 0;
        const english = voices.filter(voice => /^en(-|$)/i.test(voice.lang));
        this.preferredVoice = english.find(voice => voice.name.includes('Microsoft Brian')) ||
            english.find(voice => /neural|premium|natural|online/i.test(voice.name)) ||
            english[0] || null;
    },

    setVerses(verses) {
        this.verses = verses || [];
        this.stop();
    },

    play() {
        if (!this.verses.length || this.isPlaying) return;
        if (!this.isSupported) {
            this.onError?.('This browser doesn’t support reading aloud.');
            return;
        }

        const resume = this.isPaused && this.utterance;
        this.isPlaying = true;
        this.isPaused = false;
        this.notifyPlayStateChange();
        if (resume) {
            try {
                speechSynthesis.resume();
            } catch {
                this.handleError();
            }
        } else {
            this.speakCurrentVerse();
        }
    },

    pause() {
        if (!this.isPlaying) return;
        this.isPaused = true;
        this.isPlaying = false;
        this.notifyPlayStateChange();
        try {
            speechSynthesis.pause();
        } catch {
            this.handleError();
        }
    },

    cancelUtterance() {
        if (!this.utterance) return;
        // Invalidate callbacks before cancel, which can dispatch an end
        // or error synchronously or after a replacement has started.
        this.utterance = null;
        try {
            speechSynthesis.cancel();
            if (speechSynthesis.paused) speechSynthesis.resume();
        } catch {
            // An unavailable speech engine must not block chapter navigation.
            this.isSupported = false;
        }
    },

    stop() {
        this.cancelUtterance();
        this.isPlaying = false;
        this.isPaused = false;
        this.currentVerseIndex = 0;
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
        if (verseIndex === this.currentVerseIndex && this.utterance) return;

        this.cancelUtterance();
        this.currentVerseIndex = verseIndex;
        // A paused seek stays paused. Play will start a new utterance.
        if (this.isPlaying && !this.isSupported) this.handleError();
        else if (this.isPlaying) this.speakCurrentVerse();
        else this.notifyVerseChange();
    },

    seekToVerseNumber(verseNumber) {
        this.seekToVerse(this.verses.findIndex(verse => verse.number === verseNumber));
    },

    speakCurrentVerse() {
        const verse = this.verses[this.currentVerseIndex];
        if (!verse) return this.stop();

        try {
            const utterance = new SpeechSynthesisUtterance(verse.text);
            this.utterance = utterance;
            if (this.preferredVoice) utterance.voice = this.preferredVoice;
            utterance.lang = this.preferredVoice?.lang || 'en-US';
            utterance.rate = 0.92;

            // Progress is verse-based. No word boundary updates are needed.
            utterance.onend = () => {
                if (this.utterance !== utterance) return;
                this.utterance = null;
                if (!this.isPlaying) return;
                if (this.currentVerseIndex + 1 === this.verses.length) return this.stop();
                this.currentVerseIndex++;
                this.speakCurrentVerse();
            };
            utterance.onerror = event => {
                if (this.utterance !== utterance) return;
                this.utterance = null;
                if (event.error === 'canceled' || event.error === 'interrupted') {
                    // Some mobile engines cancel on pause. Resume from this verse.
                    if (!this.isPaused) this.stop();
                    return;
                }
                this.handleError(event.error);
            };
            speechSynthesis.speak(utterance);
        } catch {
            this.handleError();
            return;
        }

        if (this.utterance) this.notifyVerseChange();
    },

    handleError(code) {
        this.stop();
        this.onError?.(code === 'network'
            ? 'Check your connection and try reading aloud again.'
            : 'Couldn’t read aloud. Check your device’s speech settings and try again.');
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
AudioManager.init();
