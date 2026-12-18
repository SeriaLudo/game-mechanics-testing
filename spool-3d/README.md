# Spool 3D

Run at a cliff edge, spool out rope, anchor it, jump. The closer to the ground the rope catches you,
the faster you're down. Too close and you splat. Drawn with Three.js: you move left, right, up and
down only, and the depth is scenery. If something breaks, the error shows in a box on the page.

## Run it

Open `index.html` in a browser. There's no build step. Three.js 0.187.0 and the fonts load from the
internet.

## Controls

| | Keyboard | Touch |
|---|---|---|
| Run | ← → or A D | ◀ ▶ |
| Spool rope, release to anchor | Hold Space | Hold Spool |
| Jump (once anchored) | Space | Jump |
| Cut the rope (in the air) | Space | Cut |
| Let out more rope (hanging) | ↓ or S | Lower |
| Start over / next course | R / N | Buttons after a run |
| Change camera | C | Camera button |

## Files

| File | What it does |
|---|---|
| `sim.js` | Physics, courses and the bot. No DOM, so it also runs in Node |
| `sound.js` | Synthesised sound effects |
| `world.js` | Cliffs, ground, depth marks and scenery for a course |
| `draw.js` | Cameras, climber, rope, catch net and effects. Reads the simulation, never changes it |
| `game.js` | Input, runs, medals, menus and tuning sliders |
| `index.html` | Markup, styles and the on-page error box |

## Check it

```
node --test test/sim.test.js
```
