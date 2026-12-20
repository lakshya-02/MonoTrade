// ─── Sound Manager ──────────────────────────────────────────────────────────
// Singleton that synthesises all game audio using the Web Audio API.
// No external sound files – every effect is built from oscillators & noise.
// AudioContext is lazily initialised on first user interaction.
// ─────────────────────────────────────────────────────────────────────────────

let audioCtx = null;
let masterGain = null;
let muted = typeof localStorage !== 'undefined' && localStorage.getItem('monotrade_muted') === 'true';
let noiseBuffer = null;

let volume = Number(localStorage.getItem('monotrade_volume') ?? 60);

/* ── helpers ───────────────────────────────────────────────────────────────── */

function init() {
  if (audioCtx) return true;
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = muted ? 0 : volume / 200;
    masterGain.connect(audioCtx.destination);
    return true;
  } catch (_) {
    return false;
  }
}

function ensureCtx() {
  if (!init()) return false;
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return true;
}

function createNoiseBuffer(duration = 1) {
  if (noiseBuffer && noiseBuffer.duration >= duration) return noiseBuffer;
  const sampleRate = audioCtx.sampleRate;
  const length = sampleRate * duration;
  const buffer = audioCtx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buffer;
  return buffer;
}

/**
 * Play a tone with an ADSR-ish envelope.
 * @returns {OscillatorNode}
 */
function playTone({
  frequency = 440,
  type = 'sine',
  duration = 0.3,
  attack = 0.01,
  decay = 0.1,
  sustain = 0.5,
  release = 0.1,
  gain = 0.5,
  detune = 0,
  startTime = 0,
  freqEnd = null,
  freqRampTime = null,
} = {}) {
  const now = audioCtx.currentTime + startTime;
  const osc = audioCtx.createOscillator();
  const env = audioCtx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(frequency, now);
  if (detune) osc.detune.setValueAtTime(detune, now);
  if (freqEnd != null) {
    osc.frequency.linearRampToValueAtTime(freqEnd, now + (freqRampTime || duration));
  }

  // envelope
  env.gain.setValueAtTime(0.0001, now);
  env.gain.linearRampToValueAtTime(gain, now + attack);
  env.gain.linearRampToValueAtTime(gain * sustain, now + attack + decay);
  env.gain.setValueAtTime(gain * sustain, now + duration - release);
  env.gain.linearRampToValueAtTime(0.0001, now + duration);

  osc.connect(env);
  env.connect(masterGain);
  osc.start(now);
  osc.stop(now + duration + 0.05);

  return osc;
}

/**
 * Play a burst of filtered noise.
 */
function playNoise({
  duration = 0.2,
  filterType = 'bandpass',
  filterFreq = 3000,
  filterQ = 1,
  gain = 0.4,
  attack = 0.005,
  release = 0.05,
  startTime = 0,
} = {}) {
  const now = audioCtx.currentTime + startTime;
  const buffer = createNoiseBuffer(duration + 0.1);

  const src = audioCtx.createBufferSource();
  src.buffer = buffer;

  const filter = audioCtx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(filterFreq, now);
  filter.Q.setValueAtTime(filterQ, now);

  const env = audioCtx.createGain();
  env.gain.setValueAtTime(0.0001, now);
  env.gain.linearRampToValueAtTime(gain, now + attack);
  env.gain.setValueAtTime(gain, now + duration - release);
  env.gain.linearRampToValueAtTime(0.0001, now + duration);

  src.connect(filter);
  filter.connect(env);
  env.connect(masterGain);
  src.start(now);
  src.stop(now + duration + 0.05);
}

/* ── Sound Effects ─────────────────────────────────────────────────────────── */

function diceRoll() {
  // Burst of filtered noise – bandpass rattle
  for (let i = 0; i < 6; i++) {
    playNoise({
      duration: 0.05,
      filterType: 'bandpass',
      filterFreq: 2500 + Math.random() * 2000,
      filterQ: 2,
      gain: 0.35 - i * 0.04,
      startTime: i * 0.045,
    });
  }
}

function purchase() {
  // Cha-ching: two ascending metallic tones
  playTone({ frequency: 523.25, type: 'triangle', duration: 0.12, gain: 0.4, attack: 0.005, decay: 0.04, sustain: 0.3, release: 0.04, detune: 5 });
  playTone({ frequency: 659.25, type: 'triangle', duration: 0.18, gain: 0.45, attack: 0.005, decay: 0.06, sustain: 0.3, release: 0.06, startTime: 0.13, detune: -5 });
  // Metallic shimmer
  playTone({ frequency: 1318.5, type: 'sine', duration: 0.2, gain: 0.12, attack: 0.005, decay: 0.05, sustain: 0.1, release: 0.1, startTime: 0.13 });
}

function rentPaid() {
  // Coin drop – descending sine
  playTone({ frequency: 1200, type: 'sine', duration: 0.25, gain: 0.35, attack: 0.005, decay: 0.15, sustain: 0.15, release: 0.05, freqEnd: 400, freqRampTime: 0.2 });
  // Subtle reverb tail
  playTone({ frequency: 800, type: 'sine', duration: 0.3, gain: 0.08, attack: 0.05, decay: 0.15, sustain: 0.1, release: 0.1, startTime: 0.1 });
}

function jail() {
  // Buzzer – low square wave
  playTone({ frequency: 100, type: 'square', duration: 0.35, gain: 0.3, attack: 0.01, decay: 0.05, sustain: 0.9, release: 0.05 });
  playTone({ frequency: 85, type: 'square', duration: 0.3, gain: 0.15, attack: 0.01, decay: 0.05, sustain: 0.8, release: 0.05, startTime: 0.02 });
}

function cardDraw() {
  // Paper snap – very short high-pass noise
  playNoise({ duration: 0.06, filterType: 'highpass', filterFreq: 5000, filterQ: 0.7, gain: 0.35, attack: 0.003, release: 0.02 });
  // Subtle tonal accent
  playTone({ frequency: 2000, type: 'sine', duration: 0.04, gain: 0.08, attack: 0.003, decay: 0.02, sustain: 0.1, release: 0.01, startTime: 0.01 });
}

function buildHouse() {
  // Percussive tap – triangle wave hit
  playTone({ frequency: 800, type: 'triangle', duration: 0.12, gain: 0.4, attack: 0.003, decay: 0.08, sustain: 0.1, release: 0.03, freqEnd: 500, freqRampTime: 0.1 });
  // Knock accent
  playNoise({ duration: 0.04, filterType: 'bandpass', filterFreq: 1500, filterQ: 3, gain: 0.2, attack: 0.002, release: 0.02, startTime: 0.005 });
}

function turnStart() {
  // Bell chime – G5 (784 Hz) with harmonic
  playTone({ frequency: 784, type: 'sine', duration: 1.5, gain: 0.25, attack: 0.005, decay: 0.3, sustain: 0.15, release: 0.8 });
  // 2nd harmonic at lower volume
  playTone({ frequency: 1568, type: 'sine', duration: 1.2, gain: 0.08, attack: 0.005, decay: 0.25, sustain: 0.08, release: 0.7, startTime: 0.01 });
}

function bankruptcy() {
  // Dramatic descending sequence: C4→A3→F3→D3
  const notes = [
    { freq: 261.63, start: 0 },
    { freq: 220.00, start: 0.25 },
    { freq: 174.61, start: 0.50 },
    { freq: 146.83, start: 0.75 },
  ];
  notes.forEach((n, i) => {
    playTone({
      frequency: n.freq,
      type: 'sawtooth',
      duration: 0.3,
      gain: 0.25 - i * 0.04,
      attack: 0.01,
      decay: 0.12,
      sustain: 0.4,
      release: 0.1,
      startTime: n.start,
    });
  });
}

function victory() {
  // Ascending fanfare: C4→E4→G4→C5
  const notes = [
    { freq: 261.63, start: 0, dur: 0.22 },
    { freq: 329.63, start: 0.18, dur: 0.22 },
    { freq: 392.00, start: 0.36, dur: 0.22 },
    { freq: 523.25, start: 0.54, dur: 0.5 },
  ];
  notes.forEach((n) => {
    playTone({
      frequency: n.freq,
      type: 'square',
      duration: n.dur,
      gain: 0.2,
      attack: 0.008,
      decay: 0.06,
      sustain: 0.6,
      release: 0.08,
      startTime: n.start,
    });
    // Bright overtone
    playTone({
      frequency: n.freq * 2,
      type: 'sine',
      duration: n.dur * 0.8,
      gain: 0.06,
      attack: 0.008,
      decay: 0.05,
      sustain: 0.3,
      release: 0.06,
      startTime: n.start,
    });
  });
}

function buttonClick() {
  // Tiny noise pop
  playNoise({ duration: 0.025, filterType: 'bandpass', filterFreq: 4000, filterQ: 1, gain: 0.15, attack: 0.002, release: 0.01 });
}

/* ── Public Singleton ──────────────────────────────────────────────────────── */

export const SoundManager = {
  playDiceRoll() {
    if (!ensureCtx() || muted) return;
    diceRoll();
  },

  playPurchase() {
    if (!ensureCtx() || muted) return;
    purchase();
  },

  playRentPaid() {
    if (!ensureCtx() || muted) return;
    rentPaid();
  },

  playJail() {
    if (!ensureCtx() || muted) return;
    jail();
  },

  playCardDraw() {
    if (!ensureCtx() || muted) return;
    cardDraw();
  },

  playBuildHouse() {
    if (!ensureCtx() || muted) return;
    buildHouse();
  },

  playTurnStart() {
    if (!ensureCtx() || muted) return;
    turnStart();
  },

  playBankruptcy() {
    if (!ensureCtx() || muted) return;
    bankruptcy();
  },

  playVictory() {
    if (!ensureCtx() || muted) return;
    victory();
  },

  playButtonClick() {
    if (!ensureCtx() || muted) return;
    buttonClick();
  },

  volume() { return muted ? 0 : volume; },

  setVolume(value) {
    if (value > 0) {
      volume = value;
      localStorage.setItem('monotrade_volume', String(volume));
    }
    if (muted !== (value === 0)) this.toggleMute();
    if (masterGain) masterGain.gain.value = muted ? 0 : volume / 200;
  },

  toggleMute() {
    muted = !muted;
    localStorage.setItem('monotrade_muted', String(muted));
    if (masterGain) {
      masterGain.gain.setValueAtTime(muted ? 0 : volume / 200, audioCtx.currentTime);
    }
    return muted;
  },

  isMuted() {
    return muted;
  },
};
