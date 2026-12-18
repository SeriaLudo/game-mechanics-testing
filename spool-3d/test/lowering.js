// Prints how much letting rope out makes up for a short rope. Run: node test/lowering.js [drop] [runway]
require('../sim.js');
const S = globalThis.Spool;
const drop = +process.argv[2] || 26, runway = +process.argv[3] || 26, rates = [0, 3, 4, 6, 8];
console.log(`drop ${drop} m. Lowering all the way, by speed (m/s)\nhang%   ` + rates.map(r => String(r).padEnd(20)).join(''));
for (let f = 0.5; f <= 0.98; f += 0.05) {
  console.log(`${Math.round(f * 100)}%`.padEnd(8) + rates.map(lower => {
    const steps = S.buildCourse([[runway, drop]]);
    let len = drop * f + 5, r;
    for (let i = 0; i < 10; i++) {
      r = S.playDrop(S.create(steps, { ...S.DEFAULTS, lower }), { len, startBack: runway / 2, air: 0, margin: 0.95, lower: true });
      if (!r.lastRope) break;
      len += drop * f - S.usable(r.lastRope.spooled, r.lastRope.x, steps[0]);
    }
    const d = r.drops[0];
    return (d ? `${d.how} ${d.t.toFixed(2)}s` : 'hanging').padEnd(20);
  }).join(''));
}
