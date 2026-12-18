// Spool 3D: the renderer. Reads the simulation state and never changes it. Scenery is in world.js.
(function () {
  'use strict';
  const { HALF, WAIST, ropePath, pathLength, usable, stepAt } = globalThis.Spool;
  const { C, hash, front, make } = globalThis.SpoolWorld;
  const THREE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/0.187.0/three.module.min.js';
  const CAMERAS = { swing: 'Swing', behind: 'Behind', corner: 'Corner', side: 'Side' };
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const DEG = Math.PI / 180;

  function start(T) {
    const canvas = document.getElementById('c');
    const gl = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    gl.debug.onShaderError = (c, program, vs, fs) => spoolError('Shader: ' + [c.getProgramInfoLog(program), c.getShaderInfoLog(vs), c.getShaderInfoLog(fs)].filter(Boolean).join('\n'));
    canvas.addEventListener('webglcontextlost', () => spoolError('The 3D view was lost (the device may be short of memory). Reload the page.'));
    gl.shadowMap.enabled = true; gl.shadowMap.autoUpdate = false; gl.shadowMap.type = T.PCFShadowMap;
    const scene = new T.Scene(), kit = make(T);
    scene.fog = new T.Fog('#f3cfa0', 150, 950);
    const sky = kit.sky(); scene.add(sky);
    scene.add(new T.HemisphereLight('#fff1dc', '#b0604a', 2.1));
    const sun = new T.DirectionalLight('#ffe9c4', 2.3);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.15;
    Object.assign(sun.shadow.camera, { left: -95, right: 95, top: 95, bottom: -95, near: 10, far: 420 });
    scene.add(sun, sun.target);
    const camera = new T.PerspectiveCamera(50, 1, 0.3, 2600);

    let W = 1, H = 1, ratio = Math.min(devicePixelRatio || 1, 2), slow = 0, mode = 'swing', world = null;
    function resize() {
      W = innerWidth; H = innerHeight;
      gl.setPixelRatio(ratio); gl.setSize(W, H, false);
      eye.set = false;
    }

    const line = (hex, extra) => new T.MeshBasicMaterial({ color: hex, fog: false, ...extra });
    const unit = new T.BoxGeometry(1, 1, 1);

    // ---------- Camera
    // Every mode but Side works out where it wants to be, and `eye` eases towards that.
    const eye = { set: false, pos: new T.Vector3(), quat: new T.Quaternion(), fov: 50, x: 0, y: 0, z: 10 };
    const want = { pos: new T.Vector3(), quat: new T.Quaternion() };
    const right = new T.Vector3(), up = new T.Vector3(), out = new T.Vector3(), basis = new T.Matrix4(), last = new T.Vector3(), look = new T.Vector3(), UP = new T.Vector3(0, 1, 0);
    let shake = 0;

    // Turn is measured around the cliff: 0 looks at it side-on, 90 looks straight at the face, -90 looks out from it.
    function aimCamera(turn, pitch) {
      const a = turn * DEG, p = pitch * DEG;
      out.set(Math.sin(a) * Math.cos(p), Math.sin(p), Math.cos(a) * Math.cos(p));
      right.set(Math.cos(a), 0, -Math.sin(a));
      up.crossVectors(out, right);
      want.quat.setFromRotationMatrix(basis.makeBasis(right, up, out));
    }

    // Puts the camera as close as it can get with every point still inside the part of the screen
    // the controls leave free.
    function fit(points, insets) {
      const half = Math.tan(25 * DEG), top = half * (1 - 2 * insets.top / H), low = half * (1 - 2 * insets.bottom / H), wide = half * W / H * 0.92;
      let a = -1e9, b = 1e9, c = -1e9, d = 1e9;
      for (const [x, y, z] of points) {
        const r = x * right.x + z * right.z, u = x * up.x + y * up.y + z * up.z, f = -(x * out.x + y * out.y + z * out.z);
        a = Math.max(a, u - top * f); b = Math.min(b, u + low * f);
        c = Math.max(c, r - wide * f); d = Math.min(d, r + wide * f);
      }
      const f = Math.min((b - a) / (top + low), (d - c) / (2 * wide));
      want.pos.set(0, 0, 0).addScaledVector(right, (c + d) / 2).addScaledVector(up, (a + top * f + b - low * f) / 2).addScaledVector(out, -f);
    }

    function cornerShot(s, insets) {
      const st = s.steps[s.step], tall = W < H, low = st.y - st.drop;
      aimCamera(tall ? 52 : 36, 22);
      if (s.done || !st.drop) { aimCamera(tall ? 40 : 30, 16); fit([[s.x - 7, s.y, 0], [s.x + 9, s.y, 0], [s.x, s.y + 9, 0], [s.x, s.y - 1, 3]], insets); return; }
      if (s.ground) fit([[s.x - 1.5, st.y, 0], [s.x, st.y + 4.5, 0], [st.x1, st.y + 3, 0], [st.x1 + 9, low, 4], [st.x1, low, 4], [st.x1, low, -4]], insets);
      else fit([[s.x, Math.max(s.y + 5, low + 13), 0], [st.x1, Math.max(s.y, low + 9), -4], [st.x1 + 9, low, 4], [st.x1, low, 4], [s.x + 3, s.y, 0]], insets);
    }

    // Close in and above the climber. The nearer the ground, the more level it gets, so the last
    // few metres can be judged.
    function diveShot(s, turn, steep, level, dist) {
      const h = s.y - s.steps[stepAt(s, s.x)].y, k = T.MathUtils.smoothstep(h, 4, 26);
      aimCamera(turn, level + (steep - level) * k);
      // Centred between the climber and the foot of the cliff, and far enough back to fit both.
      const away = (s.x - s.steps[s.step].x1 - 1) / 2, wide = Math.tan(25 * DEG) * W / H * 0.8;
      look.set(s.x - away, s.y - 0.4, 0);
      want.pos.copy(look).addScaledVector(out, clamp((Math.abs(away) + 1.5) / wide, dist, 45));
    }

    // Stays behind while there is room between the climber and the cliff, and comes round to the
    // side when there isn't.
    function behindShot(s) {
      const st = s.steps[s.step];
      look.set(s.x, s.y + 1, 0);
      if (!s.ground || s.dead) {
        const k = T.MathUtils.smoothstep(s.y - s.steps[stepAt(s, s.x)].y, 4, 26);
        aimCamera(-12 - 66 * k, 24 + 48 * k);
        want.pos.copy(look).addScaledVector(out, 11);
      } else {
        // Rises and tips forward on the way to the edge, so the drop opens up in front of you.
        const wall = s.step ? s.steps[s.step - 1].x1 : -99, room = clamp((s.x - wall - 2) / 12, 0, 1);
        const k = st.drop && !s.done ? 1 - clamp((st.x1 - s.x) / 24, 0, 1) : 0;
        look.x += (2 + 2 * k) * room;
        aimCamera(-15 - 69 * room, 20 + 34 * k * k);
        want.pos.copy(look).addScaledVector(out, 11 + 3 * k);
      }
    }
    function outOfRock(s, pos) {
      for (let i = 0; i < s.steps.length - 1; i++) {
        const st = s.steps[i];
        if (pos.z < front(i) + 3 && pos.y < st.y + 1.2) pos.x = Math.max(pos.x, st.x1 + 0.9);
      }
    }

    function moveCamera(s, dt, insets) {
      const air = !s.ground && !s.dead;
      camera.near = mode === 'side' ? 40 : 0.3;
      if (mode === 'side') { sideShot(s, dt, insets); return; }
      if (mode === 'behind') behindShot(s);
      else if (mode === 'swing' && !s.ground) diveShot(s, 14, 60, 22, 15);
      else cornerShot(s, insets);

      // While falling the camera goes with the climber, and eases only what's left.
      if (air && mode !== 'corner') { eye.pos.x += s.x - last.x; eye.pos.y += s.y - last.y; }
      const rate = s.ground ? 3 : mode === 'swing' ? 4.5 : 5, k = eye.set ? 1 - Math.exp(-dt * rate) : 1;
      eye.pos.lerp(want.pos, k);
      outOfRock(s, eye.pos);
      const track = mode === 'behind' || (mode === 'swing' && !s.ground);   // keep facing the climber while still moving into place
      if (track) want.quat.setFromRotationMatrix(basis.lookAt(eye.pos, look, UP));
      eye.quat.slerp(want.quat, track && eye.set ? 1 - Math.exp(-dt * 9) : k);
      const rush = calm || !air || mode === 'corner' ? 0 : clamp((Math.hypot(s.vx, s.vy) - 8) / 32, 0, 1) * 18;
      eye.fov += (50 + rush - eye.fov) * (eye.set ? 1 - Math.exp(-dt * 6) : 1);
      eye.set = true;
      camera.position.copy(eye.pos); camera.quaternion.copy(eye.quat);
      camera.fov = eye.fov; camera.aspect = W / H; camera.updateProjectionMatrix();
    }

    // The 2D game's framing. The camera stands far off level with the lip and slides its view
    // window instead of moving, so a metre is the same size everywhere on the rope's plane.
    function sideShot(s, dt, insets) {
      const st = s.steps[s.step], D = 170;
      let x0, x1, top, low;
      if (s.done || !st.drop) { x0 = s.x - 11; x1 = s.x + 11; top = s.y + 14; low = s.y - 4; }
      else {
        low = st.y - st.drop - 3;
        if (s.ground) { x0 = s.x - 5; x1 = st.x1 + 10; top = st.y + 6; }
        else { x0 = Math.min(st.x1 - 4, s.x - 7); x1 = s.x + 9; top = Math.max(s.y + 7, low + 18); }
      }
      const z = clamp((H - insets.top - insets.bottom) / (top - low), 4, Math.min(38, W / (x1 - x0)));
      const k = eye.set ? 1 - Math.exp(-dt * 4.5) : 1;
      eye.z += (z - eye.z) * k;
      eye.x += ((x0 + x1) / 2 - eye.x) * k;
      eye.y += ((top + low) / 2 + (insets.top - insets.bottom) / 2 / z - eye.y) * k;
      eye.set = true;
      camera.position.set(st.x1 + 3, st.y + 8, D); camera.quaternion.identity();
      const n = camera.near / D, hw = W / 2 / eye.z, hh = H / 2 / eye.z, cx = eye.x - camera.position.x, cy = eye.y - camera.position.y;
      camera.projectionMatrix.makePerspective((cx - hw) * n, (cx + hw) * n, (cy + hh) * n, (cy - hh) * n, camera.near, camera.far);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    }

    // Pixels per metre at a point, so thin things can be kept thick enough to see.
    const probe = new T.Vector3();
    function scaleAt(x, y, z) {
      if (mode === 'side') return eye.z;
      return H / 2 / Math.tan(eye.fov / 2 * DEG) / Math.max(1, camera.position.distanceTo(probe.set(x, y, z)));
    }
    function toScreen(x, y, z) { probe.set(x, y, z).project(camera); return [(probe.x + 1) / 2 * W, (1 - probe.y) / 2 * H, probe.z < 1]; }

    // ---------- Rope
    // Slack rope is a chain of points that falls and piles up; taut rope follows the simulation's
    // path exactly. The physics never reads this.
    const N = 44, SIDES = 6;
    let strand = null, loose = 0;
    function moveStrand(s, dt) {
      if (!s.rope) { strand = null; return; }
      if (!strand || strand.rope !== s.rope) {
        strand = { rope: s.rope, p: [] }; loose = 0;
        for (let i = 0; i <= N; i++) strand.p.push({ x: s.x, y: s.y + 0.2, ox: s.x, oy: s.y + 0.2 });
      }
      const p = strand.p, path = ropePath(s), len = pathLength(path), tight = len > s.rope.len * 0.985;
      loose += ((tight ? 0 : clamp((s.rope.len - len) / 6, 0, 1)) - loose) * (1 - Math.exp(-dt * (tight ? 18 : 5)));
      if (tight) {
        let k = 0, before = 0;
        for (let i = 0; i <= N; i++) {
          const along = len * i / N;
          let seg = Math.hypot(path[k + 1].x - path[k].x, path[k + 1].y - path[k].y);
          while (along > before + seg + 1e-6 && k < path.length - 2) { before += seg; k++; seg = Math.hypot(path[k + 1].x - path[k].x, path[k + 1].y - path[k].y); }
          const f = seg ? (along - before) / seg : 0, q = p[i];
          q.ox = q.x; q.oy = q.y;
          q.x = path[k].x + (path[k + 1].x - path[k].x) * f; q.y = path[k].y + (path[k + 1].y - path[k].y) * f;
        }
        return;
      }
      const seg = s.rope.len / N, h = Math.min(dt, 1 / 30);
      for (const q of p) {
        const vx = (q.x - q.ox) * 0.985, vy = (q.y - q.oy) * 0.985;
        q.ox = q.x; q.oy = q.y; q.x += vx; q.y += vy - s.tune.gravity * h * h;
      }
      for (let it = 0; it < 24; it++) {
        p[0].x = s.rope.x; p[0].y = s.rope.y; p[N].x = s.x; p[N].y = s.y + WAIST;
        for (let i = 0; i < N; i++) {
          const a = p[i], b = p[i + 1], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
          if (d <= seg || !d) continue;           // a rope can bunch up but not stretch
          const c = (d - seg) / d / 2;
          a.x += dx * c; a.y += dy * c; b.x -= dx * c; b.y -= dy * c;
        }
        for (const q of p) {
          let k = 0;
          while (k < s.steps.length - 1 && q.x >= s.steps[k].x1) k++;
          const st = s.steps[k];
          if (q.y < st.y) {
            if (st.drop && st.x1 - q.x < st.y - q.y) q.x = st.x1 + 0.02;
            else { q.y = st.y + 0.02; q.ox += (q.x - q.ox) * 0.4; }
          }
        }
      }
    }

    function ropeMesh(material) {
      const g = new T.BufferGeometry(), index = [];
      g.setAttribute('position', new T.BufferAttribute(new Float32Array((N + 1) * SIDES * 3), 3).setUsage(T.DynamicDrawUsage));
      for (let i = 0; i < N; i++) for (let j = 0; j < SIDES; j++) {
        const a = i * SIDES + j, b = i * SIDES + (j + 1) % SIDES;
        index.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
      }
      g.setIndex(index);
      const m = new T.Mesh(g, material); m.frustumCulled = false; m.visible = false;
      scene.add(m);
      return m;
    }
    const ropeIn = ropeMesh(line(C.rope, { side: T.DoubleSide })), ropeOut = ropeMesh(line(C.ink, { side: T.BackSide }));
    const peg = new T.Mesh(kit.join([[kit.tube(0.09, 0.06, 1.3, 0, 0.45, 0), C.ink], [kit.ball(0.17, 0, 1.15, 0), C.white]]), kit.matte);
    peg.rotation.z = 0.4; scene.add(peg);

    function drawRope(s) {
      const on = !!strand;
      ropeIn.visible = ropeOut.visible = peg.visible = on;
      if (!on) return;
      const p = strand.p, wob = i => Math.sin(i * 1.9) * loose * 0.8 * Math.sin(Math.PI * i / N);
      const a = ropeIn.geometry.attributes.position, b = ropeOut.geometry.attributes.position;
      for (let i = 0; i <= N; i++) {
        const q = p[i], e = p[Math.max(0, i - 1)], f = p[Math.min(N, i + 1)], z = wob(i);
        let tx = f.x - e.x, ty = f.y - e.y; const d = Math.hypot(tx, ty);
        if (d > 1e-4) { tx /= d; ty /= d; } else { tx = 1; ty = 0; }
        const px = 1 / scaleAt(q.x, q.y, z), r = Math.max(0.05, 1.5 * px), r2 = r + Math.max(0.03, 1.3 * px);
        for (let j = 0; j < SIDES; j++) {
          const w = j / SIDES * Math.PI * 2, n = Math.cos(w), m = Math.sin(w), v = i * SIDES + j;
          a.setXYZ(v, q.x - ty * n * r, q.y + tx * n * r + 0.06, z + m * r);
          b.setXYZ(v, q.x - ty * n * r2, q.y + tx * n * r2 + 0.06, z + m * r2);
        }
      }
      a.needsUpdate = b.needsUpdate = true;
      peg.position.set(s.rope.x, s.rope.y, 0);
      peg.scale.setScalar(clamp(14 / scaleAt(s.rope.x, s.rope.y, 0), 1, 3));
    }

    // ---------- Climber: hips carry the legs and torso, the torso carries the arms, head and reel.
    // Angles are measured from straight down, positive forwards, as in the 2D version.
    const body = new T.Group(), hips = new T.Group(), torso = new T.Group(), reel = new T.Group();
    const solid = hex => new T.MeshLambertMaterial({ color: hex });
    const part = (geo, mat, parent) => { const m = new T.Mesh(geo, mat); parent.add(m); return m; };
    const ink = solid('#35305f'), blue = solid(C.blue), skin = solid(C.skin), white = solid('#ffffff'), red = solid(C.rock), yellow = solid(C.rope);
    function limb(parent, x, y, z, long, thick, upper, lower) {
      const a = new T.Group(), b = new T.Group(), geo = new T.CapsuleGeometry(thick, long - thick, 3, 8).translate(0, -long / 2, 0);
      part(geo, upper, a); part(geo, lower, b);
      b.position.y = -long; a.position.set(x, y, z); a.add(b); parent.add(a);
      return { a, b };
    }
    body.add(hips); hips.position.y = 0.84; hips.add(torso);
    part(new T.CapsuleGeometry(0.22, 0.3, 4, 10).translate(0, 0.3, 0), blue, torso);
    part(new T.CylinderGeometry(0.235, 0.235, 0.09, 12).translate(0, 0.08, 0), yellow, torso);
    part(new T.SphereGeometry(0.2, 14, 10).translate(0.03, 0.8, 0), skin, torso);
    part(new T.SphereGeometry(0.26, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.52).translate(0.01, 0.83, 0), white, torso);
    part(new T.CylinderGeometry(0.268, 0.268, 0.06, 16).translate(0.01, 0.86, 0), red, torso);
    const legsR = [limb(hips, 0, 0, 0.13, 0.4, 0.095, ink, ink), limb(hips, 0, 0, -0.13, 0.4, 0.095, ink, ink)];
    const armsR = [limb(torso, 0, 0.52, 0.28, 0.31, 0.075, blue, skin), limb(torso, 0, 0.52, -0.28, 0.31, 0.075, blue, skin)];
    torso.add(reel); reel.position.set(-0.36, 0.32, 0);
    const drum = part(new T.CylinderGeometry(1, 1, 0.3, 14).rotateX(Math.PI / 2), yellow, reel);
    const discs = [0.18, -0.18].map(z => part(new T.CylinderGeometry(0.28, 0.28, 0.05, 14).rotateX(Math.PI / 2).translate(0, 0, z), ink, reel));
    const crank = part(new T.BoxGeometry(0.4, 0.06, 0.06).translate(0, 0, 0.23), white, reel);
    scene.add(body);
    let stride = 0, facing = 0, tilt = 0;

    function moveClimber(s, dt, now) {
      const speed = s.done ? 0 : Math.abs(s.vx), air = !s.ground && !s.dead, k = 1 - Math.exp(-dt * 12);
      const size = clamp(17 / scaleAt(s.x, s.y, 0), 1, 3);      // stays readable when far away
      if (s.ground) stride += Math.abs(s.vx) * dt * 1.7;
      facing += ((s.ground && !s.done && s.vx < -0.5 ? Math.PI : 0) - facing) * k;

      let lean = 0, A = [0.25, -0.25], B = [0.1, -0.35], arm = [0.5, -0.5], arm2 = [1.1, 0.1], spread = 0.08;
      if (s.ground && speed > 0.5) {
        const w = stride, q = Math.min(1, speed / 6);
        lean = 0.22 * q;
        A = [Math.sin(w) * q, -Math.sin(w) * q]; B = [A[0] - 0.9 * q * (1 - Math.cos(w)) / 2, A[1] - 0.9 * q * (1 + Math.cos(w)) / 2];
        arm = [-Math.sin(w) * q, Math.sin(w) * q]; arm2 = [arm[0] + 1.2, arm[1] + 1.2];
      } else if (air) {
        const f = Math.sin(now * 18) * 0.3;
        if (s.pull > 0) { A = [1.1, 0.8]; B = [0.1, -0.1]; arm = [2.7, 2.9]; arm2 = [2.9, 3]; }
        else { A = [0.6 + f, -0.4 - f]; B = [0.1 + f, -1.1]; arm = [2.2 + f, 1.9 - f]; arm2 = [2.6 - f, 2.3 + f]; spread = 0.9; }
      }
      if (s.spooling) { arm = [-0.9, -0.6]; arm2 = [-1.9 + Math.sin(now * 40) * 0.5, -1.7]; }
      if (s.done) { arm = [2.9, 2.9]; arm2 = [3, 3]; spread = 0.5; }

      let lie = 0;
      if (air) {
        if (s.pull > 0 && s.rope) {               // hang along the rope
          const path = ropePath(s), a = path[path.length - 2];
          lie = clamp(Math.atan2(s.x - a.x, a.y - s.y - WAIST), -0.9, 0.9) * 0.8;
        } else lie = -clamp(0.25 + s.vx * 0.03 - s.vy * 0.018, -0.2, 1);
      }
      tilt = s.ground || s.dead ? 0 : tilt + (lie - tilt) * k;

      // Scaled about the feet on the ground and about the waist in the air, where the rope is tied.
      body.position.set(s.x, s.y + (air ? WAIST : 0), 0);
      hips.position.y = (air ? 0.84 - WAIST : 0.84);
      body.rotation.set(0, facing, tilt);
      body.scale.setScalar(size);
      if (s.dead) {
        hips.position.y = 0.84;
        if (s.dead === 'wall') { body.scale.set(size * 0.22, size * 1.3, size * 1.6); body.position.x -= HALF; }
        else body.scale.set(size * 1.7, size * 0.16, size * 1.5);
      }
      torso.rotation.z = -lean;
      const pose = (set, up2, low2, sp) => set.forEach((l, i) => {
        l.a.rotation.set(0, 0, up2[i]); l.b.rotation.z = low2[i] - up2[i];
        l.a.rotation.x = sp * (i ? 1 : -1);
      });
      pose(legsR, A, B, air && !s.pull ? 0.3 : 0); pose(armsR, arm, arm2, spread);
      // The reel on their back fills with the rope being spooled.
      const r = 0.12 + Math.min(0.22, (s.spooling ? s.spool : 0) * 0.005);
      drum.scale.set(r, r, 1); for (const d of discs) d.scale.set(r / 0.24, r / 0.24, 1);
      if (s.spooling) crank.rotation.z = -now * 25;
    }

    // ---------- Catch line: where the rope goes tight, as a net sticking out from the face
    const BAR = 7, REACH = 9, WIDE = 5;
    const net = new T.InstancedMesh(unit, line(C.rope), BAR), netOut = new T.InstancedMesh(unit, line(C.ink, { side: T.BackSide }), BAR);
    const sheet = new T.Mesh(new T.PlaneGeometry(REACH, WIDE * 2).rotateX(-Math.PI / 2).translate(REACH / 2, 0, 0), line(C.rope, { transparent: true, opacity: 0.3, side: T.DoubleSide, depthWrite: false }));
    net.frustumCulled = netOut.frustumCulled = false; net.renderOrder = netOut.renderOrder = 2; sheet.renderOrder = 3;
    scene.add(net, netOut, sheet);
    const m4 = new T.Matrix4();
    const bar = (i, x, y, z, w, h, d, t) => {
      for (const [mesh, g] of [[net, t], [netOut, t * 1.9]]) mesh.setMatrixAt(i, m4.makeScale(w || g, h || g, d || g).setPosition(x, y, z));
    };
    // Below the ground there is nothing left to catch you: the net lies on the floor and turns red.
    function drawNet(s, aim) {
      const st = s.steps[s.step], len = s.rope ? s.rope.len : s.spooling ? s.spool : 0;
      const over = len ? usable(len, s.rope ? s.rope.x : s.x, s.steps[s.rope ? s.rope.step : s.step]) : 0;
      const on = aim === 'line' && st.drop && !s.dead && !s.done && over > 0;
      net.visible = netOut.visible = sheet.visible = !!on;
      if (!on) return;
      const floor = st.y - st.drop, raw = st.y - over - WAIST, under = raw < floor, y = Math.max(raw, floor + 0.35), x = st.x1 + 0.08;
      const t = Math.max(0.12, 2.6 / scaleAt(x, y, 0)), gap = Math.max(0.01, y - floor);
      bar(0, x, y, 0, 0, 0, 17, t);
      bar(1, x + REACH / 2, y, WIDE, REACH, 0, 0, t); bar(2, x + REACH / 2, y, -WIDE, REACH, 0, 0, t);
      bar(3, x + REACH, y, 0, 0, 0, WIDE * 2, t); bar(4, x + REACH / 2, y, 0, REACH, 0, 0, t);
      bar(5, x + REACH, floor + gap / 2, WIDE, 0, gap, 0, t * 0.6); bar(6, x + REACH, floor + gap / 2, -WIDE, 0, gap, 0, t * 0.6);
      net.instanceMatrix.needsUpdate = netOut.instanceMatrix.needsUpdate = true;
      sheet.position.set(x, y, 0);
      const c = under ? '#ff4b2e' : C.rope;
      net.material.color.set(c); sheet.material.color.set(c);
    }

    // ---------- Small stuff: shadow, ghost, dust and air rushing past
    const blob = new T.Mesh(new T.CircleGeometry(1, 24).rotateX(-Math.PI / 2), line(C.ink, { transparent: true, opacity: 0.4, depthWrite: false }));
    const ghostMesh = new T.Mesh(new T.CapsuleGeometry(0.3, 1.2, 4, 10).translate(0, 0.9, 0), line(C.white, { transparent: true, opacity: 0.45, depthWrite: false }));
    blob.renderOrder = 1; scene.add(blob, ghostMesh);

    const MAX = 140, puffs = new T.InstancedMesh(new T.IcosahedronGeometry(1, 0), line('#ffffff', { fog: true }), MAX);
    puffs.frustumCulled = false; puffs.count = 0; scene.add(puffs);
    let dust = [];
    const tint = new T.Color();
    puffs.setColorAt(0, tint);
    function burst(x, y, n, power, color) {
      for (let i = 0; i < n; i++) dust.push({ x, y, z: 0, vx: (Math.random() - 0.5) * power, vz: (Math.random() - 0.5) * power, vy: Math.random() * power * 0.6, r: 0.12 + Math.random() * 0.28, t: 0, color });
      if (dust.length > MAX) dust = dust.slice(-MAX);
    }
    function drawDust(dt) {
      dust = dust.filter(d => (d.t += dt) < 0.8);
      dust.forEach((d, i) => {
        d.vy -= 25 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
        const r = d.r * (1 - d.t / 0.8) * clamp(8 / scaleAt(d.x, d.y, d.z), 1, 4);
        puffs.setMatrixAt(i, m4.makeScale(r, r, r).setPosition(d.x, d.y, d.z)); puffs.setColorAt(i, tint.set(d.color));
      });
      puffs.count = dust.length;
      if (dust.length) { puffs.instanceMatrix.needsUpdate = true; puffs.instanceColor.needsUpdate = true; }
    }

    // Motes hang still in the air; falling past them turns them into streaks.
    const MOTES = 60, moteGeo = new T.BufferGeometry(), motePos = new Float32Array(MOTES * 6);
    moteGeo.setAttribute('position', new T.BufferAttribute(motePos, 3).setUsage(T.DynamicDrawUsage));
    const motes = new T.LineSegments(moteGeo, new T.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, fog: false, depthWrite: false }));
    motes.frustumCulled = false; scene.add(motes);
    function drawMotes(s) {
      const v = !s.ground && !s.dead && !calm ? clamp((-s.vy - 10) / 25, 0, 1) : 0;
      motes.visible = v > 0 && mode !== 'side' && mode !== 'corner';
      if (!motes.visible) return;
      motes.material.opacity = v * 0.55;
      const edge = s.steps[s.step].x1;
      for (let i = 0; i < MOTES; i++) {
        const x = edge + 0.8 + hash(i) * 16, z = (hash(i + 99) - 0.5) * 22, b = hash(i + 198) * 36, y = b + 36 * Math.round((s.y - b) / 36);
        motePos.set([x, y, z, x - s.vx * 0.035, y - s.vy * 0.035, z], i * 6);
      }
      moteGeo.attributes.position.needsUpdate = true;
    }

    // ---------- Labels that follow things in the scene
    const tags = { len: document.getElementById('tagLen'), drop: document.getElementById('tagDrop') };
    function tag(el, text, x, y, z, left) {
      el.hidden = !text;
      if (!text) return;
      if (el.textContent !== text) el.textContent = text;
      const p = toScreen(x, y, z), w = el.offsetWidth;
      if (!p[2]) { el.hidden = true; return; }
      el.style.transform = `translate(${clamp(left ? p[0] + 10 : p[0] - w / 2, 6, W - w - 6)}px,${clamp(p[1] - 30, 4, H - 34)}px)`;
    }
    function drawTags(s, aim) {
      const st = s.steps[s.step], live = s.ground && st.drop && !s.dead && !s.done, len = s.rope ? s.rope.len : s.spooling ? s.spool : 0;
      tag(tags.drop, live ? `${st.drop} m drop` : '', st.x1, st.y + 0.4, 0, true);
      tag(tags.len, live && len && aim !== 'blind' ? `${len.toFixed(0)} m` : '', s.x, s.y + 2.1 * body.scale.y, 0);
    }

    function effect(name, s) {
      if (name === 'splat') { burst(s.x, s.y + 0.3, 50, 24, C.white); burst(s.x, s.y + 0.3, 20, 17, C.lip); if (!calm) shake = 1; }
      if (name === 'land') { burst(s.x, s.y, 4 + s.impact, 3 + s.impact * 0.5, C.lip); if (!calm) shake = s.impact * 0.025; }
      if (name === 'wall') burst(s.x - HALF, s.y + 1, 8, 6, C.lip);
      if (name === 'anchor') burst(s.x, s.y, 6, 5, C.white);
      if (name === 'finish') for (const c of [C.rope, C.white, C.blue, C.rock]) burst(s.x, s.y + 2, 14, 26, c);
    }

    function frame(s, { dt, now, aim, ghost, insets }) {
      // Drop to fewer pixels if the device can't keep up.
      slow = slow * 0.98 + (dt > 0.024 ? 0.02 : 0);
      if (slow > 0.6 && ratio > 1) { ratio = Math.max(1, ratio - 0.35); slow = 0; gl.setPixelRatio(ratio); gl.setSize(W, H, false); }

      moveCamera(s, dt, insets);
      last.set(s.x, s.y, 0);
      shake *= Math.exp(-dt * 7);
      if (shake > 0.01 && mode !== 'side') { camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake; }
      camera.updateMatrixWorld();
      sky.position.copy(camera.position);
      scene.fog.far = mode === 'side' ? 1300 : 950;

      moveStrand(s, dt); drawRope(s);
      moveClimber(s, dt, now);
      drawNet(s, aim);
      drawDust(dt); drawMotes(s);
      const floor = s.ground ? s.y : s.steps[stepAt(s, s.x)].y, h = s.y - floor, r = clamp(5 / scaleAt(s.x, floor, 0), 0.6, 2) * (1 + h * 0.02);
      blob.position.set(s.x, floor + 0.17, 0); blob.scale.set(r, 1, r);
      ghostMesh.visible = !!ghost;
      if (ghost) { ghostMesh.position.set(ghost[0], ghost[1], 0); ghostMesh.scale.setScalar(clamp(17 / scaleAt(ghost[0], ghost[1], 0), 1, 3)); }
      world.painted.visible = mode !== 'side'; world.ruler.visible = mode === 'side';
      if (!calm) { const p = world.cloth.geometry.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 1.8 - now * 6) * 0.07 * p.getX(i)); p.needsUpdate = true; }
      gl.render(scene, camera);
      drawTags(s, aim);
    }

    // Every attempt at the last drop, by how much rope hung over the edge.
    function gauge(el, attempts) {
      const w = el.clientWidth, h = el.clientHeight, c = el.getContext('2d'), dpr = Math.min(devicePixelRatio || 1, 2);
      if (!w) return;
      el.width = w * dpr; el.height = h * dpr; c.scale(dpr, dpr);
      const gx = f => 8 + (w - 16) * clamp((f - 0.4) / 0.8, 0, 1), y = h - 30;
      c.fillStyle = '#ead9bd'; c.beginPath(); c.roundRect(gx(0.4), y - 5, gx(1.2) - gx(0.4), 10, 5); c.fill();
      c.fillStyle = C.ink; c.font = '700 13px Barlow, sans-serif'; c.textBaseline = 'alphabetic';
      c.fillRect(gx(1) - 1, y - 11, 2, 22);
      c.textAlign = 'left'; c.fillText('short rope', 8, h - 6);
      c.textAlign = 'center'; c.fillText('ground', gx(1), h - 6);
      attempts.slice(-12).forEach((a, i, all) => {
        const newest = i === all.length - 1, x = gx(a.hang);
        c.globalAlpha = newest ? 1 : 0.5; c.lineWidth = 3.5; c.lineCap = 'round';
        c.strokeStyle = a.ok ? C.plant : C.rock; c.fillStyle = c.strokeStyle;
        const r = newest ? 8 : 5;
        if (a.ok) { c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }
        else { c.beginPath(); c.moveTo(x - r, y - r); c.lineTo(x + r, y + r); c.moveTo(x + r, y - r); c.lineTo(x - r, y + r); c.stroke(); }
        if (newest) { c.textAlign = 'center'; c.fillText(`${Math.round(a.hang * 100)}%`, clamp(x, 18, w - 18), y - 15); }
      });
      c.globalAlpha = 1;
    }

    function build(steps) {
      if (world) { scene.remove(world.group); kit.dispose(world); }
      world = kit.build(steps); scene.add(world.group);
      // The shadow area grows with the course, so a tall one is covered from top to bottom.
      const end = steps[steps.length - 1], size = Math.max(95, Math.hypot(end.x0, end.y) / 2 + 35), k = size / 95, cam = sun.shadow.camera;
      sun.target.position.copy(world.middle); sun.position.copy(world.middle).add(new T.Vector3(95, 190, 110).multiplyScalar(k));
      Object.assign(cam, { left: -size, right: size, top: size, bottom: -size, far: 420 * k }); cam.updateProjectionMatrix();
      gl.shadowMap.needsUpdate = true;
    }
    function reset() { strand = null; dust = []; shake = 0; tilt = 0; eye.set = false; }
    function setCamera(name) { mode = CAMERAS[name] ? name : 'swing'; eye.set = false; eye.fov = 50; }

    addEventListener('resize', resize); resize();
    return { frame, effect, gauge, build, reset, setCamera, info: () => gl.info.render };
  }

  // import() rather than a module script, so index.html still opens straight from disk.
  globalThis.SpoolDraw = { CAMERAS, calm, ready: import(THREE_URL).then(start) };
})();
