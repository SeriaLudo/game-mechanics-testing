// Spool 3D: the scenery. Builds the cliffs, the ground and everything standing on it for a course.
// Nothing here affects play: the simulation only knows the x/y plane at z = 0.
(function () {
  'use strict';
  const C = {
    skyTop: '#1f97a3', skyLow: '#fbe2b4', sun: '#fff8de', far: '#e3a180',
    rock: '#c93a25', rockDark: '#a12d20', strata: '#de5a36', pale: '#ec8350', lip: '#ffb35c', top: '#ee9c50',
    ground: '#c9663c', patch: '#b95632', strip: '#f7cf95',
    ink: '#1d1a3a', rope: '#ffe94a', plant: '#1f6f63', white: '#fff6e6', blue: '#2d6bd1', skin: '#f0b38a',
  };
  // Repeatable noise, so a course always looks the same.
  const hash = n => { const v = Math.sin(n * 127.1) * 43758.5453; return v - Math.floor(v); };
  const wave = n => { const i = Math.floor(n), f = n - i, k = f * f * (3 - 2 * f); return hash(i) * (1 - k) + hash(i + 1) * k; };
  const FLAT = 9;              // the face is perfectly flat this far either side of the rope
  const front = i => 14 + 6 * i, back = i => -(50 + 10 * i);

  function make(T) {
    const color = new T.Color(), M = new T.Matrix4();

    // Joins [geometry, colour] parts into one mesh's worth of geometry.
    function join(parts) {
      const pos = [], col = [];
      for (const [geo, c] of parts) {
        const p = (geo.index ? geo.toNonIndexed() : geo).attributes.position;
        color.set(c);
        for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); col.push(color.r, color.g, color.b); }
      }
      return soup(pos, col);
    }
    function soup(pos, col) {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
      g.computeVertexNormals();
      return g;
    }
    const box = (w, h, d, x, y, z) => new T.BoxGeometry(w, h, d).translate(x, y, z);
    const tube = (r0, r1, h, x, y, z, n = 7) => new T.CylinderGeometry(r0, r1, h, n).translate(x, y, z);
    const ball = (r, x, y, z) => new T.IcosahedronGeometry(r, 1).translate(x, y, z);

    const matte = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: T.DoubleSide });

    // One flat-topped block of layered rock, with a ragged outline except where the rope hangs.
    function mesa(i, st, bottom, pos, col) {
      const zf = front(i), zb = back(i), xl = -170, ring = [];
      for (let x = xl; x < st.x1; x += 6) ring.push([x, zf, 0, 1, 1]);
      for (let z = zf; z > zb; z -= 2.5) ring.push([st.x1, z, 1, 0, T.MathUtils.smoothstep(Math.abs(z), FLAT, FLAT + 4)]);
      for (let x = st.x1; x > xl; x -= 9) ring.push([x, zb, 0, -1, 1]);
      ring.push([xl, zb, 0, -1, 1]);
      const at = (p, band) => {
        const along = (p[0] + p[1]) * 0.16 + i * 31;
        const o = p[4] * ((wave(along) - 0.55) * 5 + (hash(band * 13 + i * 7) - 0.5) * 1.6);
        return [p[0] + p[2] * o, p[1] + p[3] * o];
      };
      const quad = (a, ya, b, yb, c, yc, d, yd, k) => {
        color.set(k);
        for (const [q, y] of [[a, ya], [b, yb], [c, yc], [a, ya], [c, yc], [d, yd]]) { pos.push(q[0], y, q[1]); col.push(color.r, color.g, color.b); }
      };
      const tones = [C.rock, C.strata, C.rock, C.rockDark, C.rock, C.pale, C.rock, C.strata];
      let y = st.y, band = 0;
      while (y > bottom + 0.01) {
        const h = band ? (band % 2 ? 2.8 + hash(band + i * 9) * 2.4 : 1 + hash(band * 5 + i) * 1.2) : 0.45;
        const low = Math.max(bottom, y - h), k = band ? tones[(band + i) % tones.length] : C.lip;
        for (let n = 0; n < ring.length - 1; n++) {
          const a = at(ring[n], band), b = at(ring[n + 1], band);
          quad(a, y, a, low, b, low, b, y, k);
          if (low > bottom + 0.01) quad(a, low, at(ring[n], band + 1), low, at(ring[n + 1], band + 1), low, b, low, C.rockDark);
        }
        y = low; band++;
      }
      const outline = ring.map(p => { const q = at(p, 0); return new T.Vector2(q[0], q[1]); });
      color.set(C.top);
      for (const t of T.ShapeUtils.triangulateShape(outline, [])) for (const v of t) { pos.push(outline[v].x, st.y, outline[v].y); col.push(color.r, color.g, color.b); }
    }

    // ---------- Things of a familiar size, so the eye can work out how far down the ground is
    const props = {
      cactus: join([[tube(0.28, 0.32, 3.4, 0, 1.7, 0), C.plant], [ball(0.28, 0, 3.4, 0), C.plant],
        [box(0.9, 0.32, 0.32, 0.55, 1.4, 0), C.plant], [tube(0.17, 0.17, 1.2, 0.95, 1.9, 0), C.plant],
        [box(0.8, 0.3, 0.3, -0.5, 1.9, 0), C.plant], [tube(0.16, 0.16, 0.9, -0.85, 2.3, 0), C.plant]]),
      scrub: join([[ball(0.5, 0, 0.2, 0), C.plant], [ball(0.36, 0.5, 0.15, 0.1), '#2b8473'], [ball(0.34, -0.4, 0.12, 0.25), '#2b8473']]),
      stone: join([[new T.DodecahedronGeometry(0.6).scale(1.2, 0.7, 1).translate(0, 0.25, 0), '#a9492f']]),
      tent: join([[new T.ConeGeometry(1.9, 1.9, 4).rotateY(Math.PI / 4).translate(0, 0.95, 0), C.white], [box(0.7, 1, 0.08, 0, 0.5, 1.28), C.ink]]),
      truck: join([[box(4.6, 0.8, 1.9, 0, 0.95, 0), C.blue], [box(1.7, 0.85, 1.7, 0.4, 1.75, 0), C.white], [box(1.74, 0.45, 1.74, 0.4, 1.8, 0), C.ink],
        ...[[-1.5, 0.95], [1.5, 0.95], [-1.5, -0.95], [1.5, -0.95]].map(([x, z]) => [new T.CylinderGeometry(0.45, 0.45, 0.3, 10).rotateX(Math.PI / 2).translate(x, 0.45, z), C.ink])]),
      person: join([[box(0.36, 0.8, 0.26, 0, 0.4, 0), C.ink], [box(0.46, 0.62, 0.3, 0, 1.1, 0), C.white], [ball(0.17, 0, 1.6, 0), C.skin]]),
    };

    function scatter(steps) {
      const put = { cactus: [], scrub: [], stone: [], tent: [], truck: [], person: [] };
      const add = (kind, x, y, z, size = 1, turn = 0) => put[kind].push([x, y, z, size, turn]);
      steps.forEach((st, i) => {
        if (!st.drop) return;
        for (let k = 0; k < 46; k++) {
          const h = n => hash(k * 11 + i * 97 + n), x = st.x1 - 4 - h(1) * (i ? st.x1 - st.x0 - 6 : 80), z = back(i) + 6 + h(2) * (front(i) - back(i) - 10);
          if (Math.abs(z) < 3.5) continue;
          add(h(3) < 0.2 ? 'cactus' : h(3) < 0.65 ? 'scrub' : 'stone', x, st.y, z, 0.6 + h(4) * 0.7, h(5) * 6);
        }
      });
      const end = steps[steps.length - 1], x0 = end.x0, y = end.y, rim = front(steps.length - 2);
      for (let k = 0; k < 260; k++) {
        const h = n => hash(k * 7 + 500 + n), x = x0 + 4 + h(1) * 110, z = -80 + h(2) * 170;
        if (Math.abs(z) < 3.5 || (x < x0 + 26 && z > -20 && z < -5)) continue;
        add(h(3) < 0.13 ? 'cactus' : h(3) < 0.6 ? 'scrub' : 'stone', x, y, z, 0.6 + h(4) * 0.8, h(5) * 6);
      }
      for (let k = 0; k < 40; k++) add(hash(k) < 0.3 ? 'cactus' : 'scrub', x0 - hash(k + 60) * 90, y, rim + 5 + hash(k + 90) * 50, 0.8, k);
      add('truck', x0 + 10, y, -9, 1, 0.5);
      add('tent', x0 + 18, y, -12, 1, 0.3); add('tent', x0 + 23, y, -9.5, 1, -0.4);
      [[14, -4.6], [15, -5], [16.3, -4.5], [18, -4.8], [13.2, 5], [17, 5.2], [18.1, 4.7], [8, -6.8]].forEach(([dx, z], n) => add('person', x0 + dx, y, z, 1, n * 1.3));
      return put;
    }

    function instanced(geo, list) {
      const m = new T.InstancedMesh(geo, matte, list.length), q = new T.Quaternion(), up = new T.Vector3(0, 1, 0);
      list.forEach(([x, y, z, size, turn], n) => m.setMatrixAt(n, M.compose(new T.Vector3(x, y, z), q.setFromAxisAngle(up, turn), new T.Vector3(size, size, size))));
      m.castShadow = true; m.receiveShadow = true;
      m.computeBoundingSphere();
      return m;
    }

    // ---------- Depth marks: a line every 5 m and a number every 10, from one small texture
    const ATLAS = 8;
    function marksTexture() {
      const c = document.createElement('canvas'); c.width = c.height = 1024;
      const g = c.getContext('2d'), u = 1024 / ATLAS;
      g.fillStyle = '#fff'; g.fillRect(0, 0, u, u);
      g.font = `700 ${u * 0.82}px Barlow, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (let n = 1; n < ATLAS * ATLAS; n++) g.fillText(n * 10, (n % ATLAS + 0.5) * u, (Math.floor(n / ATLAS) + 0.54) * u);
      const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
      return t;
    }
    const marksMap = marksTexture();
    const marksMat = new T.MeshBasicMaterial({ map: marksMap, transparent: true, color: C.white, side: T.DoubleSide, depthWrite: false, fog: false });
    const rulerMat = marksMat.clone(); rulerMat.depthTest = false;
    document.fonts?.load('700 40px Barlow').then(() => { const t = marksTexture(); marksMat.map = rulerMat.map = t; marksMat.needsUpdate = rulerMat.needsUpdate = true; }, () => {});

    // `flat` draws the marks in the z = 0 plane for the side view, instead of painted on the face.
    function marks(steps, flat) {
      const pos = [], uv = [];
      const quad = (x, y, a, w, h, cell) => {     // a: position along the face
        const u = (cell % ATLAS) / ATLAS, v = 1 - (Math.floor(cell / ATLAS) + 1) / ATLAS, d = 1 / ATLAS, e = cell ? 0.002 : d * 0.3;
        for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
          const s = a + (i - 0.5) * w, t = y + (j - 0.5) * h;
          flat ? pos.push(x + s, t, 0) : pos.push(x + 0.06, t, -s);
          uv.push(u + e + i * (d - 2 * e), v + e + j * (d - 2 * e));
        }
      };
      for (const st of steps) for (let m = 5; m < st.drop; m += 5) {
        const long = m % 10 === 0, y = st.y - m;
        if (flat) { quad(st.x1, y, long ? -0.8 : -0.4, long ? 1.6 : 0.8, 0.16, 0); if (long) quad(st.x1, y, -3, 2.4, 2.4, m / 10); }
        else { quad(st.x1, y, 0, long ? 9 : 4, long ? 0.22 : 0.14, 0); if (long) for (const a of [-6.4, 6.4]) quad(st.x1, y, a, 3, 3, m / 10); }
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
      const mesh = new T.Mesh(g, flat ? rulerMat : marksMat);
      mesh.renderOrder = flat ? 5 : 1; mesh.frustumCulled = false;
      return mesh;
    }

    function sky() {
      const g = new T.SphereGeometry(1300, 24, 24), p = g.attributes.position, col = [], a = new T.Color(C.skyTop), b = new T.Color(C.skyLow);
      for (let i = 0; i < p.count; i++) { color.copy(b).lerp(a, T.MathUtils.smoothstep(p.getY(i) / 1300, 0, 0.55)); col.push(color.r, color.g, color.b); }
      g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
      const m = new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide, fog: false, depthWrite: false }));
      const sun = new T.Mesh(new T.CircleGeometry(75, 40), new T.MeshBasicMaterial({ color: C.sun, fog: false, depthWrite: false }));
      sun.position.set(-420, 420, -1050); sun.lookAt(0, 0, 0); sun.renderOrder = -1; m.renderOrder = -2;
      const group = new T.Group(); group.add(m, sun);
      return group;
    }

    function build(steps) {
      const group = new T.Group(), end = steps[steps.length - 1], gy = end.y, pos = [], col = [];
      for (let i = 0; i < steps.length - 1; i++) mesa(i, steps[i], steps[i + 1].y, pos, col);
      const rock = new T.Mesh(soup(pos, col), matte);
      rock.castShadow = rock.receiveShadow = true;

      const flat = [];             // ground, worn patches, and the pale strip you land on
      flat.push([new T.CircleGeometry(1250, 48).rotateX(-Math.PI / 2).translate(0, gy, 0), C.ground]);
      for (let k = 0; k < 70; k++) {
        const r = 2 + hash(k + 5) * 7, x = end.x0 + 6 + hash(k + 200) * 120, z = -90 + hash(k + 300) * 180;
        flat.push([new T.CircleGeometry(r, 7).rotateX(-Math.PI / 2).scale(1.4, 1, 0.8).translate(x, gy + 0.03 + k * 0.0006, z), C.patch]);
      }
      for (const st of steps.slice(1)) {
        const w = st.drop ? st.x1 - st.x0 : 34;
        flat.push([new T.PlaneGeometry(w, 2.4).rotateX(-Math.PI / 2).translate(st.x0 + w / 2, st.y + 0.1, 0), C.strip]);
        for (let m = 5; m < w; m += 5) flat.push([new T.PlaneGeometry(0.2, 2.4).rotateX(-Math.PI / 2).translate(st.x0 + m, st.y + 0.13, 0), C.rock]);
      }
      const ground = new T.Mesh(join(flat), matte);
      ground.receiveShadow = true;
      group.add(rock, ground);

      const put = scatter(steps);
      for (const k in put) if (put[k].length) group.add(instanced(props[k], put[k]));

      // Far-off mesas. Kept well away, so no camera ever has one in its way.
      const far = [];
      for (let k = 0; k < 34; k++) {
        const a = k / 34 * Math.PI * 2 + hash(k) * 0.15, r = 380 + hash(k + 40) * 420, h = 50 + hash(k + 80) * 150, w = 30 + hash(k + 120) * 60;
        const at = [end.x0 + Math.cos(a) * r, gy, Math.sin(a) * r];
        far.push([new T.CylinderGeometry(w * 0.8, w * 1.15, h, 7).rotateY(k).translate(at[0], gy + h / 2, at[2]), C.far]);
        far.push([new T.CylinderGeometry(w * 1.2, w * 2, h * 0.3, 7).rotateY(k).translate(at[0], gy + h * 0.15, at[2]), C.pale]);
      }
      group.add(new T.Mesh(join(far), matte));

      const flag = new T.Group();
      const pole = new T.Mesh(tube(0.1, 0.12, 7, 0, 3.5, 0), new T.MeshLambertMaterial({ color: C.ink })); pole.castShadow = true;
      const cloth = new T.Mesh(new T.PlaneGeometry(3.6, 2, 8, 1).translate(1.8, 0, 0), new T.MeshLambertMaterial({ color: C.rope, side: T.DoubleSide, emissive: C.rope, emissiveIntensity: 0.25 }));
      cloth.position.y = 5.9; flag.add(pole, cloth); flag.position.set(end.x0 + 16, gy, -1.8);
      group.add(flag);

      const painted = marks(steps, false), ruler = marks(steps, true);
      group.add(painted, ruler);
      return { group, cloth, painted, ruler, middle: new T.Vector3((steps[0].x1 + end.x0) / 2, gy / 2, 0) };
    }

    function dispose(world) {
      const keep = new Set(Object.values(props));
      world.group.traverse(o => { if (o.geometry && !keep.has(o.geometry)) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); });
    }

    return { build, dispose, sky, join, box, ball, tube, matte };
  }

  globalThis.SpoolWorld = { C, hash, front, make };
})();
