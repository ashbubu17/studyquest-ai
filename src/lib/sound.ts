// Tiny synthesized sound effects (WebAudio) — no audio files, nothing autoplays.
let ctx: AudioContext | null = null;
let enabled = true;
export const setSoundEnabled = (v: boolean) => { enabled = v; };

function tone(freqs: number[], dur = 0.09, type: OscillatorType = 'sine', gain = 0.06) {
  if (!enabled) return;
  try {
    ctx ??= new AudioContext();
    let t = ctx.currentTime;
    for (const f of freqs) {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = type; o.frequency.value = f; g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + dur); t += dur * 0.85;
    }
  } catch { /* audio not available */ }
}

export const sfx = {
  correct: () => tone([660, 880], 0.1, 'triangle'),
  wrong: () => tone([300, 220], 0.14, 'sawtooth', 0.03),
  tap: () => tone([520], 0.04, 'sine', 0.03),
  levelUp: () => tone([523, 659, 784, 1046], 0.12, 'triangle'),
  tick: () => tone([880], 0.03, 'square', 0.02),
  bonk: () => tone([180, 140], 0.08, 'square', 0.03),
};

/** Optional text-to-speech using the device's built-in voices (works offline on most phones). */
export function speak(text: string, lang: 'ms' | 'en') {
  if (!('speechSynthesis' in window)) return false;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/\*\*/g, ''));
  u.lang = lang === 'ms' ? 'ms-MY' : 'en-GB'; u.rate = 0.95;
  speechSynthesis.speak(u);
  return true;
}
