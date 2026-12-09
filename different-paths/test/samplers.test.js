import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRng } from '../src/core/rng.js';
import { score, cdf, quantile, flowMap, posterior, mixCdf, sampleMarginal } from '../src/core/gmm.js';
import { timeGrid, simulate, lastStepFactor, errorCurve } from '../src/core/samplers.js';
import { ksSorted, ksHist, w1Sorted, sortedCopy, logLogSlope } from '../src/core/metrics.js';

const P = { m: 1, v0: 0.05 };
const T = 4;
const LO = -8;
const HI = 8;
const BINS = 320;
const scoreFn = (x, t) => score(x, t, P);

function run({ eta, steps, n, seed = 1, noise = 0, field = scoreFn }) {
  const start = sampleMarginal(n, T, P, makeRng(seed, 0));
  const grid = timeGrid('uniform-t', T, 0, steps);
  const res = simulate({
    grid, eta, scoreFn: field, start, rng: makeRng(seed, 100 + noise), lo: LO, hi: HI, bins: BINS,
  });
  return { ...res, grid, start, n };
}

function ksAt(res, k) {
  const t = res.grid[k];
  return ksHist(res.hist, k * BINS, BINS, LO, HI, res.n, res.below[k], (x) => cdf(x, t, P));
}

test('time grids are decreasing and hit both ends', () => {
  for (const kind of ['uniform-t', 'uniform-sigma', 'uniform-lambda']) {
    const g = timeGrid(kind, 4, 1e-3, 16);
    assert.equal(g[0], 4);
    assert.equal(g[16], 1e-3);
    for (let i = 1; i < g.length; i++) assert.ok(g[i] < g[i - 1]);
  }
  const g = timeGrid('uniform-lambda', 4, 1e-3, 8);
  const ratio = g[1] / g[0];
  for (let i = 1; i < 8; i++) assert.ok(Math.abs(g[i + 1] / g[i] - ratio) < 1e-12);
});

test('eta = 0 and eta = 1 both follow p_t at every time', () => {
  for (const eta of [0, 1]) {
    const res = run({ eta, steps: 1000, n: 20000 });
    for (const k of [0, 250, 500, 750, 1000]) {
      const ks = ksAt(res, k);
      assert.ok(ks < 0.02, `eta=${eta} t=${res.grid[k]}: KS ${ks}`);
    }
    const exact = ksSorted(sortedCopy(res.end), (x) => cdf(x, 0, P));
    assert.ok(exact < 0.02, `eta=${eta} end KS ${exact}`);
  }
});

test('a wrong drift coefficient is detected (negative control)', () => {
  // SDE noise with the ODE's drift: the marginals no longer match.
  const res = run({ eta: 1, steps: 1000, n: 20000, field: (x, t) => 0.5 * score(x, t, P) });
  assert.ok(ksAt(res, 1000) > 0.08);
});

test('step count and particle count each control their own error', () => {
  // Few steps: discretisation error dominates at fixed n.
  for (const eta of [0, 1]) {
    const coarse = ksAt(run({ eta, steps: 8, n: 20000 }), 8);
    const fine = ksAt(run({ eta, steps: 512, n: 20000 }), 512);
    assert.ok(coarse > 3 * fine, `eta=${eta}: ${coarse} vs ${fine}`);
  }
  // Many steps: the residual is sampling noise, which shrinks with n.
  const few = ksSorted(sortedCopy(run({ eta: 1, steps: 512, n: 400 }).end), (x) => cdf(x, 0, P));
  const many = ksSorted(sortedCopy(run({ eta: 1, steps: 512, n: 20000 }).end), (x) => cdf(x, 0, P));
  assert.ok(few > many);
});

test('redrawing the noise changes SDE paths but not ODE paths', () => {
  const ode1 = run({ eta: 0, steps: 64, n: 200, noise: 0 });
  const ode2 = run({ eta: 0, steps: 64, n: 200, noise: 1 });
  const sde1 = run({ eta: 1, steps: 64, n: 200, noise: 0 });
  const sde2 = run({ eta: 1, steps: 64, n: 200, noise: 1 });
  assert.deepEqual(Array.from(ode1.end), Array.from(ode2.end));
  assert.deepEqual(Array.from(sde1.start), Array.from(sde2.start));
  assert.notDeepEqual(Array.from(sde1.end), Array.from(sde2.end));
});

test('from one start point: ODE reaches the flow map, SDE the forward posterior', () => {
  const a = 0.3;
  const n = 20000;
  const steps = 2000;
  const grid = timeGrid('uniform-t', T, 0, steps);
  const start = new Float64Array(n).fill(a);
  const common = { grid, scoreFn, start, lo: LO, hi: HI, bins: BINS };

  const ode = simulate({ ...common, eta: 0, rng: makeRng(3, 1) });
  const target = flowMap(a, T, 0, P);
  assert.ok(Math.abs(ode.end[0] - target) < 5e-3, `${ode.end[0]} vs ${target}`);
  // Deterministic: every particle from the same start ends at the same point.
  assert.ok(ode.end.every((x) => x === ode.end[0]));

  const sde = simulate({ ...common, eta: 1, rng: makeRng(3, 1) });
  const post = posterior(a, T, P);
  const ks = ksSorted(sortedCopy(sde.end), (x) => mixCdf(x, post));
  assert.ok(ks < 0.02, `KS to posterior ${ks}`);
});

test('solver orders on the uniform-lambda grid: Euler 1, DDIM 1, DPM-Solver-2 2', () => {
  const tEnd = 1e-3;
  const start = sampleMarginal(2000, T, P, makeRng(5, 0));
  const reference = Float64Array.from(start, (x) => flowMap(x, T, tEnd, P));
  const nfeList = [16, 32, 64, 128, 256];
  const slope = (solver) => {
    const errs = errorCurve({ solver, gridKind: 'uniform-lambda', nfeList, start, reference, P, T, tEnd });
    return logLogSlope(nfeList, errs);
  };
  const euler = slope('euler');
  const ddim = slope('ddim');
  const dpm2 = slope('dpm2');
  assert.ok(euler < -0.85 && euler > -1.15, `euler slope ${euler}`);
  assert.ok(ddim < -0.85 && ddim > -1.15, `ddim slope ${ddim}`);
  assert.ok(dpm2 < -1.8 && dpm2 > -2.2, `dpm2 slope ${dpm2}`);
});

test('last-step factor flags coarse steps at large eta', () => {
  assert.ok(lastStepFactor(timeGrid('uniform-t', T, 0, 256), 1, P) > 0);
  assert.ok(lastStepFactor(timeGrid('uniform-t', T, 0, 8), 2, P) < 0);
});

test('W1 to the analytic law is zero for exact quantiles and equals a rigid shift', () => {
  // Stratified sample: the exact quantiles, so there is no sampling noise.
  const n = 4000;
  const exact = Float64Array.from({ length: n }, (_, i) => quantile((i + 0.5) / n, 0, P));
  const cdf0 = (x) => cdf(x, 0, P);
  assert.ok(w1Sorted(exact, cdf0, LO, HI) < 2e-3);
  const w1 = w1Sorted(exact.map((x) => x + 0.05), cdf0, LO, HI);
  assert.ok(Math.abs(w1 - 0.05) < 2e-3, `W1 ${w1}`);
});
