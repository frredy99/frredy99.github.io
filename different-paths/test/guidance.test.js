import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRng } from '../src/core/rng.js';
import { score, condScore, pdf } from '../src/core/gmm.js';
import { cfgScore, tiltedLogDensity, tiltedGrid, interpGrid, sampleGrid } from '../src/core/guidance.js';
import { timeGrid, simulate } from '../src/core/samplers.js';

const T = 4;

test('cfg score reduces to the unconditional and conditional scores', () => {
  const P = { m: 1, v0: 0.05 };
  for (const [x, t] of [[-1.3, 0.2], [0.4, 2], [2.2, 4]]) {
    assert.equal(cfgScore(x, t, 1, 0, P), score(x, t, P));
    assert.equal(cfgScore(x, t, 1, 1, P), condScore(x, t, 1, P));
    assert.equal(cfgScore(x, t, -1, 1, P), condScore(x, t, -1, P));
  }
});

test('cfg score is the score of the tilted density', () => {
  const P = { m: 1, v0: 0.3 };
  for (const omega of [0.5, 2, 4]) {
    for (const [x, t] of [[-0.7, 0.1], [0.9, 1.5], [3, 4]]) {
      const h = 1e-5;
      const fd = (tiltedLogDensity(x + h, t, 1, omega, P) - tiltedLogDensity(x - h, t, 1, omega, P)) / (2 * h);
      assert.ok(Math.abs(fd - cfgScore(x, t, 1, omega, P)) < 1e-6);
    }
  }
});

test('tilted grid is normalised and has the right special cases', () => {
  const P = { m: 1, v0: 0.05 };
  for (const t of [0, 1, 4]) {
    const cond = tiltedGrid(t, 1, 1, P);
    assert.ok(Math.abs(cond.cdf[cond.cdf.length - 1] - 1) < 1e-12);
    assert.ok(Math.abs(cond.mean - P.m) < 1e-6);
    assert.ok(Math.abs(cond.sd - Math.sqrt(P.v0 + t)) < 1e-4);
    const uncond = tiltedGrid(t, 1, 0, P);
    for (const x of [-1, 0.2, 1.1]) {
      assert.ok(Math.abs(interpGrid(uncond.xs, uncond.pdf, x) - pdf(x, t, P)) < 2e-3);
    }
  }
});

function guidedRun({ P, omega, eta, steps = 1000, n = 20000 }) {
  const startGrid = tiltedGrid(T, 1, omega, P);
  const rng = makeRng(11, 0);
  const start = Float64Array.from({ length: n }, () => sampleGrid(startGrid, rng.uniform()));
  const res = simulate({
    grid: timeGrid('uniform-t', T, 0, steps),
    eta,
    scoreFn: (x, t) => cfgScore(x, t, 1, omega, P),
    start,
    rng: makeRng(11, 1),
    lo: -12,
    hi: 12,
    bins: 480,
  });
  return { mean: res.mean[steps], sd: res.sd[steps] };
}

test('omega = 1 from the tilted start: every eta returns p_0(. | c)', () => {
  const P = { m: 1, v0: 0.05 };
  for (const eta of [0, 1, 2]) {
    const { mean, sd } = guidedRun({ P, omega: 1, eta });
    assert.ok(Math.abs(mean - P.m) < 0.02, `eta=${eta} mean ${mean}`);
    assert.ok(Math.abs(sd / Math.sqrt(P.v0) - 1) < 0.06, `eta=${eta} sd ${sd}`);
  }
});

test('omega = 3: ODE and SDE end at different laws, neither the tilted p~_0', () => {
  const P = { m: 1, v0: 0.5 };
  const tilt = tiltedGrid(0, 1, 3, P);
  const ode = guidedRun({ P, omega: 3, eta: 0 });
  const sde = guidedRun({ P, omega: 3, eta: 1 });
  const hot = guidedRun({ P, omega: 3, eta: 2 });
  assert.ok(sde.sd - ode.sd > 0.05, `sd: ode ${ode.sd} sde ${sde.sd}`);
  assert.ok(ode.mean - tilt.mean > 0.2, `mean: ode ${ode.mean} tilt ${tilt.mean}`);
  assert.ok(sde.mean - tilt.mean > 0.1, `mean: sde ${sde.mean} tilt ${tilt.mean}`);
  // More stochasticity moves the end law toward the tilted density.
  assert.ok(Math.abs(hot.mean - tilt.mean) < Math.abs(sde.mean - tilt.mean));
  assert.ok(Math.abs(sde.mean - tilt.mean) < Math.abs(ode.mean - tilt.mean));
});
