// ─── Sound Manager ──────────────────────────────────────────────────────────
// One Web Audio master gain mixes the instrumental loop and synthesized effects.
// AudioContext is lazily initialised on first user interaction.
// ─────────────────────────────────────────────────────────────────────────────

let audioCtx = null;
let masterGain = null;
let muted = typeof localStorage !== 'undefined' && localStorage.getItem('monotrade_muted') === 'true';
let noiseBuffer = null;
let music;
let musicEnabled = globalThis.localStorage?.getItem('monotrade_music') !== 'false';

let volume = Math.min(100, Math.max(1, Number(globalThis.localStorage?.getItem('monotrade_volume')) || 60));
const level = () => muted ? 0 : 0.65 * (volume / 100) ** 2;

/* ── helpers ───────────────────────────────────────────────────────────────── */

function syncMusic() {
  if (muted || !musicEnabled || document.hidden) {
    music?.pause();
    return;
  }
  if (!music) {
    music = new Audio(new URL('./evening-market.mp3', import.meta.url).href);
    music.loop = true;
    const musicGain = audioCtx.createGain();
    // Keep the existing instrumental under the dice, cards and trade cues.
    musicGain.gain.value = 0.72;
    audioCtx.createMediaElementSource(music).connect(musicGain).connect(masterGain);
  }
  // Browsers can require a fresh gesture after switching tabs.
  if (music.paused) music.play().catch(() => {});
}

function init() {
  if (audioCtx) return true;
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return false;
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = level();
    masterGain.connect(audioCtx.destination);
    document.addEventListener('visibilitychange', syncMusic);
    return true;
  } catch (_) {
    return false;
  }
}

function ensureCtx() {
  if (document.hidden || !init()) return false;
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  syncMusic();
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

// Pair a hollow wooden knock with a short edge click.
function knock(frequency, startTime, gain) {
  playTone({ frequency, type: 'triangle', freqEnd: frequency * .68, duration: .065,
    attack: .002, decay: .026, sustain: .12, release: .03, gain, startTime });
  playNoise({ filterFreq: frequency * 5, duration: .032, attack: .001, release: .029, gain: gain * .7, startTime });
}

function diceRoll() {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Follow the throw, the two staggered impacts at 760/820ms, then the bounce.
  const hits = reduced ? [0, .055] : [0, .053, .122, .207, .755, .815, .97, 1.03];
  for (const t of hits) {
    const impact = t > .7 && t < .9;
    knock((impact ? 340 : 490) + Math.random() * 95, t, impact ? .45 : .24);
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
  knock(240, 0, .4);
  knock(175, .12, .36);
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

function chime(notes, spacing) {
  notes.forEach((frequency, i) => {
    const startTime = i * spacing;
    playTone({ frequency, type: 'triangle', duration: .34, gain: .24, attack: .006,
      decay: .09, sustain: .25, release: .22, startTime });
    playTone({ frequency: frequency * 2, duration: .18, gain: .07, attack: .004,
      decay: .06, sustain: .15, release: .1, startTime });
  });
}

function effect(play) {
  return () => {
    if (!muted && ensureCtx()) play();
  };
}

export const SoundManager = {
  playDiceRoll: effect(diceRoll),
  playPurchase: effect(purchase),
  playRentPaid: effect(rentPaid),
  playJail: effect(jail),
  playCardDraw: effect(cardDraw),
  playBuildHouse: effect(buildHouse),
  playTurnStart: effect(() => chime([523, 784], .11)),
  playBankruptcy: effect(() => chime([262, 220, 175, 147], .2)),
  playVictory: effect(() => chime([392, 523, 659, 784, 1047], .13)),
  playButtonClick: effect(() => knock(540, 0, .18)),
  playBid: effect(() => knock(830, 0, .3)),

  onButtonClick(event) {
    const button = event.target.closest('button:enabled');
    if (!button || button.matches('#btn-sound,.btn-mute')) return;
    if (button.matches('.lobby-emoji-btn')) {
      if (!muted && ensureCtx()) knock(420 + 75 * [...button.parentElement.children].indexOf(button), 0, .28);
    } else {
      SoundManager.playButtonClick();
    }
  },

  volume() { return muted ? 0 : volume; },

  musicEnabled() { return musicEnabled; },

  setMusicEnabled(enabled) {
    musicEnabled = enabled;
    localStorage.setItem('monotrade_music', String(enabled));
    if (masterGain) syncMusic();
  },

  setVolume(value) {
    if (!Number.isFinite(value) || value < 0 || value > 100) return;
    if (value > 0) {
      volume = value;
      localStorage.setItem('monotrade_volume', String(volume));
    }
    if (muted !== (value === 0)) this.toggleMute();
    else if (masterGain) masterGain.gain.setTargetAtTime(level(), audioCtx.currentTime, .01);
  },

  toggleMute() {
    muted = !muted;
    localStorage.setItem('monotrade_muted', String(muted));
    if (masterGain) {
      masterGain.gain.setTargetAtTime(level(), audioCtx.currentTime, .005);
    }
    if (muted) music?.pause();
    else ensureCtx();
    return muted;
  },

  isMuted() {
    return muted;
  },
};
