// Run: node --test test/
const test = require('node:test');
const assert = require('node:assert');
require('../sim.js');
const S = globalThis.Spool;

// Plays a drop with `hang` metres of rope over the edge.
function hang(drop, runway, metres, opts = {}) {
  const steps = S.buildCourse([[runway, drop]]);
  let len = metres + 5, r;
  for (let i = 0; i < 12; i++) {
    r = S.playDrop(S.create(steps), { len, startBack: runway * 0.5, air: 0, margin: 0.95, ...opts });
    if (!r.lastRope) break;
    len += metres - S.usable(r.lastRope.len, r.lastRope.x, steps[0]);
  }
  return r;
}

test('no rope is a splat', () => {
  const s = S.playDrop(S.create(S.buildCourse([[26, 26]])), { len: 0, startBack: 0, air: 0 });
  assert.equal(s.dead, 'splat');
});

test('too much rope is a splat, the right amount is not', () => {
  for (const [runway, drop] of [[26, 26], [26, 40], [34, 54]]) {
    assert.equal(hang(drop, runway, drop * 1.05).dead, 'splat', `${drop} m, long rope`);
    assert.ok(hang(drop, runway, drop * 0.88).done, `${drop} m, good rope`);
  }
});

test('longer rope is faster, until it kills you', () => {
  assert.ok(hang(40, 26, 36).t < hang(40, 26, 34).t);
});

test('a short rope leaves you hanging, and letting rope out gets you down', () => {
  const s = hang(40, 26, 24, { cut: false });
  assert.ok(!s.dead && !s.done && s.rope);
  for (let i = 0; i < 240 * 10 && !s.done && !s.dead; i++) S.advance(s, 0, true);
  assert.ok(s.done, 'reached the bottom');
});

test('rope bends over the cliff edge', () => {
  const s = S.create(S.buildCourse([[20, 30]]));
  Object.assign(s, { rope: { x: 10, y: 0, len: 25, step: 0 }, x: 21, y: -15, ground: false });
  const path = S.ropePath(s);
  assert.equal(path.length, 3);
  assert.deepEqual(path[1], { x: 20, y: 0 });
});

test('running off mid-spool drops you without a rope', () => {
  const s = S.create(S.buildCourse([[10, 30]]));
  S.press(s);
  for (let i = 0; i < 240 * 8 && !s.dead; i++) S.advance(s, 1);
  assert.equal(s.dead, 'splat');
  assert.equal(s.rope, null);
});

test('a tap without a rope is a jump', () => {
  const s = S.create(S.buildCourse([[20, 30]]));
  S.press(s); S.advance(s, 0); S.release(s);
  assert.ok(!s.ground && !s.rope && s.vy > 0);
});

test('the bot finishes every built-in course', () => {
  for (const c of S.COURSES) assert.ok(S.solve(S.buildCourse(c.drops)), c.name);
});

test('the bot finishes random courses', () => {
  for (let seed = 0; seed < 25; seed++) assert.ok(S.solve(S.buildCourse(S.randomCourse(seed))), `seed ${seed}`);
});
