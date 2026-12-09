// Samplers. All of them run backward on a decreasing time grid
// T = t_0 > t_1 > ... > t_N and use the exact score, so the only error left
// is the discretisation.

import { score, epsStar } from './gmm.js';

// 'uniform-t' is uniform in t; 'uniform-sigma' is uniform in sigma = sqrt(t),
// which refines the grid near the data end; 'uniform-lambda' is uniform in the
// log-SNR lambda_t = -1/2 log t, i.e. geometric in t (needs tEnd > 0).
export function timeGrid(kind, T, tEnd, steps) {
  const grid = new Float64Array(steps + 1);
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    if (kind === 'uniform-t') grid[i] = T + u * (tEnd - T);
    else if (kind === 'uniform-sigma') grid[i] = (Math.sqrt(T) + u * (Math.sqrt(tEnd) - Math.sqrt(T))) ** 2;
    else if (kind === 'uniform-lambda') grid[i] = T * Math.pow(tEnd / T, u);
    else throw new Error(`unknown grid kind: ${kind}`);
  }
  grid[0] = T;
  grid[steps] = tEnd;
  return grid;
}

// The eta-family (Lecture 3, slide 71) with f = 0, g = 1:
//
//   x_{t-h} = x_t + (1 + eta^2)/2 * h * s_t(x_t) + eta * sqrt(h) * z
//
// eta = 0 is Euler on the probability flow ODE, eta = 1 is Euler-Maruyama on
// the reverse-time SDE. `scoreFn(x, t)` is the drift's score field; swapping
// it for a guided field is all that guidance changes.
//
// Returns, per grid node k = 0..N:
//   hist[k * bins + b]  histogram of all particles on [lo, hi]
//   below[k], above[k]  particles that fell left of lo / right of hi
//   mean[k], sd[k]      moments over all particles
// plus paths[j * (N + 1) + k] for the first nPaths particles, the end states,
// and (optionally) the states of the first nSnap particles at every node.
export function simulate({ grid, eta, scoreFn, start, rng, lo, hi, bins, nPaths = 0, nSnap = 0 }) {
  const N = grid.length - 1;
  const n = start.length;
  const x = Float64Array.from(start);
  const hist = new Uint32Array((N + 1) * bins);
  const below = new Uint32Array(N + 1);
  const above = new Uint32Array(N + 1);
  const mean = new Float64Array(N + 1);
  const sd = new Float64Array(N + 1);
  const paths = new Float32Array(nPaths * (N + 1));
  const snaps = new Float32Array(nSnap * (N + 1));
  const invBin = bins / (hi - lo);
  const drift = (1 + eta * eta) / 2;

  function record(k) {
    let s1 = 0;
    let s2 = 0;
    const row = k * bins;
    for (let i = 0; i < n; i++) {
      const xi = x[i];
      s1 += xi;
      s2 += xi * xi;
      const b = Math.floor((xi - lo) * invBin);
      if (b < 0) below[k]++;
      else if (b >= bins) above[k]++;
      else hist[row + b]++;
    }
    mean[k] = s1 / n;
    sd[k] = Math.sqrt(Math.max(0, s2 / n - mean[k] * mean[k]));
    for (let j = 0; j < nPaths; j++) paths[j * (N + 1) + k] = x[j];
    for (let j = 0; j < nSnap; j++) snaps[j * (N + 1) + k] = x[j];
  }

  record(0);
  for (let k = 0; k < N; k++) {
    const t = grid[k];
    const h = t - grid[k + 1];
    const a = drift * h;
    if (eta === 0) {
      for (let i = 0; i < n; i++) x[i] += a * scoreFn(x[i], t);
    } else {
      const b = eta * Math.sqrt(h);
      for (let i = 0; i < n; i++) x[i] += a * scoreFn(x[i], t) + b * rng.normal();
    }
    record(k + 1);
  }
  return { hist, below, above, mean, sd, paths, snaps, end: x, steps: N };
}

// Contraction factor of the last Euler step applied to a single mode,
// 1 - (1 + eta^2) h / (2 (v0 + h)). Negative means the step overshoots.
export function lastStepFactor(grid, eta, P) {
  const N = grid.length - 1;
  const t = grid[N - 1];
  const h = t - grid[N];
  return 1 - ((1 + eta * eta) * h) / (2 * (P.v0 + t));
}

// ---- deterministic solvers for the probability flow ODE --------------------
//
// One step from s down to t (s > t), with alpha = 1 and sigma = sqrt(time).
// `nfe` is the number of score evaluations the step costs.
export const SOLVERS = {
  // Plain Euler in t on dx/dt = -1/2 s_t(x).
  euler: {
    label: 'Euler',
    nfe: 1,
    step(x, s, t, P) {
      return x + 0.5 * (s - t) * score(x, s, P);
    },
  },
  // DDIM = exponential Euler = DPM-Solver-1 (Lecture 7, slides 13 and 35):
  // x_t = x_s - (sigma_s - sigma_t) eps*(x_s, s).
  ddim: {
    label: 'DDIM',
    nfe: 1,
    step(x, s, t, P) {
      return x - (Math.sqrt(s) - Math.sqrt(t)) * epsStar(x, s, P);
    },
  },
  // DPM-Solver-2 with gamma = 1/2 (Lecture 7, slide 37). The midpoint is taken
  // in lambda, so sigma_mid = sqrt(sigma_s sigma_t), i.e. t_mid = sqrt(s t).
  dpm2: {
    label: 'DPM-Solver-2',
    nfe: 2,
    step(x, s, t, P) {
      const sigS = Math.sqrt(s);
      const sigT = Math.sqrt(t);
      const sigMid = Math.sqrt(sigS * sigT);
      const h = Math.log(sigS / sigT);
      const e0 = epsStar(x, s, P);
      const xMid = x - (sigS - sigMid) * e0;
      const e1 = epsStar(xMid, sigMid * sigMid, P);
      // sigma_t (e^h - 1) = sigma_s - sigma_t and sigma_t (e^h - h - 1) = sigma_s - sigma_t - sigma_t h.
      return x - (sigS - sigT) * e0 - ((sigS - sigT - sigT * h) / (0.5 * h)) * (e1 - e0);
    },
  },
};

// Integrate the PF-ODE for every start point. Returns the end states and the
// paths[j * (N + 1) + k] of the first nPaths particles.
export function integrate({ grid, solver, start, P, nPaths = 0 }) {
  const N = grid.length - 1;
  const n = start.length;
  const step = SOLVERS[solver].step;
  const x = Float64Array.from(start);
  const paths = new Float32Array(nPaths * (N + 1));
  for (let j = 0; j < nPaths; j++) paths[j * (N + 1)] = x[j];
  for (let k = 0; k < N; k++) {
    const s = grid[k];
    const t = grid[k + 1];
    for (let i = 0; i < n; i++) x[i] = step(x[i], s, t, P);
    for (let j = 0; j < nPaths; j++) paths[j * (N + 1) + k + 1] = x[j];
  }
  return { end: x, paths, steps: N };
}

// Mean absolute error against reference end states for a list of NFE budgets.
// `reference[i]` must be the exact flow map of `start[i]` to tEnd.
export function errorCurve({ solver, gridKind, nfeList, start, reference, P, T, tEnd }) {
  const perStep = SOLVERS[solver].nfe;
  return nfeList.map((nfe) => {
    const steps = Math.max(1, Math.round(nfe / perStep));
    const grid = timeGrid(gridKind, T, tEnd, steps);
    const { end } = integrate({ grid, solver, start, P });
    let sum = 0;
    for (let i = 0; i < end.length; i++) sum += Math.abs(end[i] - reference[i]);
    return sum / end.length;
  });
}
