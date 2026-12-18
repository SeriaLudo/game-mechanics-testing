// Spool: sound effects, all synthesised. Silent until SpoolSound.start() runs from a click or key.
(function () {
  'use strict';
  let ctx = null, out, noise, wind, windFilter, on = true, lastClick = 0;
  try { on = localStorage.getItem('spool-sound') !== 'off'; } catch (e) {}

  function start() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    out = ctx.createGain(); out.gain.value = on ? 0.5 : 0; out.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
    windFilter = ctx.createBiquadFilter(); windFilter.type = 'bandpass'; windFilter.Q.value = 0.8;
    wind = ctx.createGain(); wind.gain.value = 0;
    src.connect(windFilter).connect(wind).connect(out); src.start();
  }

  function tone(type, from, to, dur, vol) {
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(out); o.start(t); o.stop(t + dur);
  }
  function hit(freq, dur, vol) {
    const t = ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise; f.type = 'lowpass'; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(out); s.start(t, Math.random() * 0.5, dur);
  }

  const sounds = {
    anchor() { tone('square', 900, 300, 0.07, 0.25); hit(3000, 0.06, 0.5); },
    jump() { tone('triangle', 240, 480, 0.14, 0.3); },
    cut() { tone('sawtooth', 1400, 200, 0.09, 0.2); hit(6000, 0.05, 0.4); },
    taut() { tone('triangle', 110, 290, 0.35, 0.5); tone('sine', 220, 180, 0.5, 0.3); },
    wall() { hit(700, 0.12, 0.7); },
    land() { hit(500, 0.12, 0.7); },
    fumble() { tone('square', 300, 120, 0.3, 0.15); },
    splat() { hit(900, 0.35, 1); tone('sine', 160, 40, 0.3, 0.9); },
    finish() { [523, 659, 784].forEach((f, i) => setTimeout(() => ctx && tone('triangle', f, f, 0.25, 0.3), i * 90)); },
  };

  globalThis.SpoolSound = {
    start,
    play(name) { if (ctx && sounds[name]) sounds[name](); },
    // Called every frame: wind follows falling speed, the reel clicks with each metre of rope.
    frame(speed, spooling, rope) {
      if (!ctx) return;
      const k = Math.min(1, speed / 45);
      wind.gain.setTargetAtTime(k * k * 0.5, ctx.currentTime, 0.05);
      windFilter.frequency.setTargetAtTime(300 + 1400 * k, ctx.currentTime, 0.05);
      if (!spooling) lastClick = 0;
      else if (rope - lastClick >= 1.5) { lastClick = rope; tone('square', 500 + rope * 14, 400 + rope * 14, 0.025, 0.12); }
    },
    toggle() {
      on = !on;
      try { localStorage.setItem('spool-sound', on ? 'on' : 'off'); } catch (e) {}
      if (out) out.gain.value = on ? 0.5 : 0;
      return on;
    },
    get on() { return on; },
  };
  document.addEventListener('visibilitychange', () => { if (ctx) document.hidden ? ctx.suspend() : ctx.resume(); });
})();
