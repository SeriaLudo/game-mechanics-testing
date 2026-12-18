// Prints how rope length changes the outcome of a drop. Run: node test/sweep.js [drop] [runway]
require('../sim.js');
const S = globalThis.Spool;
const drop = +process.argv[2] || 40, runway = +process.argv[3] || 26;
const steps = S.buildCourse([[runway, drop]]);
console.log(`drop ${drop} m, runway ${runway} m`);
console.log('hang%   run off, cut well      run off, never cut     jump, cut well');
for (let f = 0.3; f <= 1.05; f += 0.05) {
  const row = [{ jump: false, cut: true }, { jump: false, cut: false }, { jump: true, cut: true }].map(o => {
    // Solve for the rope length that leaves f*drop hanging from where the anchor lands.
    let len = drop * f + 5, r;
    for (let i = 0; i < 12; i++) {
      r = S.playDrop(S.create(steps), { len, startBack: runway * 0.5, air: 0, margin: 0.95, ...o });
      const d = r.drops[0]; if (!d || !d.rope) break;
      len += drop * f - d.usable;
    }
    const d = r.drops[0];
    return (d ? `${d.how} ${d.impact.toFixed(1)} m/s ${d.t.toFixed(2)}s` : 'still hanging').padEnd(23);
  });
  console.log(`${Math.round(f * 100)}%`.padEnd(8) + row.join(''));
}
