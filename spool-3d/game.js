// Spool 3D: input, runs, scoring and menus. The physics is in sim.js, the renderer in draw.js.
(async function () {
  'use strict';
  const S = globalThis.Spool, Sound = globalThis.SpoolSound, { CAMERAS, calm, ready } = globalThis.SpoolDraw;
  const $ = id => document.getElementById(id);
  let Draw;
  try { Draw = await ready; } catch (e) {
    console.error(e);
    spoolError(e.stack ? e.message + '\n' + e.stack : e);
    $('play').textContent = "Couldn't start 3D"; $('loadNote').hidden = false;
    return;
  }
  $('play').textContent = 'Play'; $('play').disabled = false;
  const MEDALS = [['Gold', 1.08], ['Silver', 1.2], ['Bronze', 1.4]];   // times the bot's time

  // ---------- Saved progress
  let saved = { best: {}, aim: null, camera: null };
  try { saved = { ...saved, ...JSON.parse(localStorage.getItem('spool3d-v1') || '{}') }; } catch (e) {}
  const save = () => { try { localStorage.setItem('spool3d-v1', JSON.stringify(saved)); } catch (e) {} };
  let trial = {};              // best times that aren't kept: changed tuning and random cliffs

  // ---------- The current course and run
  let tune = { ...S.DEFAULTS }, tuned = false;
  let course, steps, s, par = null, search = null, searchMs = 0;
  let attempts = [], trace = [], mode = 'title', bot = null, endedAt = 0, acc = 0;

  const bests = () => (tuned || course.seed !== undefined ? trial : saved.best);
  const best = () => bests()[course.id];
  const view = () => (CAMERAS[saved.camera] ? saved.camera : calm ? 'corner' : 'behind');   // behind is a lot of motion
  const aim = () => saved.aim || (course.id === 'doorstep' ? 'line' : 'reel');

  function loadCourse(c) {
    course = c; steps = S.buildCourse(c.drops);
    attempts = []; par = null;
    search = S.search(steps, { ...tune });
    $('course').value = c.seed === undefined ? c.id : 'random';
    try { history.replaceState(null, '', c.seed === undefined ? '#' + c.id : '#cliff-' + c.seed); } catch (e) {}
    Draw.build(steps);
    restart();
  }

  function randomCliff(seed = Math.floor(Math.random() * 99999)) {
    loadCourse({ id: 'cliff-' + seed, name: 'Random cliff', seed, drops: S.randomCourse(seed) });
  }

  function restart(asBot) {
    s = S.create(steps, { ...tune });
    trace = []; acc = 0;
    bot = asBot && par ? { plans: par.plans, step: -1, mem: {} } : null;
    if (mode !== 'title') mode = 'run';
    $('result').hidden = true;
    Draw.reset();
    labels();
  }

  // Works out the bot's time a little each frame, so the game never stutters.
  function thinkAboutPar() {
    if (!search) return;
    const until = performance.now() + 5;
    while (performance.now() < until) {
      const n = search.next();
      if (n.done) { par = n.value; search = null; labels(); if (mode === 'title' && par) restart(true); return; }
    }
  }

  function medal(t) {
    if (!par) return null;
    const m = MEDALS.find(([, k]) => t <= par.t * k);
    return m ? m[0] : null;
  }

  // ---------- End of a run
  function ended() {
    endedAt = performance.now();
    if (mode === 'title') { setTimeout(() => mode === 'title' && restart(true), 1200); return; }
    if (bot) { mode = 'over'; show('That was the bot', `${s.t.toFixed(2)}s. It starts spooling at the right spot, hangs ${hangs(s)} of each drop, and cuts as soon as the fall is safe.`); return; }
    mode = 'over';
    const d = s.drops[s.drops.length - 1];
    attempts.push({ hang: d.usable / d.drop, ok: s.done });
    if (s.done) {
      const old = best(), isBest = !old || s.t < old.t, m = medal(s.t);
      if (isBest) { bests()[course.id] = { t: +s.t.toFixed(3), trace }; if (bests() === saved.best) save(); }
      const next = par && MEDALS.slice().reverse().find(([, k]) => s.t > par.t * k);
      show(`${s.t.toFixed(2)}s${m ? ' · ' + m : ''}`,
        [isBest ? (old ? `New best, ${(old.t - s.t).toFixed(2)}s faster.` : 'First time down.') : `${(s.t - old.t).toFixed(2)}s off your best.`,
          `Landed at ${d.impact.toFixed(1)} m/s; ${tune.lethal} is a splat.`,
          next ? `${next[0]} is ${(par.t * next[1]).toFixed(2)}s.` : ''].join(' '));
    } else show(s.dead === 'wall' ? 'Into the wall' : 'Splat', why(d));
    labels();
  }

  function hangs(r) {
    const all = r.drops.map(d => Math.round(100 * d.usable / d.drop));
    return all.length > 3 ? `${Math.min(...all)} to ${Math.max(...all)}%` : all.map(n => n + '%').join(', ');
  }

  function why(d) {
    const v = `You hit at ${d.impact.toFixed(0)} m/s; ${tune.lethal} is the limit.`;
    if (s.dead === 'wall') return `${v} Running off swings you in more gently than jumping.`;
    if (!d.rope) return `${v} There was no rope on you. Let go of the button before the edge to anchor it.`;
    if (!s.rope) return `${v} You cut the rope too early.`;
    const gap = d.drop - d.usable - d.lowered - S.WAIST;
    if (gap <= 0) return `${v} ${(-gap).toFixed(1)} m too much rope: you reached the ground before it went tight.`;
    return `${v} The rope only caught you ${gap.toFixed(1)} m up, too late to slow down. Leave a bit less.`;
  }

  function show(head, text) {
    $('rHead').textContent = head; $('rText').textContent = text;
    $('watch').disabled = !par;
    $('result').hidden = false;
    $('gauge').hidden = !attempts.length;
    Draw.gauge($('gauge'), attempts);
  }

  // ---------- Text that follows the state
  let hintShown = '';
  function labels() {
    const b = best();
    $('goal').textContent = [b ? `Best ${b.t.toFixed(2)}` : '', par ? `Gold ${(par.t * MEDALS[0][1]).toFixed(2)}` : ''].filter(Boolean).join(' · ');
    $('aim').textContent = { line: 'Aim: line', reel: 'Aim: metres', blind: 'Aim: off' }[aim()];
    $('view').textContent = 'Camera: ' + CAMERAS[view()];
    $('mute').textContent = Sound.on ? 'Sound on' : 'Sound off';
  }
  function hint() {
    const touch = document.body.classList.contains('touch');
    let h = '';
    const act = touch ? 'Spool' : 'Space';
    if (mode === 'run' && bot) h = 'Bot playing';
    else if (mode === 'run' && !s.started) h = touch ? 'Hold ▶ to run, hold Spool for rope' : 'Hold → to run, hold Space for rope';
    else if (mode === 'run' && course.id === 'doorstep' && !best()) {
      if (s.spooling) h = `Let go of ${act} to anchor, with the line just above the ground`;
      else if (s.ground && !s.rope) h = `Hold ${act} to spool out rope`;
      else if (s.ground) h = `Run off, or tap ${touch ? 'Jump' : 'Space'} to jump`;
    }
    if (mode === 'run' && !bot && !s.ground && s.rope && s.taut && Math.abs(s.vy) < 6)
      h = touch ? 'Tap Cut to drop, hold Lower for more rope' : 'Space cuts the rope, ↓ lets out more';
    if (h !== hintShown) $('hint').textContent = hintShown = h;
    const a = s.ground ? (s.rope ? 'Jump' : s.spooling ? 'Anchor' : 'Spool') : s.rope ? 'Cut' : '';
    if ($('pA').textContent !== a) $('pA').textContent = a;
    $('pD').hidden = !(mode === 'run' && !s.ground && s.rope);
  }

  // ---------- Input: keyboard and touch both end up in these
  const held = { left: false, right: false, down: false };
  function actionDown() {
    Sound.start();
    if (mode === 'title') return;
    if (mode === 'over') { if (performance.now() - endedAt > 450) restart(); return; }
    if (bot) { restart(); return; }
    S.press(s);
  }
  function actionUp() { if (mode === 'run' && !bot) S.release(s); }
  function start() { Sound.start(); mode = 'run'; $('title').hidden = true; restart(); }

  const KEYS = { ArrowRight: 'right', KeyD: 'right', ArrowLeft: 'left', KeyA: 'left', ArrowDown: 'down', KeyS: 'down' };
  addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|SELECT/.test(e.target.tagName)) return;
    if (KEYS[e.code]) { held[KEYS[e.code]] = true; e.preventDefault(); }
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) mode === 'title' ? start() : actionDown(); }
    if (e.repeat) return;
    if (e.code === 'Enter' && mode === 'title') { e.preventDefault(); start(); }
    if (e.code === 'KeyR' && mode !== 'title') restart();
    if (e.code === 'KeyN' && mode !== 'title') nextCourse();
    if (e.code === 'KeyC') nextCamera();
    if (e.code === 'Escape') showTune(false);
  });
  addEventListener('keyup', e => {
    if (KEYS[e.code]) held[KEYS[e.code]] = false;
    if (e.code === 'Space') { e.preventDefault(); actionUp(); }
  });
  addEventListener('blur', () => { held.left = held.right = held.down = false; actionUp(); });

  const useTouch = () => document.body.classList.add('touch');
  if (matchMedia('(pointer: coarse)').matches) useTouch();
  addEventListener('touchstart', useTouch, { once: true, passive: true });
  addEventListener('contextmenu', e => e.preventDefault());
  function pad(id, down, up) {
    const el = $(id);
    let finger = null;
    el.addEventListener('pointerdown', e => {
      e.preventDefault(); finger = e.pointerId;
      try { el.setPointerCapture(finger); } catch (err) {}
      el.classList.add('on'); down();
    });
    const end = e => { if (e.pointerId !== finger) return; finger = null; el.classList.remove('on'); up(); };
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(n, end);
  }
  pad('pL', () => { held.left = true; }, () => { held.left = false; });
  pad('pR', () => { held.right = true; }, () => { held.right = false; });
  pad('pD', () => { held.down = true; }, () => { held.down = false; });
  pad('pA', actionDown, actionUp);

  // ---------- Menus
  function nextCourse() {
    const i = S.COURSES.findIndex(c => c.id === course.id);
    if (i >= 0 && i < S.COURSES.length - 1) loadCourse(S.COURSES[i + 1]); else randomCliff();
  }
  const click = (id, fn) => $(id).addEventListener('click', e => { e.currentTarget.blur(); fn(); });
  $('course').innerHTML = S.COURSES.map(c => `<option value="${c.id}">${c.name}</option>`).join('') + '<option value="random">Random cliff</option>';
  $('course').addEventListener('change', e => {
    e.target.blur();
    const c = S.COURSES.find(k => k.id === e.target.value);
    if (mode === 'title') { mode = 'run'; $('title').hidden = true; }
    c ? loadCourse(c) : randomCliff();
  });
  click('play', start);
  click('again', () => restart());
  click('next', nextCourse);
  click('watch', () => restart(true));
  click('mute', () => { Sound.start(); Sound.toggle(); labels(); });
  click('aim', () => { saved.aim = { line: 'reel', reel: 'blind', blind: 'line' }[aim()]; save(); labels(); });
  function nextCamera() {
    const all = Object.keys(CAMERAS);
    saved.camera = all[(all.indexOf(view()) + 1) % all.length];
    save(); Draw.setCamera(view()); labels();
  }
  click('view', nextCamera);
  const showTune = open => { $('tune').hidden = !open; $('tuneBtn').setAttribute('aria-expanded', open); };
  click('tuneBtn', () => showTune($('tune').hidden));
  click('tClose', () => showTune(false));

  const SLIDERS = [
    ['gravity', 'Gravity', 8, 45, 1], ['run', 'Run speed', 4, 18, 0.5], ['spoolRate', 'Spool speed', 8, 50, 1],
    ['spoolRun', 'Speed while spooling', 0.2, 1, 0.05], ['stiffness', 'Rope stiffness', 250, 4000, 50], ['damping', 'Rope damping', 0.02, 1, 0.02],
    ['lethal', 'Splat speed', 6, 30, 0.5], ['jump', 'Jump', 0, 14, 0.5], ['lower', 'Lowering speed', 0, 25, 1],
  ];
  function drawSliders() {
    $('sliders').innerHTML = SLIDERS.map(([k, name, lo, hi, step]) =>
      `<label for="t-${k}"><span>${name}</span><span id="v-${k}">${tune[k]}</span><input type="range" id="t-${k}" min="${lo}" max="${hi}" step="${step}" value="${tune[k]}"></label>`).join('');
  }
  function retuned() {
    tuned = SLIDERS.some(([k]) => tune[k] !== S.DEFAULTS[k]);
    trial = {};
    if (mode === 'title') { mode = 'run'; $('title').hidden = true; }
    loadCourse(course);
  }
  $('sliders').addEventListener('input', e => { const k = e.target.id.slice(2); tune[k] = +e.target.value; $('v-' + k).textContent = tune[k]; });
  $('sliders').addEventListener('change', e => { e.target.blur(); retuned(); });
  click('tReset', () => { tune = { ...S.DEFAULTS }; drawSliders(); retuned(); });
  click('tCopy', () => {
    const text = JSON.stringify(Object.fromEntries(SLIDERS.map(([k]) => [k, tune[k]])));
    const say = t => { $('tNote').textContent = t; };
    try { navigator.clipboard.writeText(text).then(() => say('Copied.'), () => say(text)); } catch (e) { say(text); }
  });
  drawSliders();

  // ---------- Loop
  function tick() {
    let dir = (held.right ? 1 : 0) - (held.left ? 1 : 0);
    if (mode === 'title' && !bot) dir = 0;
    if (bot) {
      if (bot.step !== s.step) { bot.step = s.step; bot.mem = {}; }
      dir = s.done || s.dead ? 0 : S.botStep(s, bot.plans[s.step] || bot.plans[0], bot.mem);
    }
    S.advance(s, dir, held.down && !bot);
    for (const e of s.events) { if (mode !== 'title') Sound.play(e); Draw.effect(e, s); }
    s.events.length = 0;
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const live = !s.dead && !s.done;
    if (live) {
      acc += dt;
      while (acc >= S.STEP && !s.dead && !s.done) { acc -= S.STEP; tick(); }
      if (s.started && !bot) while (trace.length <= s.t * 30) trace.push([+s.x.toFixed(2), +s.y.toFixed(2)]);
      if (s.dead || s.done) ended();
    }
    thinkAboutPar();
    const touch = document.body.classList.contains('touch');
    const b = !bot && best(), ghost = b && b.trace && live && s.started && b.trace[Math.floor(s.t * 30)];
    Draw.frame(s, { dt, now: now / 1000, aim: aim(), ghost, insets: { top: innerHeight < 480 ? 60 : 110, bottom: touch ? (innerHeight < 480 ? 40 : 130) : 24 } });
    Sound.frame(live && !s.ground && mode !== 'title' ? Math.hypot(s.vx, s.vy) : 0, s.spooling, s.spool);
    $('time').textContent = s.t.toFixed(2);
    hint();
    requestAnimationFrame(frame);
  }

  Draw.setCamera(view());
  const id = location.hash.slice(1), cliff = /^cliff-(\d{1,5})$/.exec(id);
  if (cliff) randomCliff(+cliff[1]); else loadCourse(S.COURSES.find(c => c.id === id) || S.COURSES[0]);
  labels();
  requestAnimationFrame(frame);
})();
