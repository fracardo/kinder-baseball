/* Simple sounds made in the browser (no sound files needed) plus spoken umpire calls. */
(function () {
  const BB = (window.BB = window.BB || {});
  let ctx = null;
  let muted = BB.store.get('bb.muted') === '1';

  function ac() {
    if (!ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      ctx = new C();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function noise(duration, filterType, freq, peak, attack) {
    const a = ac();
    if (!a || muted) return;
    const len = Math.floor(a.sampleRate * duration);
    const buf = a.createBuffer(1, len, a.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = a.createBufferSource();
    src.buffer = buf;
    const f = a.createBiquadFilter();
    f.type = filterType;
    f.frequency.value = freq;
    const g = a.createGain();
    const now = a.currentTime;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(peak, now + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    src.connect(f).connect(g).connect(a.destination);
    src.start();
  }

  function tone(freq, duration, type, peak) {
    const a = ac();
    if (!a || muted) return;
    const o = a.createOscillator();
    o.type = type || 'sine';
    o.frequency.value = freq;
    const g = a.createGain();
    const now = a.currentTime;
    g.gain.setValueAtTime(peak || 0.2, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    o.connect(g).connect(a.destination);
    o.start();
    o.stop(now + duration);
  }

  // Ballpark organ: a few drawbars (sine harmonics) with a little tremolo
  function organNote(a, out, freq, start, dur, vol) {
    const g = a.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(vol, start + 0.02);
    g.gain.setValueAtTime(vol, start + Math.max(0.03, dur - 0.06));
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    g.connect(out);
    for (const [mult, level] of [[0.5, 0.5], [1, 1], [2, 0.6], [3, 0.3], [4, 0.2]]) {
      const o = a.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq * mult;
      const lv = a.createGain();
      lv.gain.value = level;
      o.connect(lv).connect(g);
      o.start(start);
      o.stop(start + dur + 0.02);
    }
  }
  const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12); // MIDI number to frequency

  // "Take Me Out to the Ball Game" (1908, public domain): the first two lines, waltz time
  function organIntro() {
    const a = ac();
    if (!a || muted) return 0;
    const beat = 0.27;
    const out = a.createGain();
    out.gain.value = 0.09;
    // tremolo
    const lfo = a.createOscillator();
    const depth = a.createGain();
    lfo.frequency.value = 6;
    depth.gain.value = 0.025;
    lfo.connect(depth).connect(out.gain);
    out.connect(a.destination);
    const t0 = a.currentTime + 0.1;
    // melody: [MIDI note, beats]   Take me out to the ball game, take me out with the crowd
    const melody = [[60, 2], [72, 1], [69, 1], [67, 1], [64, 1], [67, 3], [62, 3], [60, 2], [72, 1], [69, 1], [67, 1], [64, 1], [67, 6]];
    let t = t0;
    for (const [n, b] of melody) {
      organNote(a, out, NOTE(n), t, b * beat * 0.95, 0.9);
      t += b * beat;
    }
    // oom-pah-pah accompaniment, one chord per bar
    const C = [48, [52, 55, 60]];
    const G7 = [43, [53, 55, 59]];
    const bars = [C, C, C, G7, C, C, G7, G7];
    bars.forEach(([bass, chord], i) => {
      const bt = t0 + i * 3 * beat;
      organNote(a, out, NOTE(bass), bt, beat * 0.9, 0.55);
      for (const k of [1, 2]) for (const n of chord) organNote(a, out, NOTE(n), bt + k * beat, beat * 0.6, 0.25);
    });
    const total = t - t0;
    lfo.start(t0);
    lfo.stop(t0 + total + 0.3);
    return total * 1000;
  }

  const Sound = {
    unlock() {
      ac();
    },
    organIntro,
    crack() {
      noise(0.09, 'highpass', 1800, 0.9, 0.003);
      tone(900, 0.06, 'square', 0.08);
    },
    mitt() {
      noise(0.07, 'lowpass', 500, 0.6, 0.004);
    },
    cheer() {
      noise(1.6, 'bandpass', 1100, 0.35, 0.4);
    },
    groan() {
      tone(220, 0.5, 'sawtooth', 0.05);
    },
    click() {
      tone(660, 0.05, 'triangle', 0.08);
    },
    say(text) {
      if (muted || !window.speechSynthesis) return;
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = BB.i18n.getLang() === 'de' ? 'de-DE' : 'en-US';
        u.rate = 1.05;
        u.pitch = 0.9;
        window.speechSynthesis.speak(u);
      } catch (e) {
        /* speech not available: stay silent */
      }
    },
    toggleMute() {
      muted = !muted;
      BB.store.set('bb.muted', muted ? '1' : '0');
      if (muted && window.speechSynthesis) window.speechSynthesis.cancel();
      return muted;
    },
    isMuted() {
      return muted;
    },
  };

  BB.Sound = Sound;
})();
