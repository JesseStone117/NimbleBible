const chapter = [
    { number: 1, text: 'One' },
    { number: 2, text: 'Two' },
    { number: 4, text: 'Four' }
];

function loadAudio(synth) {
    globalThis.speechSynthesis = synth;
    jest.isolateModules(() => require('../js/audio.js'));
    const audio = globalThis.AudioManager;
    audio.setVerses(chapter);
    audio.onError = jest.fn();
    audio.onPlayStateChange = jest.fn();
    audio.onVerseChange = jest.fn();
    audio.onProgressUpdate = jest.fn();
    return audio;
}

let synth;
let audio;
beforeEach(() => {
    globalThis.SpeechSynthesisUtterance = jest.fn(text => ({ text }));
    synth = {
        getVoices: jest.fn(() => []),
        cancel: jest.fn(),
        pause: jest.fn(),
        resume: jest.fn(),
        speak: jest.fn()
    };
    audio = loadAudio(synth);
});

afterEach(() => {
    delete globalThis.SpeechSynthesisUtterance;
    delete globalThis.speechSynthesis;
    delete globalThis.AudioManager;
});

test('script and reader work without speech support', () => {
    const unavailable = loadAudio(undefined);
    expect(unavailable.isSupported).toBe(false);
    unavailable.play();
    expect(unavailable.isPlaying).toBe(false);
    expect(unavailable.onError).toHaveBeenCalledWith(expect.stringMatching(/browser/i));
    unavailable.stop();
});

test('an initially empty voice list still allows speech, with one update per verse', () => {
    audio.play();
    audio.play();
    expect(audio.utterance.text).toBe('One');
    expect(audio.utterance.onboundary).toBeUndefined();
    audio.utterance.onend();
    audio.utterance.onend();
    expect(audio.onVerseChange.mock.calls).toEqual([[1, 0], [2, 1], [4, 2]]);
    expect(audio.getProgress()).toBe(100);
    expect(audio.getTimeDisplay()).toBe('Verse 3 of 3');
    audio.utterance.onend();
    expect(audio.onVerseChange).toHaveBeenLastCalledWith(null, 0);
    expect(audio.onProgressUpdate).toHaveBeenLastCalledWith(0, 0);
    expect(audio.onPlayStateChange).toHaveBeenLastCalledWith(false, false);
    expect(audio.utterance).toBeNull();
    audio.play();
    expect(audio.utterance.text).toBe('One');
});

test('seek handles synchronous cancellation and stale end and error events', () => {
    audio.play();
    const previous = audio.utterance;
    synth.cancel.mockImplementationOnce(() => previous.onend());
    audio.seekToVerseNumber(2);
    previous.onend();
    previous.onerror({ error: 'synthesis-failed' });
    expect(audio.onVerseChange.mock.calls).toEqual([[1, 0], [2, 1]]);
    expect(audio.onError).not.toHaveBeenCalled();
    expect(audio.utterance.text).toBe('Two');
    expect(audio.isPlaying).toBe(true);
});

test('resume continues normal pauses and restarts at a new verse after a paused seek', () => {
    audio.togglePlayPause();
    audio.togglePlayPause();
    audio.togglePlayPause();
    expect(synth.resume).toHaveBeenCalledTimes(1);
    expect(synth.speak).toHaveBeenCalledTimes(1);
    audio.pause();
    audio.seekToVerse(2);
    expect(audio.isPaused).toBe(true);
    expect(synth.speak).toHaveBeenCalledTimes(1);
    audio.play();
    expect(synth.speak).toHaveBeenCalledTimes(2);
    expect(audio.utterance.text).toBe('Four');
});

test('new chapter cannot be advanced by a late callback from the old one', () => {
    audio.play();
    const previous = audio.utterance;
    audio.setVerses([{ number: 1, text: 'Next chapter' }]);
    audio.play();
    previous.onend();
    expect(audio.utterance.text).toBe('Next chapter');
    expect(audio.isPlaying).toBe(true);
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

test('an async error resets playback and offers a retry', () => {
    audio.play();
    audio.utterance.onerror({ error: 'network' });
    expect(audio.onError).toHaveBeenCalledWith(expect.stringMatching(/connection/i));
    expect(audio.isPlaying).toBe(false);
    audio.play();
    expect(audio.utterance.text).toBe('One');
});

test('speech synthesis exceptions leave the controls ready', () => {
    synth.speak.mockImplementationOnce(() => { throw Error('Speech failure'); });
    audio.play();
    expect(audio.isPlaying).toBe(false);
    expect(audio.onError).toHaveBeenCalledTimes(1);
    expect(audio.onPlayStateChange).toHaveBeenLastCalledWith(false, false);
});

test('speech engine restrictions never block chapter changes', () => {
    synth.getVoices.mockImplementation(() => { throw Error('Unavailable'); });
    synth.cancel.mockImplementation(() => { throw Error('Disconnected'); });
    const restricted = loadAudio(synth);
    restricted.play();
    restricted.setVerses([{ number: 1, text: 'New chapter' }]);
    expect(restricted.isPlaying).toBe(false);
    expect(restricted.verses[0].text).toBe('New chapter');
});
