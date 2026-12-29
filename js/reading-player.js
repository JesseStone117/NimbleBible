// Feed the phone's native media player real speech. Keep the current WAV and
// at most one more in memory, even for a chapter as long as Psalm 119.
globalThis.ReadingPlayer = class ReadingPlayer {
    constructor(reader) {
        this.reader = reader;
        this.audio = new Audio();
        this.audio.preload = 'auto';
        this.resetTimeline();
        this.audio.onloadedmetadata = () => this.publishPosition();
        this.audio.onseeked = () => this.publishPosition();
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
            if (this.audio.paused || reader.player !== this) return;
            if (!this.current) this.audio.pause();
            if (reader.isPaused) reader.play();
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
        if (this.media?.setPositionState) {
            this.actions.seekto = ({ seekTime }) => this.seekToTime(seekTime);
            this.actions.seekbackward = ({ seekOffset = 10 }) => this.seekToTime(this.position - seekOffset);
            this.actions.seekforward = ({ seekOffset = 10 }) => this.seekToTime(this.position + seekOffset);
        }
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

    // The whole chapter isn't synthesized up front. Estimate each verse from
    // its word count, then replace the estimate with its exact PCM duration.
    resetTimeline() {
        this.lengths = this.reader.verses.map(verse => 0.7 + verse.text.trim().split(/\s+/).length / 3.3);
        this.seekFraction = 0;
        this.updateOffsets();
    }

    updateOffsets() {
        this.offsets = [0];
        for (const length of this.lengths) this.offsets.push(this.offsets.at(-1) + length);
    }

    get position() {
        if (this.current) return this.offsets[this.current.marks[0].index] + this.audio.currentTime;
        const index = this.reader.currentVerseIndex;
        return this.offsets[index] + this.seekFraction * this.lengths[index];
    }

    // Override the browser's per-file clock. The OS advances this position
    // between updates while playing, so there's no polling in the background.
    publishPosition() {
        if (!this.media?.setPositionState) return;
        const duration = this.offsets.at(-1);
        try {
            this.media.setPositionState({
                duration,
                position: Math.max(0, Math.min(duration, this.position)),
                playbackRate: this.audio.playbackRate || 1
            });
        } catch {
            // Partial Media Session support must not interrupt playback.
        }
    }

    seekToTime(seconds) {
        if (!Number.isFinite(seconds)) return;
        const time = Math.max(0, Math.min(seconds, this.offsets.at(-1) - 0.01));
        const index = this.offsets.findLastIndex(start => start <= time);
        const offset = time - this.offsets[index];
        const mark = this.current?.marks.find(item => item.index === index);
        if (mark) {
            this.audio.currentTime = mark.time + offset;
            this.followPosition();
            this.publishPosition();
        } else {
            // Preserve the relative location within a not-yet-generated verse
            // even if its actual duration differs from the estimate.
            this.reader.seekToVerse(index, offset / this.lengths[index]);
        }
    }

    updateMetadata() {
        this.publishPosition();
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
        this.publishPosition();
    }

    clear(fraction = 0) {
        this.seekFraction = fraction;
        this.preparing?.abort();
        this.preparing = null;
        this.current = null;
        this.next = null;
        // Keep the old source paused until the replacement is ready. Removing
        // it on a seek can make the OS dismiss its controls while buffering.
        this.audio.pause();
    }

    dispose() {
        this.clear();
        this.audio.removeAttribute('src');
        this.audio.load();
        if (this.url) URL.revokeObjectURL(this.url);
        this.url = null;
        this.bindActions(false);
        if (this.media) {
            this.media.playbackState = 'none';
            this.media.metadata = null;
            try { this.media.setPositionState?.(); } catch { /* Unsupported by some browsers. */ }
            this.media = null;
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
            for (const [i, mark] of marks.entries()) this.lengths[mark.index] = parts[i].length / model.sampleRate;
            this.updateOffsets();
            this.next = { blob: reader.makeWav(parts, model.sampleRate), marks };
            this.preparing = null;
            if (!this.current && reader.isPlaying) this.startClip();
            else this.publishPosition();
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
        if (this.seekFraction) {
            this.audio.currentTime = this.seekFraction * this.lengths[this.current.marks[0].index];
            this.seekFraction = 0;
        }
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
            this.publishPosition();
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
