// Feed the phone's native media player real speech. Keep the current WAV and
// at most one more in memory, even for a chapter as long as Psalm 119.
globalThis.ReadingPlayer = class ReadingPlayer {
    constructor(reader) {
        this.reader = reader;
        this.audio = new Audio();
        this.audio.preload = 'auto';
        this.audio.ontimeupdate = () => this.followPosition();
        this.audio.onended = () => {
            if (!this.audio.ended || !this.current) return;
            this.current = null;
            if (this.next) this.startClip();
            else if (!this.preparing) reader.stop();
            else reader.setLoading('Preparing…');
        };
        // The OS can pause the element directly, e.g. on an incoming call.
        this.audio.onpause = () => {
            if (this.current && this.audio.paused && !this.audio.ended) reader.pause();
        };
        this.audio.onplay = () => {
            if (this.current && !this.audio.paused && reader.isPaused) reader.play();
        };
        this.audio.onerror = () => {
            if (this.current && this.audio.error) reader.handleError();
        };
        this.media = globalThis.navigator?.mediaSession;
        this.actions = {
            play: () => reader.play(),
            pause: () => reader.pause(),
            stop: () => reader.stop(),
            previoustrack: () => reader.seekToVerse(reader.currentVerseIndex - 1),
            nexttrack: () => reader.seekToVerse(reader.currentVerseIndex + 1)
        };
        this.bindActions(true);
    }

    bindActions(active) {
        if (!this.media) return;
        for (const [action, handler] of Object.entries(this.actions)) {
            try {
                this.media.setActionHandler(action, active ? handler : null);
            } catch {
                // Media actions differ across browsers and headset models.
            }
        }
    }

    updateMetadata() {
        if (!this.media || !globalThis.MediaMetadata) return;
        const verse = this.reader.verses[this.reader.currentVerseIndex];
        this.media.metadata = new MediaMetadata({
            title: verse.reference || `Verse ${verse.number}`,
            artist: 'NimbleBible',
            artwork: [{ src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' }]
        });
    }

    play() {
        if (this.current) {
            this.playElement();
            this.prepare();
            return;
        }
        if (this.next) return this.startClip();
        if (this.preparing) return;
        this.index = this.reader.currentVerseIndex;
        this.reader.setLoading(this.reader.modelPromise ? 'Preparing…' : 'Loading voice…');
        this.updateMetadata();
        this.prepare();
    }

    pause() {
        this.audio.pause();
        if (this.media) this.media.playbackState = 'paused';
    }

    clear() {
        this.preparing?.abort();
        this.preparing = null;
        this.current = null;
        this.next = null;
        this.audio.pause();
        this.audio.removeAttribute('src');
        this.audio.load();
        if (this.url) URL.revokeObjectURL(this.url);
        this.url = null;
    }

    dispose() {
        this.clear();
        this.bindActions(false);
        if (this.media) {
            this.media.playbackState = 'none';
            this.media.metadata = null;
        }
    }

    async prepare() {
        const reader = this.reader;
        const end = reader.selectionEnd ?? reader.verses.length - 1;
        if (this.preparing || this.next || this.index > end || !reader.isPlaying) return;
        const controller = new AbortController();
        this.preparing = controller;
        const options = { voice: reader.voice, signal: controller.signal };
        try {
            const model = await reader.getModel();
            if (controller.signal.aborted) return;
            const parts = [];
            const marks = [];
            let samples = 0;
            // Android treats very short sounds as transient. Combine short
            // verses, then prepare longer sections during playback.
            while (this.index <= end) {
                const pcm = await model.synth(reader.verses[this.index].text, options);
                if (controller.signal.aborted) return;
                if (!pcm.length) throw new Error('Empty speech stream');
                marks.push({ index: this.index++, time: samples / model.sampleRate });
                parts.push(pcm);
                samples += pcm.length;
                const remaining = this.audio.duration - this.audio.currentTime;
                const target = this.current && remaining > 3 ? 20 : 5.5;
                if (samples >= target * model.sampleRate) break;
            }
            this.next = { blob: reader.makeWav(parts, model.sampleRate), marks };
            this.preparing = null;
            if (!this.current && reader.isPlaying) this.startClip();
        } catch {
            if (controller.signal.aborted) return;
            reader.handleSpeechError();
        }
    }

    startClip() {
        this.current = this.next;
        this.next = null;
        const previous = this.url;
        this.url = URL.createObjectURL(this.current.blob);
        this.audio.src = this.url;
        if (previous) URL.revokeObjectURL(previous);
        this.followPosition();
        this.playElement();
        this.prepare();
    }

    async playElement() {
        const clip = this.current;
        try {
            await this.audio.play();
            if (clip !== this.current || !this.reader.isPlaying) return;
            if (this.media) this.media.playbackState = 'playing';
            this.reader.setLoading('');
        } catch (error) {
            if (clip !== this.current || !this.reader.isPlaying) return;
            if (error.name === 'NotAllowedError') {
                // Some browsers require a fresh gesture once synthesis completes.
                this.reader.pause();
                this.reader.onError?.('Audio ready. Tap Play to start listening.');
            } else {
                this.reader.handleError();
            }
        }
    }

    followPosition() {
        if (!this.current) return;
        const mark = this.current.marks.findLast(item => item.time <= this.audio.currentTime);
        if (!mark || mark.index === this.reader.currentVerseIndex) return;
        this.reader.currentVerseIndex = mark.index;
        this.reader.notifyVerseChange();
        this.updateMetadata();
    }
};
