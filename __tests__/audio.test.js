const chapter = [
    { number: 1, text: 'One' },
    { number: 2, text: 'Two' },
    { number: 4, text: 'Four' }
];

// Let the stream deliver all available chunks, independent of the playback clock.
const flush = () => new Promise(resolve => setImmediate(resolve));
let audio, model, context, sources, element, actions, media;

function endClip() {
    element.ended = true;
    element.paused = true;
    element.onpause();
    element.onended();
}

beforeEach(() => {
    sources = [];
    actions = {};
    media = {
        setActionHandler: (action, handler) => { actions[action] = handler; },
        setPositionState: jest.fn(position => { media.position = position; })
    };
    Object.defineProperty(navigator, 'mediaSession', { configurable: true, value: media });
    globalThis.MediaMetadata = jest.fn(data => data);
    element = {
        paused: true,
        currentTime: 0,
        duration: 6,
        play: jest.fn(async () => { element.paused = false; element.ended = false; }),
        pause: jest.fn(() => { element.paused = true; }),
        set src(value) { this.currentTime = 0; this.ended = false; this.url = value; },
        removeAttribute: jest.fn(),
        load: jest.fn()
    };
    globalThis.Audio = jest.fn(() => element);
    context = {
        destination: {},
        currentTime: 10,
        resume: jest.fn(),
        suspend: jest.fn(),
        close: jest.fn().mockResolvedValue(),
        createBuffer: jest.fn((channels, length, rate) => ({ duration: length / rate, copyToChannel: jest.fn() })),
        createBufferSource: jest.fn(() => {
            const source = { start: jest.fn(), stop: jest.fn(), connect: jest.fn(), disconnect: jest.fn() };
            sources.push(source);
            return source;
        })
    };
    model = {
        sampleRate: 24000,
        synth: jest.fn(async () => new Float32Array(6 * 24000)),
        dispose: jest.fn(),
        stream: jest.fn(async function* () {
            yield new Float32Array(1920);
            yield new Float32Array(1920);
        })
    };
    globalThis.Worker = jest.fn();
    globalThis.AudioContext = jest.fn(() => context);
    jest.isolateModules(() => {
        require('../js/reading-player.js');
        require('../js/audio.js');
    });
    audio = globalThis.AudioManager;
    audio.loadModel = jest.fn().mockResolvedValue(model);
    audio.makeWav = jest.fn(parts => new Blob(parts, { type: 'audio/wav' }));
    audio.setVerses(chapter);
    audio.onError = jest.fn();
    audio.onVerseChange = jest.fn();
});

afterEach(() => {
    audio.stop();
    delete navigator.mediaSession;
    delete globalThis.MediaMetadata;
    delete globalThis.Audio;
    delete globalThis.ReadingPlayer;
    delete globalThis.AudioContext;
    delete globalThis.Worker;
    delete globalThis.AudioManager;
});

test('previews share the worker, pause the reader and keep the selected verse and saved voice', async () => {
    audio.seekToVerse(1);
    audio.play();
    await flush();
    const reading = audio.player.current;
    const status = jest.fn();
    const error = jest.fn();
    await audio.previewVoice('Juniper', 'Sample', status, error);
    expect(audio.isPaused).toBe(true);
    expect(audio.player.current).toBe(reading);
    expect(audio.loadModel).toHaveBeenCalledTimes(1);
    expect(model.stream).toHaveBeenLastCalledWith('Sample', expect.objectContaining({ voice: 'Juniper' }));
    expect(status).toHaveBeenLastCalledWith('');
    sources.forEach(source => source.onended());
    expect(status).toHaveBeenLastCalledWith(null);
    expect(audio.preview).toBeNull();
    expect(audio.voice).toBe('Teddy');
    expect(audio.currentVerseIndex).toBe(1);
    audio.play();
    expect(audio.player.current).toBe(reading);
    expect(model.stream).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
});

test('a second preview cancels the first and tapping the same one stops it', async () => {
    const first = jest.fn();
    const second = jest.fn();
    const error = jest.fn();
    await audio.previewVoice('Tilly', 'Sample', first, error);
    const ended = sources[0].onended;
    const firstSignal = model.stream.mock.calls[0][1].signal;
    await audio.previewVoice('Reuben', 'Sample', second, error);
    expect(firstSignal.aborted).toBe(true);
    expect(sources[1].stop).toHaveBeenCalled();
    expect(first).toHaveBeenLastCalledWith(null);
    ended();
    expect(audio.preview.voice).toBe('Reuben');
    await audio.previewVoice('Reuben', 'Sample', second, error);
    expect(audio.preview).toBeNull();
    expect(second).toHaveBeenLastCalledWith(null);
    expect(model.stream).toHaveBeenCalledTimes(2);
    expect(error).not.toHaveBeenCalled();
});

test('closing during a model download prevents a late preview', async () => {
    let resolve;
    audio.loadModel.mockReturnValueOnce(new Promise(done => { resolve = done; }));
    const status = jest.fn();
    const error = jest.fn();
    const pending = audio.previewVoice('Bryony', 'Sample', status, error);
    await flush();
    audio.stopPreview();
    resolve(model);
    await pending;
    expect(status).toHaveBeenLastCalledWith(null);
    expect(model.stream).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
});

test('a missing offline speaker can be retried without dropping the reading model', async () => {
    model.stream.mockImplementationOnce(() => { throw new Error('offline'); });
    const error = jest.fn();
    await audio.previewVoice('Alfie', 'Sample', jest.fn(), error);
    expect(error).toHaveBeenCalledTimes(1);
    expect(audio.preview).toBeNull();
    await audio.previewVoice('Freya', 'Sample', jest.fn(), error);
    expect(audio.preview.voice).toBe('Freya');
    expect(audio.loadModel).toHaveBeenCalledTimes(1);
    expect(model.dispose).not.toHaveBeenCalled();
});

test('Teddy is the default and short verses share a native clip with timed verse changes', async () => {
    expect(audio.loadModel).not.toHaveBeenCalled();
    model.synth.mockResolvedValueOnce(new Float32Array(24000));
    audio.play();
    expect(audio.getTimeDisplay()).toBe('Loading voice…');
    await flush();
    expect(model.synth).toHaveBeenCalledWith('One', expect.objectContaining({ voice: 'Teddy' }));
    expect(audio.makeWav.mock.calls[0][0]).toHaveLength(2);
    expect(element.play).toHaveBeenCalledTimes(1);
    expect(audio.getTimeDisplay()).toBe('Verse 1 of 3');
    element.currentTime = 1.2;
    element.ontimeupdate();
    expect(audio.currentVerseIndex).toBe(1);
    expect(media.metadata.title).toBe('Verse 2');
    endClip();
    expect(audio.getCurrentVerseNumber()).toBe(4);
    expect(element.play).toHaveBeenCalledTimes(2);
    expect(audio.loadModel).toHaveBeenCalledTimes(1);
});

test('a tapped verse continues through the chapter and returns to the original verse', async () => {
    audio.setSelection(1, 1);
    audio.play();
    await flush();
    expect(model.synth.mock.calls.map(call => call[0])).toEqual(['Two', 'Four']);
    endClip();
    expect(audio.getCurrentVerseNumber()).toBe(4);
    endClip();
    expect(audio.isPlaying).toBe(false);
    expect(audio.getCurrentVerseNumber()).toBe(2);
    audio.play();
    await flush();
    expect(model.synth.mock.calls[2][0]).toBe('Two');
});

test('a range stops before the next verse, with no synthesis past the selection', async () => {
    audio.setSelection(0, 1);
    audio.play();
    await flush();
    endClip();
    endClip();
    expect(model.synth).toHaveBeenCalledTimes(2);
    expect(audio.isPlaying).toBe(false);
    expect(audio.currentVerseIndex).toBe(0);
});

test('scrubbing out of a selection reads past it and preserves it for replay', async () => {
    audio.setVerses([...chapter, { number: 5, text: 'Five' }]);
    audio.setSelection(1, 2);
    audio.seekToVerse(0);
    audio.play();
    await flush();
    for (let index = 0; index < 4; index++) {
        endClip();
        await flush();
    }
    expect(model.synth.mock.calls.map(call => call[0])).toEqual(['One', 'Two', 'Four', 'Five']);
    expect(audio.isPlaying).toBe(false);
    expect(audio.currentVerseIndex).toBe(1);
    expect(audio.selectionEnd).toBe(2);
});

test('phone actions pause, resume, skip, update metadata and release the media session', async () => {
    audio.setVerses(chapter.map(verse => ({ ...verse, reference: 'John 3:' + verse.number })));
    audio.play();
    await flush();
    expect(media.metadata.title).toBe('John 3:1');
    expect(media.playbackState).toBe('playing');
    const first = element.url;
    element.currentTime = 2;
    actions.pause();
    expect(media.playbackState).toBe('paused');
    expect(element.paused).toBe(true);
    actions.play();
    await flush();
    expect(element.currentTime).toBe(2);
    expect(element.url).toBe(first);
    actions.nexttrack();
    await flush();
    expect(media.metadata.title).toBe('John 3:2');
    expect(element.url).not.toBe(first);
    actions.previoustrack();
    await flush();
    expect(media.metadata.title).toBe('John 3:1');
    actions.stop();
    expect(media.playbackState).toBe('none');
    expect(media.metadata).toBeNull();
    expect(actions.pause).toBeNull();
    expect(audio.isPlaying).toBe(false);
});

test('the phone clock spans the chapter and never restarts at a WAV boundary', async () => {
    audio.play();
    await flush();
    // Three six-second verses, delivered in two separate files.
    expect(media.position).toEqual({ duration: 18, position: 0, playbackRate: 1 });
    endClip();
    await flush();
    expect(media.position).toMatchObject({ duration: 18, position: 6 });
    element.currentTime = 6.5;
    element.ontimeupdate();
    expect(audio.getCurrentVerseNumber()).toBe(4);
    expect(media.position.position).toBe(12.5);
    actions.stop();
    expect(media.position).toBeUndefined();
    expect(actions.seekto).toBeNull();
    expect(element.removeAttribute).toHaveBeenCalledWith('src');
    element.onseeked();
    expect(media.position).toBeUndefined();
});

test('starting later includes earlier verses without synthesizing them first', async () => {
    audio.setSelection(1, 1);
    audio.play();
    await flush();
    expect(model.synth.mock.calls.map(call => call[0])).toEqual(['Two', 'Four']);
    expect(media.position.position).toBeGreaterThan(0);
    expect(media.position.duration - media.position.position).toBeCloseTo(12);
    actions.seekto({ seekTime: 0 });
    await flush();
    expect(audio.currentVerseIndex).toBe(0);
    expect(media.position.position).toBe(0);
});

test('phone seeks within the current file and across files while paused', async () => {
    audio.play();
    await flush();
    const firstUrl = element.url;
    actions.seekto({ seekTime: 2.5 });
    expect(element.currentTime).toBe(2.5);
    expect(element.url).toBe(firstUrl);
    actions.pause();
    actions.seekforward({ seekOffset: 11 });
    expect(audio.isPaused).toBe(true);
    expect(media.position.position).toBe(13.5);
    expect(media.metadata.title).toBe('Verse 4');
    expect(element.play).toHaveBeenCalledTimes(1);
    actions.play();
    await flush();
    expect(element.currentTime).toBe(1.5);
    expect(media.position.position).toBe(13.5);
    actions.seekbackward({ seekOffset: 10 });
    await flush();
    expect(audio.currentVerseIndex).toBe(0);
    expect(element.currentTime).toBe(3.5);
    expect(media.position.position).toBe(3.5);
});

test('a seek within an unrendered verse keeps the requested fraction once its length is known', async () => {
    audio.setVerses(Array.from({ length: 40 }, (_, i) => ({ number: i + 1, text: 'Verse' })));
    audio.play();
    await flush();
    const target = audio.player.offsets[25] + audio.player.lengths[25] * 0.5;
    actions.seekto({ seekTime: target });
    await flush();
    expect(audio.getCurrentVerseNumber()).toBe(26);
    expect(element.currentTime).toBeCloseTo(3);
    // The requested midpoint is now three seconds into the measured verse.
    expect(media.position.position).toBeCloseTo(audio.player.offsets[25] + 3);
    expect(media.position.duration).toBeGreaterThan(media.position.position);
});

test('browsers without position controls keep native playback and verse skipping', async () => {
    delete media.setPositionState;
    audio.play();
    await flush();
    expect(actions.seekto).toBeUndefined();
    actions.nexttrack();
    await flush();
    expect(audio.currentVerseIndex).toBe(1);
    expect(audio.onError).not.toHaveBeenCalled();
});

test('direct system pause and play events keep the in-app button in sync', async () => {
    audio.play();
    await flush();
    element.paused = true;
    element.onpause();
    expect(audio.isPaused).toBe(true);
    element.paused = false;
    element.onplay();
    expect(audio.isPlaying).toBe(true);
});

test('playback can start after a browser requires a second tap, even without Media Session', async () => {
    delete navigator.mediaSession;
    element.play.mockRejectedValueOnce(new DOMException('Tap needed', 'NotAllowedError'));
    audio.play();
    await flush();
    expect(audio.isPaused).toBe(true);
    expect(audio.onError).toHaveBeenCalledWith(expect.stringContaining('Tap Play'));
    audio.play();
    await flush();
    expect(audio.isPlaying).toBe(true);
    expect(element.play).toHaveBeenCalledTimes(2);
});

test('a seek during loading shares the download and reads only the latest verse', async () => {
    let finish;
    audio.loadModel.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    audio.play();
    audio.seekToVerseNumber(4);
    finish(model);
    await flush();
    expect(audio.loadModel).toHaveBeenCalledTimes(1);
    expect(model.synth).toHaveBeenCalledTimes(1);
    expect(model.synth).toHaveBeenCalledWith('Four', expect.anything());
});

test('pause preserves queued speech and a paused seek stays silent until resume', async () => {
    audio.play();
    await flush();
    audio.pause();
    expect(element.pause).toHaveBeenCalledTimes(1);
    const prepared = model.synth.mock.calls.length;
    audio.play();
    expect(model.synth).toHaveBeenCalledTimes(prepared);
    audio.pause();
    audio.seekToVerse(1);
    expect(element.removeAttribute).not.toHaveBeenCalled();
    expect(element.load).not.toHaveBeenCalled();
    expect(audio.isPaused).toBe(true);
    expect(model.synth).toHaveBeenCalledTimes(prepared);
    audio.play();
    await flush();
    expect(model.synth.mock.calls[prepared][0]).toBe('Two');
});

test('a pause during synthesis keeps the prepared section silent until resumed', async () => {
    audio.play();
    audio.pause();
    await flush();
    expect(element.play).not.toHaveBeenCalled();
    expect(audio.isPaused).toBe(true);
    audio.play();
    await flush();
    expect(element.play).toHaveBeenCalledTimes(1);
    expect(media.playbackState).toBe('playing');
});

test('slow preparation finishes after the current clip ends without skipping a verse', async () => {
    let done;
    model.synth.mockResolvedValueOnce(new Float32Array(6 * 24000))
        .mockReturnValueOnce(new Promise(resolve => { done = resolve; }));
    audio.play();
    await flush();
    endClip();
    expect(audio.getTimeDisplay()).toBe('Preparing…');
    done(new Float32Array(6 * 24000));
    await flush();
    expect(audio.currentVerseIndex).toBe(1);
    expect(element.play).toHaveBeenCalledTimes(2);
});

test('a chapter change aborts preparation and ignores late callbacks', async () => {
    let finish;
    model.synth.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    audio.play();
    await flush();
    const { signal } = model.synth.mock.calls[0][1];
    audio.setVerses(chapter, 1);
    expect(signal.aborted).toBe(true);
    audio.play();
    finish(new Float32Array(100));
    await flush();
    expect(audio.getCurrentVerseNumber()).toBe(2);
    expect(element.play).toHaveBeenCalledTimes(1);
    expect(audio.onError).not.toHaveBeenCalled();
});

test('changing the voice cancels generation and ignores the obsolete stream error', async () => {
    let reject;
    model.synth.mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }));
    audio.play();
    await flush();
    audio.setVoice('Freya');
    reject(new Error('aborted'));
    await flush();
    expect(model.synth).toHaveBeenCalledWith('One', expect.objectContaining({ voice: 'Freya' }));
    expect(audio.isPlaying).toBe(true);
    expect(audio.onError).not.toHaveBeenCalled();
    expect(audio.loadModel).toHaveBeenCalledTimes(1);
});

test('download failure leaves the requested verse ready for retry', async () => {
    audio.loadModel.mockRejectedValueOnce(new Error('offline'));
    audio.seekToVerse(1);
    audio.play();
    await flush();
    expect(audio.onError).toHaveBeenCalledWith(expect.stringMatching(/connection/));
    expect(audio.isPlaying).toBe(false);
    audio.play();
    await flush();
    expect(audio.loadModel).toHaveBeenCalledTimes(2);
    expect(model.synth).toHaveBeenCalledWith('Two', expect.anything());
});

test('an empty stream disposes of the failed worker and allows retry', async () => {
    model.synth.mockResolvedValueOnce(new Float32Array());
    audio.play();
    await flush();
    expect(model.dispose).toHaveBeenCalledTimes(1);
    expect(audio.onError).toHaveBeenCalled();
    expect(audio.isPlaying).toBe(false);
    audio.play();
    await flush();
    expect(audio.isPlaying).toBe(true);
});

test('missing browser features never block the reader or start a download', () => {
    delete globalThis.Worker;
    audio.play();
    expect(audio.loadModel).not.toHaveBeenCalled();
    expect(audio.onError).toHaveBeenCalled();
    expect(audio.isPlaying).toBe(false);
    audio.setVerses(chapter, 1);
    expect(audio.getCurrentVerseNumber()).toBe(2);
});

test('progress is bounded and every verse is addressable even in long chapters', () => {
    expect(audio.getVerseIndexFromProgress(-1)).toBe(0);
    expect(audio.getVerseIndexFromProgress(100)).toBe(2);
    expect(audio.getVerseIndexFromProgress(101)).toBe(2);
    audio.setVerses(Array.from({ length: 176 }, (_, index) => ({ number: index + 1 })));
    for (let index = 0; index < 176; index++) {
        audio.seekToVerse(index);
        expect(audio.getVerseIndexFromProgress(audio.getProgress())).toBe(index);
    }
    audio.setVerses(chapter.slice(0, 1));
    expect(audio.getProgress()).toBe(0);
    expect(audio.getVerseIndexFromProgress(100)).toBe(0);
});
