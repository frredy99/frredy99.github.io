import test from 'node:test';
import assert from 'node:assert/strict';
import {
  logPdf, pdf, score, cdf, quantile, flowMap, denoise, posterior, mixPdf, mixCdf, mixMean,
} from '../src/core/gmm.js';

const P = { m: 1, v0: 0.05 };
const WIDE = { m: 2, v0: 0.05 };

test('score equals the finite difference of log p_t', () => {
  for (const params of [P, WIDE, { m: 0.7, v0: 0.6 }]) {
    for (const t of [0, 0.01, 0.5, 4]) {
      for (const x of [-3.1, -1, -0.2, 0, 0.4, 1.3, 5]) {
        const h = 1e-5;
        const fd = (logPdf(x + h, t, params) - logPdf(x - h, t, params)) / (2 * h);
        const s = score(x, t, params);
        assert.ok(Math.abs(fd - s) < 1e-6 * (1 + Math.abs(s)), `x=${x} t=${t}: ${fd} vs ${s}`);
      }
    }
  }
});

test('log density and score stay finite far in the tails at t = 0', () => {
  for (const x of [-50, 50]) {
    assert.ok(Number.isFinite(logPdf(x, 0, P)));
    assert.ok(Number.isFinite(score(x, 0, P)));
  }
});

test('cdf differentiates to pdf and integrates to one', () => {
  for (const t of [0, 1, 4]) {
    for (const x of [-2, -0.9, 0.1, 1.2]) {
      const h = 1e-5;
      const fd = (cdf(x + h, t, P) - cdf(x - h, t, P)) / (2 * h);
      assert.ok(Math.abs(fd - pdf(x, t, P)) < 1e-6);
    }
    assert.ok(cdf(-60, t, P) < 1e-12);
    assert.ok(Math.abs(cdf(60, t, P) - 1) < 1e-12);
  }
});

test('quantile inverts the cdf', () => {
  for (const t of [0, 0.3, 4]) {
    for (const u of [1e-9, 1e-3, 0.2, 0.5, 0.500001, 0.77, 0.999, 1 - 1e-9]) {
      const x = quantile(u, t, P);
      const back = cdf(x, t, P);
      assert.ok(Math.abs(back - u) < 1e-12, `t=${t} u=${u}: ${back}`);
    }
  }
});

// Reference: RK4 on the PF-ODE dx/dt = -1/2 s_t(x) in the clock tau = log(v0 + t),
// where it reads dx/dtau = -1/2 (m tanh(m x / v) - x) and is not stiff.
function flowMapRk4(x, s, t, params, steps = 4000) {
  const f = (y, tau) => {
    const v = Math.exp(tau);
    return -0.5 * (params.m * Math.tanh((params.m * y) / v) - y);
  };
  let tau = Math.log(params.v0 + s);
  const h = (Math.log(params.v0 + t) - tau) / steps;
  let y = x;
  for (let i = 0; i < steps; i++) {
    const k1 = f(y, tau);
    const k2 = f(y + 0.5 * h * k1, tau + 0.5 * h);
    const k3 = f(y + 0.5 * h * k2, tau + 0.5 * h);
    const k4 = f(y + h * k3, tau + h);
    y += (h / 6) * (k1 + 2 * k2 + 2 * k3 + k4);
    tau += h;
  }
  return y;
}

test('flow map agrees with a fine RK4 integration of the PF-ODE', () => {
  const cases = [
    [P, 4, 0, [-5, -2.5, -0.3, 1e-3, 0.3, 1.5, 4, 7]],
    [P, 4, 1, [-3, 0.2, 2.2]],
    [P, 1, 0.001, [-1.7, 0.05, 0.9]],
    // Between well-separated modes (F is flat near 1/2) and far in the tail
    // (F rounds to 1): the two places where a naive F^{-1}(F(x)) breaks.
    [WIDE, 6, 0, [1e-3, 0.02, 0.5]],
    [WIDE, 0.02, 0, [4.5, 6, 9]],
  ];
  for (const [params, s, t, xs] of cases) {
    for (const x of xs) {
      const exact = flowMap(x, s, t, params);
      const ref = flowMapRk4(x, s, t, params);
      assert.ok(Math.abs(exact - ref) < 1e-8 * (1 + Math.abs(ref)), `x=${x} ${s}->${t}: ${exact} vs ${ref}`);
    }
  }
  assert.equal(flowMap(0, 6, 0, WIDE), 0);
});

test('flow map is odd, increasing, and composes', () => {
  const xs = [-6, -2, -0.5, -0.01, 0.01, 0.5, 2, 6];
  let prev = -Infinity;
  for (const x of xs) {
    const y = flowMap(x, 4, 0, P);
    assert.ok(y > prev);
    prev = y;
    assert.ok(Math.abs(y + flowMap(-x, 4, 0, P)) < 1e-12);
    const twoHops = flowMap(flowMap(x, 4, 1.3, P), 1.3, 0, P);
    assert.ok(Math.abs(twoHops - y) < 1e-10);
    const roundTrip = flowMap(y, 0, 4, P);
    assert.ok(Math.abs(roundTrip - x) < 1e-9 * (1 + Math.abs(x)));
  }
});

test('forward posterior matches Bayes and its mean is the Tweedie denoiser', () => {
  for (const [a, t] of [[0.3, 4], [-2.5, 4], [1.1, 0.4]]) {
    const post = posterior(a, t, P);
    assert.ok(Math.abs(post.w[0] + post.w[1] - 1) < 1e-15);
    // p(x0 | a) ∝ p_0(x0) N(a; x0, t): the ratio to mixPdf must not depend on x0.
    const ratio = (x0) => (pdf(x0, 0, P) * Math.exp(-((a - x0) ** 2) / (2 * t))) / mixPdf(x0, post);
    const r0 = ratio(0.9);
    for (const x0 of [-1.2, -0.8, 1.0, 1.3]) {
      assert.ok(Math.abs(ratio(x0) / r0 - 1) < 1e-9);
    }
    assert.ok(Math.abs(mixMean(post) - denoise(a, t, P)) < 1e-12);
    assert.ok(mixCdf(-50, post) < 1e-12 && Math.abs(mixCdf(50, post) - 1) < 1e-12);
  }
});
