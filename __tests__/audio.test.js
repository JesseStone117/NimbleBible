const chapter = [
    { number: 1, text: 'One' },
    { number: 2, text: 'Two' },
    { number: 4, text: 'Four' }
];

// Let the stream deliver all available chunks, independent of the playback clock.
const flush = () => new Promise(resolve => setImmediate(resolve));
let audio, model, context, sources;

beforeEach(() => {
    sources = [];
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
        dispose: jest.fn(),
        stream: jest.fn(async function* () {
            yield new Float32Array(1920);
            yield new Float32Array(1920);
        })
    };
    globalThis.Worker = jest.fn();
    globalThis.AudioContext = jest.fn(() => context);
    jest.isolateModules(() => require('../js/audio.js'));
    audio = globalThis.AudioManager;
    audio.loadModel = jest.fn().mockResolvedValue(model);
    audio.setVerses(chapter);
    audio.onError = jest.fn();
    audio.onVerseChange = jest.fn();
});

afterEach(() => {
    delete globalThis.AudioContext;
    delete globalThis.Worker;
    delete globalThis.AudioManager;
});

test('previews share the worker, pause the reader and keep the selected verse and saved voice', async () => {
    audio.seekToVerse(1);
    audio.play();
    await flush();
    const reading = audio.session;
    const status = jest.fn();
    const error = jest.fn();
    await audio.previewVoice('Juniper', 'Sample', status, error);
    expect(audio.isPaused).toBe(true);
    expect(audio.session).toBe(reading);
    expect(audio.loadModel).toHaveBeenCalledTimes(1);
    expect(model.stream).toHaveBeenLastCalledWith('Sample', expect.objectContaining({ voice: 'Juniper' }));
    expect(status).toHaveBeenLastCalledWith('');
    sources.slice(2).forEach(source => source.onended());
    expect(status).toHaveBeenLastCalledWith(null);
    expect(audio.preview).toBeNull();
    expect(audio.voice).toBe('Easton');
    expect(audio.currentVerseIndex).toBe(1);
    audio.play();
    expect(audio.session).toBe(reading);
    expect(model.stream).toHaveBeenCalledTimes(2);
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

test('no download until Play, unlocks audio in the gesture, schedules adjacent samples', async () => {
    expect(audio.loadModel).not.toHaveBeenCalled();
    audio.play();
    expect(context.resume).toHaveBeenCalledTimes(1);
    expect(audio.getTimeDisplay()).toBe('Loading voice…');
    await flush();
    expect(model.stream).toHaveBeenCalledWith('One', expect.objectContaining({ voice: 'Easton' }));
    expect(context.createBuffer).toHaveBeenCalledWith(1, 1920, 24000);
    expect(sources[1].start.mock.calls[0][0] - sources[0].start.mock.calls[0][0]).toBeCloseTo(0.08);
    expect(audio.getTimeDisplay()).toBe('Verse 1 of 3');
    sources[0].onended();
    expect(audio.currentVerseIndex).toBe(0);
    sources[1].onended();
    await flush();
    expect(model.stream).toHaveBeenLastCalledWith('Two', expect.anything());
    expect(audio.onVerseChange).toHaveBeenCalledTimes(2);
    expect(audio.loadModel).toHaveBeenCalledTimes(1);
});

test('a single verse starts continuous reading and replay returns to the tapped verse', async () => {
    audio.setSelection(1, 1);
    audio.play();
    await flush();
    sources.slice().forEach(source => source.onended());
    await flush();
    expect(audio.getCurrentVerseNumber()).toBe(4);
    sources.slice(2).forEach(source => source.onended());
    expect(audio.isPlaying).toBe(false);
    expect(audio.getCurrentVerseNumber()).toBe(2);
    audio.play();
    await flush();
    expect(model.stream.mock.calls.map(call => call[0])).toEqual(['Two', 'Four', 'Two']);
});

test('a selected range stops before the next verse and can be replayed', async () => {
    audio.setSelection(0, 1);
    audio.play();
    await flush();
    sources.slice().forEach(source => source.onended());
    await flush();
    sources.slice(2).forEach(source => source.onended());
    await flush();
    expect(model.stream.mock.calls.map(call => call[0])).toEqual(['One', 'Two']);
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
        sources.slice(index * 2).forEach(source => source.onended());
        await flush();
    }
    expect(model.stream.mock.calls.map(call => call[0])).toEqual(['One', 'Two', 'Four', 'Five']);
    expect(audio.isPlaying).toBe(false);
    expect(audio.currentVerseIndex).toBe(1);
    expect(audio.selectionEnd).toBe(2);
});

test('a seek during loading shares the download and reads only the latest verse', async () => {
    let finish;
    audio.loadModel.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    audio.play();
    audio.seekToVerseNumber(4);
    finish(model);
    await flush();
    expect(audio.loadModel).toHaveBeenCalledTimes(1);
    expect(model.stream).toHaveBeenCalledTimes(1);
    expect(model.stream).toHaveBeenCalledWith('Four', expect.anything());
});

test('pause preserves queued speech and a paused seek stays silent until resume', async () => {
    audio.play();
    await flush();
    audio.pause();
    expect(context.suspend).toHaveBeenCalledTimes(1);
    audio.play();
    expect(model.stream).toHaveBeenCalledTimes(1);
    audio.pause();
    audio.seekToVerse(1);
    expect(sources.every(s => s.stop.mock.calls.length === 1)).toBe(true);
    expect(audio.isPaused).toBe(true);
    expect(model.stream).toHaveBeenCalledTimes(1);
    audio.play();
    await flush();
    expect(model.stream).toHaveBeenLastCalledWith('Two', expect.anything());
});

test('a new chapter cancels the entire queue and ignores late callbacks', async () => {
    audio.play();
    await flush();
    const ended = sources.map(s => s.onended);
    const { signal } = model.stream.mock.calls[0][1];
    audio.setVerses(chapter, 1);
    expect(signal.aborted).toBe(true);
    expect(sources.every(s => s.disconnect.mock.calls.length === 1)).toBe(true);
    audio.play();
    ended.forEach(fn => fn());
    await flush();
    expect(audio.getCurrentVerseNumber()).toBe(2);
    expect(audio.onError).not.toHaveBeenCalled();
});

test('changing the voice cancels generation and ignores the obsolete stream error', async () => {
    let reject;
    model.stream.mockImplementationOnce(async function* () {
        yield new Float32Array(1920);
        await new Promise((_, fail) => { reject = fail; });
    });
    audio.play();
    await flush();
    audio.setVoice('Freya');
    reject(new Error('aborted'));
    await flush();
    expect(model.stream).toHaveBeenLastCalledWith('One', expect.objectContaining({ voice: 'Freya' }));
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
    expect(model.stream).toHaveBeenCalledWith('Two', expect.anything());
});

test('an empty stream disposes of the failed worker and allows retry', async () => {
    model.stream.mockReturnValueOnce([]);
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
