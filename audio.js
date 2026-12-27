/*
 * Pollen Panic sound: every effect and the music are made live with the Web Audio API,
 * so there are no sound files to download.
 *
 * Music: a retro MIDI-style arrangement inspired by Rimsky-Korsakov's "Flight of the Bumblebee"
 * (1900, public domain), written for this game.
 *
 * Phones only allow sound after the first tap, so nothing plays until then.
 */
(function () {
  'use strict';

  const store = {
    get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
  };
  let sfxOn = store.get('pp-sfx', '1') === '1';
  let musicOn = store.get('pp-music', '1') === '1';

  // ---- Volume knobs (0-1) ----
  const SFX_VOLUME = 0.55;
  const MUSIC_VOLUME = 0.24;

  let ctx = null, master = null, sfxBus = null, musicBus = null;
  function init() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    // A gentle limiter so lots of sounds at once never get harsh or loud.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.knee.value = 12; comp.ratio.value = 6;
    comp.attack.value = 0.003; comp.release.value = 0.15;
    master = ctx.createGain(); master.gain.value = 0.9;
    sfxBus = ctx.createGain(); sfxBus.gain.value = sfxOn ? SFX_VOLUME : 0;
    musicBus = ctx.createGain(); musicBus.gain.value = 0;
    sfxBus.connect(comp); musicBus.connect(comp); comp.connect(master); master.connect(ctx.destination);
    return true;
  }

  // ---- Little building block: one note with a quick fade in/out ----
  let voices = 0;
  const MAX_VOICES = 14; // skip new effects if this many are already sounding
  function tone(o) {
    // o: { type, f, f2 (slide to), t (start), d (length), v (volume), lp (low-pass Hz), bus }
    const t = o.t || ctx.currentTime, d = o.d, bus = o.bus || sfxBus;
    const osc = ctx.createOscillator();
    osc.type = o.type || 'square';
    osc.frequency.setValueAtTime(o.f, t);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t + d);
    if (o.detune) osc.detune.value = o.detune;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.v, t + Math.min(0.006, d / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    let node = osc;
    if (o.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; osc.connect(f); node = f; }
    node.connect(g); g.connect(bus);
    if (bus === sfxBus) { voices++; osc.onended = () => { voices--; }; }
    osc.start(t); osc.stop(t + d + 0.02);
  }

  const lastAt = {};
  function ready(kind, gapMs) {
    if (!ctx || !sfxOn || ctx.state !== 'running') return false;
    const now = performance.now();
    if (lastAt[kind] && now - lastAt[kind] < gapMs) return false;
    if (voices >= MAX_VOICES && kind !== 'bad') return false;
    lastAt[kind] = now;
    return true;
  }
  const jitter = (n) => 1 + (Math.random() - 0.5) * n;

  // ---- Effects ----
  const sfx = {
    // A tap that missed: a soft, short pop.
    pop() {
      if (!ready('pop', 30)) return;
      const j = jitter(0.15);
      tone({ type: 'sine', f: 560 * j, f2: 240 * j, d: 0.055, v: 0.18 });
    },
    // Points! Two quick bright notes going up.
    good() {
      if (!ready('good', 25)) return;
      const t = ctx.currentTime, j = jitter(0.04);
      tone({ type: 'square', f: 988 * j, t, d: 0.045, v: 0.07, lp: 4200 });
      tone({ type: 'square', f: 1319 * j, t: t + 0.04, d: 0.07, v: 0.07, lp: 4200 });
    },
    // Gold: a sparkly little run up.
    gold() {
      if (!ready('gold', 60)) return;
      const t = ctx.currentTime;
      [1047, 1319, 1568, 2093, 2637].forEach((f, i) => tone({ type: i % 2 ? 'triangle' : 'square', f, t: t + i * 0.035, d: 0.09, v: 0.06, lp: 6000 }));
    },
    // Lost points: a low grumpy buzz going down.
    bad() {
      if (!ready('bad', 60)) return;
      const t = ctx.currentTime;
      tone({ type: 'sawtooth', f: 220, f2: 92, t, d: 0.17, v: 0.11, lp: 1300 });
      tone({ type: 'sawtooth', f: 226, f2: 95, t, d: 0.17, v: 0.07, lp: 1300 });
    },
    // Two balls bouncing: a tiny, quiet tick. Plays at most every 70 ms.
    bounce() {
      if (!ready('bounce', 70)) return;
      tone({ type: 'sine', f: 1100 * jitter(0.35), d: 0.022, v: 0.035 });
    },
    // Countdown: 3, 2, 1 = short beeps; 0 = GO.
    count(n) {
      if (!ready('count' + n, 200)) return;
      if (n > 0) tone({ type: 'square', f: 659, d: 0.09, v: 0.08, lp: 3000 });
      else tone({ type: 'square', f: 1319, d: 0.2, v: 0.08, lp: 3500 });
    },
    // Time's up: a short three-note "ta-da".
    end() {
      if (!ready('end', 500)) return;
      const t = ctx.currentTime;
      [[784, 0], [659, 0.11], [1047, 0.22]].forEach(([f, dt], i) => tone({ type: 'square', f, t: t + dt, d: i === 2 ? 0.3 : 0.1, v: 0.08, lp: 3500 }));
    },
  };

  // ---- Music ----
  // A small "MIDI band": a bowed-string style lead, plucked bass, off-beat chord stabs and light drums.
  // Notes are MIDI numbers (69 = A4). Each step is a sixteenth note.
  const P1 = [0, -1, -2, -3, -4, 1, 0, -1];      // the buzzing turn
  const P2 = [-2, -3, -4, -5, -4, -3, -2, -1];   // ...and back up
  const P3 = [0, -1, -2, -3, -4, -3, -2, -1];    // the hovering figure
  const RUN1 = [0, -1, -2, -3, -2, -3, -4, -5];  // the famous falling opening
  const RUN2 = [-4, -5, -6, -7, -8, -9, -10, -11];
  const Am = [57, 60, 64], Dm = [62, 65, 69], EM = [64, 68, 71];
  // [figure, starting note, bass root, chord]; the intro plays once, then the rest loops
  const INTRO = [
    [RUN1, 88, 40, EM], [RUN2, 88, 40, EM], [RUN1, 76, 40, EM], [RUN2, 76, 40, EM],
  ];
  const P4 = [0, 1, 0, -1, 0, 1, 0, -1];       // the trilling buzz
  const LOOP = [
    // main theme in A
    [P1, 69, 45, Am], [P2, 69, 45, Am], [P1, 69, 45, Am], [P2, 69, 45, Am],
    [P3, 69, 45, Am], [P3, 69, 45, Am], [P3, 69, 45, Am], [P3, 69, 45, Am],
    // up a fourth, in D
    [P1, 74, 50, Dm], [P2, 74, 50, Dm], [P1, 74, 50, Dm], [P2, 74, 50, Dm],
    [P3, 74, 50, Dm], [P3, 74, 50, Dm], [P3, 69, 45, Am], [P3, 69, 45, Am],
    // trilling, then the theme an octave higher
    [P4, 69, 45, Am], [P4, 69, 45, Am], [P4, 74, 50, Dm], [P4, 76, 40, EM],
    [P1, 81, 45, Am], [P2, 81, 45, Am], [P1, 81, 45, Am], [P2, 81, 45, Am],
    // in E
    [P1, 76, 40, EM], [P2, 76, 40, EM], [P1, 76, 40, EM], [P2, 76, 40, EM],
    [P3, 76, 40, EM], [P3, 76, 40, EM], [P3, 69, 45, Am], [P3, 69, 45, Am],
    // falling runs back to the start
    [RUN1, 88, 40, EM], [RUN2, 88, 40, EM], [RUN1, 76, 40, EM], [RUN2, 76, 40, EM],
    [P1, 69, 45, Am], [P2, 69, 45, Am], [P3, 69, 45, Am], [P3, 69, 45, Am],
    [RUN1, 76, 40, EM], [RUN2, 76, 40, EM], [RUN1, 76, 40, EM], [RUN2, 76, 40, EM],
  ]; // about 32 seconds before it repeats
  const STEP = 0.09;         // seconds per sixteenth note
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

  let noiseBuf = null;
  function noise(t, d, v, type, freq) {
    if (!noiseBuf) {
      noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.25), ctx.sampleRate);
      const ch = noiseBuf.getChannelData(0);
      for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource(); src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    src.connect(f); f.connect(g); g.connect(musicBus);
    src.start(t); src.stop(t + d + 0.02);
  }

  // Lead: a sawtooth and a square slightly out of tune with each other, softened by a filter,
  // notes joined smoothly (like a violin playing fast).
  function lead(m, t) {
    const f = hz(m), d = STEP * 1.08;
    tone({ type: 'sawtooth', f, t, d, v: 0.075, lp: 2400, detune: -7, bus: musicBus });
    tone({ type: 'square', f, t, d, v: 0.04, lp: 2000, detune: 7, bus: musicBus });
  }
  // Bass: a plucked low note (triangle, with a little square for punch).
  function bass(m, t) {
    tone({ type: 'triangle', f: hz(m), t, d: STEP * 2.6, v: 0.3, bus: musicBus });
    tone({ type: 'square', f: hz(m), t, d: STEP * 0.9, v: 0.035, lp: 700, bus: musicBus });
  }
  // Chord stab on the off-beat ("oom-PAH").
  function stab(chord, t) {
    chord.forEach((m) => tone({ type: 'triangle', f: hz(m), t, d: STEP * 1.3, v: 0.07, lp: 2500, bus: musicBus }));
  }

  let musicTimer = 0, nextTime = 0, step = 0;
  function scheduleMusic() {
    while (nextTime < ctx.currentTime + 0.25) {
      const k = Math.floor(step / 8), i = step % 8;
      const bar = k < INTRO.length ? INTRO[k] : LOOP[(k - INTRO.length) % LOOP.length];
      const [fig, base, root, chord] = bar;
      const t = nextTime;
      lead(base + fig[i], t);
      if (i === 0) bass(root, t);                 // beat 1 of each half-bar: bass
      if (i === 4) { stab(chord, t); bass(root + 12, t); } // beat 2: chord + higher bass
      if (i % 2 === 0) noise(t, 0.025, 0.05, 'highpass', 7000);  // hi-hat on eighths
      if (i === 4) noise(t, 0.09, 0.09, 'bandpass', 1800);       // snare on the off-beat
      nextTime += STEP; step++;
    }
  }
  function startMusic() {
    if (!ctx || musicTimer || !musicOn) return;
    nextTime = ctx.currentTime + 0.1;
    step = 0; // start from the intro each time music is switched on
    musicBus.gain.cancelScheduledValues(ctx.currentTime);
    musicBus.gain.setValueAtTime(0.0001, ctx.currentTime);
    musicBus.gain.exponentialRampToValueAtTime(MUSIC_VOLUME, ctx.currentTime + 0.8);
    scheduleMusic();
    musicTimer = setInterval(scheduleMusic, 60);
  }
  function stopMusic() {
    if (!musicTimer) return;
    clearInterval(musicTimer); musicTimer = 0;
    musicBus.gain.cancelScheduledValues(ctx.currentTime);
    musicBus.gain.setValueAtTime(musicBus.gain.value, ctx.currentTime);
    musicBus.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.2);
  }

  // ---- Turning things on: phones need a tap first ----
  function unlock() {
    if (!init()) return;
    if (ctx.state !== 'running') ctx.resume();
    startMusic();
  }
  ['pointerdown', 'keydown', 'touchend'].forEach((ev) => window.addEventListener(ev, unlock, { capture: true, passive: true }));

  // Go quiet when the app is in the background.
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) { ctx.suspend(); }
    else { ctx.resume(); }
  });

  window.PPAudio = {
    sfx,
    get sfxOn() { return sfxOn; },
    get musicOn() { return musicOn; },
    setSfx(on) {
      sfxOn = !!on; store.set('pp-sfx', sfxOn ? '1' : '0');
      if (ctx) sfxBus.gain.setTargetAtTime(sfxOn ? SFX_VOLUME : 0, ctx.currentTime, 0.02);
    },
    setMusic(on) {
      musicOn = !!on; store.set('pp-music', musicOn ? '1' : '0');
      if (!ctx) return;
      if (musicOn) startMusic(); else stopMusic();
    },
  };
})();
