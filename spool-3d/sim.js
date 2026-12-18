// Spool: the simulation. No drawing, sound or DOM in here, so it runs the same in the
// browser and in Node (see test/). Units are metres and seconds; y points up.
(function () {
  'use strict';

  const STEP = 1 / 240;        // fixed time step
  const HALF = 0.4;            // half the runner's width
  const WAIST = 1.1;           // the rope is tied this far above the feet
  const MIN_ROPE = 2;          // less than this on release counts as a tap

  const DEFAULTS = {
    gravity: 22,               // m/s²
    run: 9,                    // top running speed, m/s
    spoolRun: 0.7,             // share of top speed while spooling
    spoolRate: 22,             // metres of rope per second held
    jump: 5,                   // take-off speed, m/s
    stiffness: 900,            // pull (m/s²) at 100% stretch; lower is bouncier
    damping: 0.22,             // 0 bounces forever, 1 doesn't bounce
    lethal: 14,                // landing faster than this is a splat, m/s
    wallLethal: 24,            // the same for hitting the cliff face sideways
    lower: 4,                  // metres of rope per second let out while hanging
    airControl: 5,             // sideways push in the air, m/s²
    terminal: 70,              // free-fall speed limit, m/s
  };

  // A course is a list of [runway, drop]. It becomes steps going down to the right.
  function buildCourse(drops, floor = 70) {
    const steps = [];
    let x = 0, y = 0;
    for (const [runway, drop] of drops) {
      steps.push({ x0: x, x1: x + runway, y, drop });
      x += runway;
      y -= drop;
    }
    steps.push({ x0: x, x1: x + floor, y, drop: 0 });
    return steps;
  }

  function create(steps, tune) {
    return {
      steps, tune: tune || DEFAULTS,
      t: 0, started: false,
      x: 2, y: 0, vx: 0, vy: 0,
      ground: true, step: 0,
      spooling: false, spool: 0,
      rope: null,              // {x, y, len, spooled, step} once anchored; len grows if you lower
      pull: 0, stretch: 0,     // rope tension (m/s²) and stretch (m), for drawing and sound
      held: false,
      dead: null,              // 'splat' | 'wall'
      done: false,
      impact: 0,
      drops: [],               // one record per drop landed or splatted
      takeoffT: 0,
      events: [],              // names for sound and effects; the caller empties it
    };
  }

  function stepAt(s, x) {
    const st = s.steps;
    let i = 0;
    while (i < st.length - 1 && x >= st[i].x1 + HALF) i++;
    return i;
  }

  // The rope's shortest path from anchor to waist, bending over any cliff edge in the way.
  // The terrain only ever steps down to the right, so that path is the upper hull of the
  // anchor, the edges in between and the runner. Returns points, anchor first.
  function ropePath(s) {
    const r = s.rope, px = s.x, py = s.y + WAIST, path = [{ x: r.x, y: r.y }];
    const add = (x, y) => {
      while (path.length > 1) {
        const a = path[path.length - 2], b = path[path.length - 1];
        if ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) < 0) break;
        path.pop();
      }
      path.push({ x, y });
    };
    for (let i = r.step; i < s.steps.length - 1 && s.steps[i].x1 < px; i++) {
      if (s.steps[i].x1 > r.x) add(s.steps[i].x1, s.steps[i].y);
    }
    if (px >= r.x) add(px, py); else path.push({ x: px, y: py });
    return path;
  }

  function pathLength(path) {
    let n = 0;
    for (let i = 1; i < path.length; i++) n += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
    return n;
  }

  // Rope left to hang over the edge once the run-up from the anchor is paid for.
  function usable(len, anchorX, step) { return len - (step.x1 - anchorX); }

  function press(s) {
    if (s.dead || s.done) return;
    s.started = true;
    s.held = true;
    if (s.ground && !s.rope) { s.spooling = true; s.spool = 0; s.events.push('spool'); }
    else if (s.ground) jump(s);
    else if (s.rope) { s.rope = null; s.pull = s.stretch = 0; s.events.push('cut'); }
  }

  function release(s) {
    s.held = false;
    if (!s.spooling) return;
    s.spooling = false;
    if (s.dead || s.done || !s.ground) return;
    if (s.spool < MIN_ROPE) { s.spool = 0; jump(s); return; }
    s.rope = { x: s.x, y: s.y, len: s.spool, spooled: s.spool, step: s.step };
    s.events.push('anchor');
  }

  function jump(s) {
    s.vy = s.tune.jump;
    s.ground = false;
    s.takeoffT = s.t;
    s.events.push('jump');
  }

  function record(s, speed, how) {
    const from = s.steps[s.takeoff || 0];
    s.drops.push({
      drop: from.drop, impact: speed, how, t: s.t,
      rope: s.lastRope ? s.lastRope.spooled : 0,
      usable: s.lastRope ? usable(s.lastRope.spooled, s.lastRope.x, s.steps[s.lastRope.step]) : 0,
      lowered: s.lastRope ? s.lastRope.len - s.lastRope.spooled : 0,
    });
  }

  function advance(s, dir, lower) {
    if (s.dead || s.done) return;
    if (dir) s.started = true;
    if (!s.started) return;
    const T = s.tune, dt = STEP;
    s.t += dt;

    if (s.spooling && s.ground) s.spool += T.spoolRate * dt;

    let ax = 0, ay = 0;
    if (s.ground) {
      const want = dir * T.run * (s.spooling ? T.spoolRun : 1);
      const rate = dir ? 45 : 70;
      const dv = want - s.vx;
      ax = Math.abs(dv) < rate * dt ? dv / dt : Math.sign(dv) * rate;
    } else {
      const v = Math.hypot(s.vx, s.vy), drag = T.gravity * v / (T.terminal * T.terminal);
      ax = dir * T.airControl - drag * s.vx;
      ay = -T.gravity - drag * s.vy;
    }

    // The rope only pulls, and only once it's taut.
    s.pull = s.stretch = 0;
    if (s.rope) {
      // Letting rope out only works under load, so it rescues a short rope but can't replace spooling.
      if (lower && s.taut && !s.ground) s.rope.len += T.lower * dt;
      const path = ropePath(s), over = pathLength(path) - s.rope.len;
      if (over > 0) {
        const a = path[path.length - 2], b = path[path.length - 1];
        const d = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = (a.x - b.x) / d, ny = (a.y - b.y) / d;
        const away = -(s.vx * nx + s.vy * ny);
        const pull = Math.max(0, T.stiffness * over / s.rope.len
          + 2 * T.damping * Math.sqrt(T.stiffness / s.rope.len) * away);
        ax += nx * pull;
        if (!s.ground) ay += ny * pull;
        s.pull = pull;
        s.stretch = over;
        if (!s.taut && !s.ground) s.events.push('taut');
        s.taut = true;
      } else if (over < -0.3) s.taut = false;
    }

    s.vx += ax * dt;
    s.vy += ay * dt;
    s.x += s.vx * dt;
    if (!s.ground) s.y += s.vy * dt;
    if (s.x < HALF) { s.x = HALF; s.vx = Math.max(0, s.vx); }

    if (s.rope) s.lastRope = s.rope;

    if (s.ground) {
      if (s.x >= s.steps[s.step].x1 + HALF && s.step < s.steps.length - 1) {
        s.ground = false;
        s.takeoff = s.step;
        s.takeoffT = s.t;
        s.vy = 0;
        if (s.spooling) { s.spooling = false; s.events.push('fumble'); }
        s.events.push('off');
      }
      return;
    }

    // Cliff face: the wall to the left of wherever we are, if we're below its top.
    const here = stepAt(s, s.x);
    for (let i = 0; i < s.steps.length - 1; i++) {
      const w = s.steps[i];
      if (s.y < w.y - 1e-6 && s.x < w.x1 + HALF && s.lastY >= w.y - 1e-6 && s.x >= w.x0) break; // landing on it, not hitting it
      if (s.y < w.y - 0.02 && s.x < w.x1 + HALF) {
        const hit = -s.vx;
        s.x = w.x1 + HALF;
        if (hit > T.wallLethal) {
          s.takeoff = s.step; s.impact = hit; s.dead = 'wall';
          record(s, hit, 'wall'); s.events.push('splat');
          return;
        }
        if (hit > 2) s.events.push('wall');
        s.vx = Math.max(s.vx, hit * 0.3);
      }
    }

    const floor = s.steps[stepAt(s, s.x)];
    if (s.y <= floor.y && s.vy <= 0) {
      const now = stepAt(s, s.x), speed = -s.vy, dropped = now > s.step;
      s.y = floor.y;
      s.vy = 0;
      s.impact = speed;
      s.takeoff = s.step;
      if (speed > T.lethal) {
        s.dead = 'splat';
        record(s, speed, 'splat'); s.events.push('splat');
        return;
      }
      s.ground = true;
      if (dropped) {
        record(s, speed, 'landed');
        s.step = now;
        s.rope = s.lastRope = null;
        s.pull = s.stretch = 0;
        s.taut = false;
        s.spool = 0;
        if (now === s.steps.length - 1) { s.done = true; s.events.push('finish'); }
      }
      s.events.push('land');
    }
    s.lastY = s.y;
  }

  // ---------- The bot. Used for medal times and for checking a tuning is playable.

  function clone(s) {
    return { ...s, rope: s.rope && { ...s.rope }, lastRope: s.lastRope && { ...s.lastRope }, drops: s.drops.slice(), events: [] };
  }

  // Presses the buttons for one step of a plan and returns the direction to hold. A plan is:
  // run, spool `len` metres starting `startBack` metres before the edge, jump or run off, then
  // cut the rope as soon as the fall that's left is survivable. `mem` is {} at the start of a drop.
  function botStep(s, plan, mem) {
    const T = s.tune, edge = s.steps[s.step].x1;
    if (s.ground) {
      let dir = 1;
      if (!mem.anchored && !s.spooling && plan.len > MIN_ROPE && s.x >= edge - plan.startBack) press(s);
      if (s.spooling) {
        if (s.x > edge - 0.6) dir = 0;
        if (s.spool >= plan.len) { release(s); mem.anchored = true; }
      }
      if (plan.jump && s.x > edge - 0.2 && !s.spooling) { if (s.rope) press(s); else { press(s); release(s); } }
      return dir;
    }
    if (s.rope && plan.cut !== false && s.vy <= 0) {
      const h = s.y - s.steps[stepAt(s, s.x)].y;
      const below = Math.sqrt(s.vy * s.vy + 2 * T.gravity * Math.max(0, h));
      // Not worth cutting while the rope is slack: it isn't slowing us yet.
      if (s.taut && below < T.lethal * plan.margin) press(s);
    }
    return plan.air;
  }

  function playDrop(from, plan, limit = 14, stop = Infinity) {
    const s = clone(from), step = s.step, t0 = s.t, mem = {};
    s.started = true;
    while (!s.dead && !s.done && s.step === step && s.t - t0 < limit && s.t < stop) {
      const dir = botStep(s, plan, mem);
      advance(s, dir, plan.lower && !!s.rope);
    }
    return s;
  }

  // A generator, so the browser can spread the search over many frames.
  function* searchDrop(from, opts = {}) {
    const st = from.steps[from.step], runway = st.x1 - from.x;
    let best = null;
    const consider = p => {
      const plan = { margin: opts.margin || 0.97, ...p };
      const r = playDrop(from, plan, 14, best ? best.r.t : Infinity);
      const ok = !r.dead && (r.done || r.step > from.step);
      if (ok && (!best || r.t < best.r.t)) best = { r, plan };
    };
    consider({ len: 0, startBack: 0, jump: false, air: 0 });
    const backs = [0.5, 0.35, 0.7, 1, 0.15].map(f => f * runway);
    for (const startBack of backs) for (const jump of [false, true]) for (const air of [1, 0, -1])
      for (let f = 0.4; f <= 1.5; f += 0.06) { consider({ len: st.drop * f, startBack, jump, air }); yield; }
    if (best && best.plan.len) {
      const b = best.plan;
      for (let d = -3; d <= 3; d += 0.25) for (const k of [-2, -1, 0, 1, 2]) {
        consider({ ...b, len: b.len + d, startBack: Math.min(runway, Math.max(0, b.startBack + k)) });
        yield;
      }
    }
    return best;
  }

  // Fastest time the bot finds for a whole course, one drop at a time. Null if it can't finish.
  function* search(steps, tune, opts) {
    let s = create(steps, tune);
    const plans = [];
    while (!s.done) {
      const b = yield* searchDrop(s, opts);
      if (!b) return null;
      plans.push(b.plan);
      s = b.r;
    }
    return { t: s.t, plans, drops: s.drops };
  }

  function solve(steps, tune, opts) {
    const g = search(steps, tune, opts);
    for (;;) { const n = g.next(); if (n.done) return n.value; }
  }

  function seeded(a) {
    return () => {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function randomCourse(seed) {
    const r = seeded(seed), n = 1 + Math.floor(r() * 3), out = [];
    for (let i = 0; i < n; i++) out.push([Math.round(14 + r() * 20), Math.round(18 + r() * 38)]);
    return out;
  }

  const COURSES = [
    { id: 'doorstep', name: 'Doorstep', drops: [[26, 26]] },
    { id: 'long-one', name: 'The long one', drops: [[34, 54]] },
    { id: 'no-runway', name: 'No runway', drops: [[9, 42]] },
    { id: 'staircase', name: 'Staircase', drops: [[24, 22], [22, 40], [20, 30]] },
    { id: 'thin-ledge', name: 'Thin ledge', drops: [[26, 38], [11, 34]] },
    { id: 'ten-down', name: 'Ten down', drops: [[24, 18], [18, 22], [18, 26], [16, 20], [18, 32], [14, 24], [18, 38], [14, 22], [14, 30], [20, 46]] },
  ];

  globalThis.Spool = {
    STEP, HALF, WAIST, MIN_ROPE, DEFAULTS, COURSES,
    buildCourse, randomCourse, create, advance, press, release,
    ropePath, pathLength, usable, stepAt, botStep, playDrop, search, solve,
  };
})();
