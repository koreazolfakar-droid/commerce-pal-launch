const MUTE_KEY = "space-call:receiving-scan:muted";

export function readScanMuted() {
  try {
    return window.localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveScanMuted(muted: boolean) {
  try {
    window.localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
  } catch {
    // Storage is optional.
  }
}

let audio: AudioContext | null = null;

/** One short high beep for a counted scan, two low ones for a refusal. */
export function playScanFeedback(ok: boolean, muted: boolean) {
  try {
    navigator.vibrate?.(ok ? 60 : [120, 70, 120]);
  } catch {
    // Vibration is optional.
  }
  if (muted) return;
  try {
    audio ??= new AudioContext();
    void audio.resume();
    const start = audio.currentTime;
    for (const [offset, frequency, length] of ok
      ? [[0, 1046, 0.09]]
      : [
          [0, 220, 0.16],
          [0.22, 180, 0.22],
        ]) {
      const tone = audio.createOscillator();
      const volume = audio.createGain();
      tone.type = ok ? "sine" : "square";
      tone.frequency.value = frequency;
      volume.gain.setValueAtTime(ok ? 0.25 : 0.12, start + offset);
      volume.gain.exponentialRampToValueAtTime(0.001, start + offset + length);
      tone.connect(volume).connect(audio.destination);
      tone.start(start + offset);
      tone.stop(start + offset + length);
    }
  } catch {
    // Sound is optional; the result is always shown on screen.
  }
}
