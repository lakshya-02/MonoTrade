// ─── Sound Manager ──────────────────────────────────────────────────────────
// One Web Audio master mixes the original instrumental loop and effect bus.
// AudioContext is lazily initialised on first user interaction.
// ─────────────────────────────────────────────────────────────────────────────

import { diceImpactTimes } from '../utils/dicePresentationTiming.js';

let audioCtx = null;
let masterGain = null;
let effectsGain = null;
let musicGain = null;
let muted = typeof localStorage !== 'undefined' && localStorage.getItem('monotrade_muted') === 'true';
let noiseBuffer = null;
let musicEnabled = globalThis.localStorage?.getItem('monotrade_music') !== 'false';
let volume = Math.min(100, Math.max(1, Number(globalThis.localStorage?.getItem('monotrade_volume')) || 80));

const TRACK_URL = new URL('./harbour-lanterns.mp3', import.meta.url).href;
// Original 64-second score, rendered with a circular tail and edge taper.
// End at the composed bar boundary rather than at MP3 encoder padding.
const TRACK_LOOP_END = 64;
const MUSIC_LEVEL = 0.82;
const EFFECT_LEVEL = 0.62;
const level = () => muted || document.hidden ? 0 : 0.85 * (volume / 100);

let activated = false;
let lastGestureAt = -Infinity;
let gestureVersion = 0;
let resumeGesture = -1;
let resumePromise = null;
let musicBuffer = null;
let musicLoad = null;
let musicSource = null;
let musicOffset = 0;
let musicStartedAt = 0;
let fallbackOnly = false;
let fallbackTrack = null;
let fallbackPlay = null;

function updateMaster() {
  if (masterGain) {
    const gain = masterGain.gain;
    const now = audioCtx.currentTime;
    gain.cancelScheduledValues(now);
    if (!level()) gain.setValueAtTime(0, now);
    else gain.setTargetAtTime(level(), now, .015);
  }
  if (fallbackTrack) {
    fallbackTrack.muted = muted || document.hidden;
    // iOS ignores element volume in some builds; Web Audio is preferred there.
    try { fallbackTrack.volume = level() * MUSIC_LEVEL; } catch (_) {}
  }
}

function loopEnd() {
  return Math.min(TRACK_LOOP_END, musicBuffer.duration);
}

function stopMusicSource() {
  if (!musicSource) return;
  musicOffset = (musicOffset + Math.max(0, audioCtx.currentTime - musicStartedAt)) % loopEnd();
  const source = musicSource;
  musicSource = null;
  try { source.stop(); } catch (_) {}
  source.disconnect();
}

function musicAllowed() {
  return activated && !muted && musicEnabled && !document.hidden;
}

// Fallback for browser builds without Web Audio or MP3 buffer decoding. The
// exact same local file is retained; no substitute asset or synthesized cue.
function syncFallback() {
  if (!musicAllowed()) {
    fallbackTrack?.pause();
    return;
  }
  if (!fallbackTrack) {
    fallbackTrack = new Audio(TRACK_URL);
    fallbackTrack.loop = true;
    fallbackTrack.preload = 'auto';
  }
  updateMaster();
  if (!fallbackTrack.paused || fallbackPlay) return;
  try {
    fallbackPlay = Promise.resolve(fallbackTrack.play()).catch(() => {}).finally(() => {
      fallbackPlay = null;
      if (!musicAllowed()) fallbackTrack.pause();
    });
  } catch (_) {}
}

function syncMusic() {
  if (!musicAllowed()) {
    stopMusicSource();
    fallbackTrack?.pause();
    return;
  }
  if (fallbackOnly) {
    syncFallback();
    return;
  }
  if (audioCtx?.state !== 'running') {
    stopMusicSource();
    return;
  }
  if (musicSource) return;
  if (!musicBuffer) {
    if (!musicLoad) {
      const context = audioCtx;
      musicLoad = fetch(TRACK_URL)
        .then(response => {
          if (!response.ok) throw Error('Track unavailable');
          return response.arrayBuffer();
        })
        .then(data => new Promise((resolve, reject) => context.decodeAudioData(data, resolve, reject)))
        .then(buffer => { musicBuffer = buffer; })
        .catch(() => { fallbackOnly = true; })
        .finally(() => { musicLoad = null; syncMusic(); });
    }
    return;
  }
  const source = audioCtx.createBufferSource();
  source.buffer = musicBuffer;
  source.loop = true;
  source.loopEnd = loopEnd();
  source.connect(musicGain);
  musicStartedAt = audioCtx.currentTime;
  const gain = musicGain.gain;
  gain.cancelScheduledValues(musicStartedAt);
  gain.setValueAtTime(0, musicStartedAt);
  gain.linearRampToValueAtTime(MUSIC_LEVEL, musicStartedAt + .18);
  source.start(musicStartedAt, musicOffset % source.loopEnd);
  musicSource = source;
}

function init() {
  if (audioCtx || fallbackOnly) return !!audioCtx;
  if (!activated) return false;
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context) { fallbackOnly = true; return false; }
  try {
    const context = new Context();
    const master = context.createGain();
    const effects = context.createGain();
    const music = context.createGain();
    master.gain.value = level();
    effects.gain.value = EFFECT_LEVEL;
    music.gain.value = MUSIC_LEVEL;
    effects.connect(master);
    music.connect(master);
    master.connect(context.destination);
    audioCtx = context;
    masterGain = master;
    effectsGain = effects;
    musicGain = music;
    audioCtx.addEventListener('statechange', syncMusic);
    return true;
  } catch (_) {
    fallbackOnly = true;
    return false;
  }
}

function ensureCtx(fromGesture = false) {
  if (!activated || document.hidden || muted) return false;
  const ready = init();
  // Safari can use "interrupted" and leave resume pending until a fresh
  // gesture. A gesture may retry once, even while an old attempt hangs.
  const retry = fromGesture && resumeGesture !== gestureVersion;
  if (ready && audioCtx.state !== 'running' && audioCtx.state !== 'closed' && (!resumePromise || retry)) {
    try {
      const attempt = Promise.resolve(audioCtx.resume()).catch(() => {});
      resumePromise = attempt;
      resumeGesture = fromGesture ? gestureVersion : -1;
      attempt.then(() => {
        if (resumePromise === attempt) resumePromise = null;
        syncMusic();
      });
    } catch (_) {}
  }
  syncMusic();
  return ready && audioCtx.state === 'running';
}

function activate(event) {
  if (!event.isTrusted || event.repeat) return;
  activated = true;
  const now = performance.now();
  // A click immediately following pointerup/keydown is the same gesture.
  if (event.type !== 'click' || now - lastGestureAt > 100) gestureVersion++;
  lastGestureAt = now;
  // A first tap on the mute action must not briefly start music; the actual
  // setting handlers unlock synchronously when the user turns audio on.
  if (event.target.closest?.('#btn-sound,.btn-mute,[name="game-volume"],[name="background-music"]')) return;
  ensureCtx(true);
}
document.addEventListener('pointerup', activate, { capture: true, passive: true });
document.addEventListener('keydown', activate, { capture: true });
document.addEventListener('click', activate, { capture: true, passive: true });
if (!window.PointerEvent) document.addEventListener('touchend', activate, { capture: true, passive: true });
document.addEventListener('visibilitychange', () => {
  updateMaster();
  if (document.hidden) syncMusic();
  else ensureCtx();
});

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
  env.connect(effectsGain);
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
  env.connect(effectsGain);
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
  // Match the shared 500ms presentation, including staggered die contacts.
  for (const { at, main } of diceImpactTimes(reduced)) {
    knock((main ? 340 : 490) + Math.random() * 65, at, main ? .30 : .13);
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

// Distinct, short original cues; keep frequent events below the music mix.
function pawnArrival() {
  knock(300, 0, .18);
  playTone({ frequency: 520, type: 'sine', duration: .12, gain: .045, attack: .003, decay: .035, sustain: .2, release: .065, startTime: .018 });
}

function auctionOpen() {
  knock(280, 0, .3);
  playTone({ frequency: 587.33, type: 'triangle', duration: .21, gain: .15, attack: .005, decay: .05, sustain: .25, release: .12, startTime: .055 });
  playTone({ frequency: 880, type: 'sine', duration: .24, gain: .075, attack: .008, decay: .05, sustain: .3, release: .15, startTime: .085 });
}

function tradeAccepted() {
  // A two-way exchange: alternating knocks, followed by a gentle shared chord.
  knock(390, 0, .18); knock(520, .09, .18);
  for (const frequency of [392, 493.88, 587.33]) {
    playTone({ frequency, type: 'triangle', duration: .34, gain: .09, attack: .014, decay: .07, sustain: .42, release: .19, startTime: .16 });
  }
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

function playEffect(play) {
  if (muted || document.hidden) return;
  if (ensureCtx(performance.now() - lastGestureAt < 200)) {
    play();
    return;
  }
  // Keep a first-click cue if resume completes promptly, but never queue
  // stale roll, trade or turn sounds across an OS audio interruption.
  const requestedAt = performance.now();
  if (resumePromise && requestedAt - lastGestureAt < 200) {
    resumePromise.then(() => {
      if (!muted && !document.hidden && audioCtx?.state === 'running' && performance.now() - requestedAt < 250) play();
    });
  }
}

function effect(play) {
  return () => playEffect(play);
}

export const SoundManager = {
  playDiceRoll: effect(diceRoll),
  playPawnArrival: effect(pawnArrival),
  playAuctionOpen: effect(auctionOpen),
  playTradeAccepted: effect(tradeAccepted),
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
      const frequency = 420 + 75 * [...button.parentElement.children].indexOf(button);
      playEffect(() => knock(frequency, 0, .28));
    } else {
      SoundManager.playButtonClick();
    }
  },

  volume() { return muted ? 0 : volume; },

  musicEnabled() { return musicEnabled; },

  setMusicEnabled(enabled) {
    musicEnabled = enabled;
    localStorage.setItem('monotrade_music', String(enabled));
    if (enabled) ensureCtx(performance.now() - lastGestureAt < 200);
    else syncMusic();
  },

  setVolume(value) {
    if (!Number.isFinite(value) || value < 0 || value > 100) return;
    if (value > 0) {
      volume = value;
      localStorage.setItem('monotrade_volume', String(volume));
    }
    if (muted !== (value === 0)) this.toggleMute();
    else {
      updateMaster();
      if (!muted) ensureCtx(performance.now() - lastGestureAt < 200);
    }
  },

  toggleMute() {
    muted = !muted;
    localStorage.setItem('monotrade_muted', String(muted));
    updateMaster();
    if (muted) syncMusic();
    else ensureCtx(performance.now() - lastGestureAt < 200);
    return muted;
  },

  isMuted() {
    return muted;
  },
};
