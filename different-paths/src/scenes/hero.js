// Overview figure: the same start particles carried from noise to data by the
// probability flow ODE and by the reverse-time SDE, over the shared marginals.
// It loops; every loop keeps the ODE paths and redraws the SDE noise.

import { logPdf, score, sampleMarginal } from '../core/gmm.js';
import { simulate, timeGrid } from '../core/samplers.js';
import { makeRng } from '../core/rng.js';
import { SpaceTimePanel } from '../plot/spacetime.js';
import { theme } from '../plot/canvas.js';

const T = 4;
const STEPS = 240;
const N_PATHS = 26;
const P = { m: 1, v0: 0.05 };
const X = 6;
const SEED = 3;
const DRAW_SECONDS = 5;
const HOLD_SECONDS = 2.5;

export function mountHero(canvas, { animate }) {
  const panel = new SpaceTimePanel(canvas, { histFrac: 0 });
  panel.setDomain({ T, X });
  panel.setDensity((x, t) => logPdf(x, t, P));

  const grid = timeGrid('uniform-t', T, 0, STEPS);
  const common = {
    grid,
    scoreFn: (x, t) => score(x, t, P),
    start: sampleMarginal(N_PATHS, T, P, makeRng(SEED, 0)),
    lo: -X,
    hi: X,
    bins: 1,
    nPaths: N_PATHS,
  };
  const ode = simulate({ ...common, eta: 0, rng: makeRng(SEED, 1) });
  let round = 0;
  let sde = simulate({ ...common, eta: 1, rng: makeRng(SEED, 100) });

  let clock = animate ? 0 : DRAW_SECONDS; // seconds into the current loop
  let drawn = -1;
  let running = false;
  let raf = 0;
  let last = 0;

  const index = () => Math.min(STEPS, Math.round((clock / DRAW_SECONDS) * STEPS));

  function draw() {
    const k = index();
    panel.layout();
    panel.drawBase();
    panel.drawPaths({ paths: sde.paths, nPaths: N_PATHS, grid, upTo: k, color: theme.sde, alpha: 0.6, width: 1.3 });
    panel.drawPaths({ paths: ode.paths, nPaths: N_PATHS, grid, upTo: k, color: theme.ode, alpha: 0.95, width: 1.7 });
    if (k < STEPS) panel.drawCursor(grid[k]);
    drawn = k;
  }

  function tick(now) {
    if (!running) return;
    clock += Math.max(0, Math.min(0.1, (now - last) / 1000));
    last = now;
    if (clock >= DRAW_SECONDS + HOLD_SECONDS) {
      round += 1;
      sde = simulate({ ...common, eta: 1, rng: makeRng(SEED, 100 + round) });
      clock = 0;
    }
    if (index() !== drawn) draw();
    raf = requestAnimationFrame(tick);
  }

  return {
    draw,
    start() {
      if (!animate || running) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    },
    stop() {
      running = false;
      cancelAnimationFrame(raf);
    },
  };
}
