// Classifier-free guidance on the toy model (Lecture 6).
//
// The class c in {-1, +1} is the mixture component, so both scores are exact:
//
//   s^CFG(x, t) = omega * s_t(x | c) + (1 - omega) * s_t(x)
//
// At each fixed t this is the score of the tilted density
//
//   p~_t(x) ∝ p_t(x) p_t(c | x)^omega ∝ p_t(x)^(1 - omega) p_t(x | c)^omega.

import { score, condScore, logPdf, condLogPdf } from './gmm.js';

export function cfgScore(x, t, c, omega, P) {
  return omega * condScore(x, t, c, P) + (1 - omega) * score(x, t, P);
}

// Unnormalised log tilted density.
export function tiltedLogDensity(x, t, c, omega, P) {
  return (1 - omega) * logPdf(x, t, P) + omega * condLogPdf(x, t, c, P);
}

// Normalised tilted density tabulated on a uniform x-grid (trapezoid rule).
// Returns { xs, pdf, cdf, mean, sd }.
export function tiltedGrid(t, c, omega, P, size = 4001) {
  // The tilt lies between N(c m, v) and N(c (2 omega - 1) m, v); cover both.
  const sd = Math.sqrt(P.v0 + t);
  const L = P.m * (2 * Math.abs(omega) + 1) + 8 * sd;
  const xs = new Float64Array(size);
  const dens = new Float64Array(size);
  const cdf = new Float64Array(size);
  const dx = (2 * L) / (size - 1);
  let peak = -Infinity;
  for (let i = 0; i < size; i++) {
    xs[i] = -L + i * dx;
    dens[i] = tiltedLogDensity(xs[i], t, c, omega, P);
    if (dens[i] > peak) peak = dens[i];
  }
  for (let i = 0; i < size; i++) dens[i] = Math.exp(dens[i] - peak);
  for (let i = 1; i < size; i++) cdf[i] = cdf[i - 1] + 0.5 * (dens[i] + dens[i - 1]) * dx;
  const Z = cdf[size - 1];
  let m1 = 0;
  let m2 = 0;
  for (let i = 0; i < size; i++) {
    dens[i] /= Z;
    cdf[i] /= Z;
    const w = i === 0 || i === size - 1 ? 0.5 * dx : dx;
    m1 += w * dens[i] * xs[i];
    m2 += w * dens[i] * xs[i] * xs[i];
  }
  return { xs, pdf: dens, cdf, mean: m1, sd: Math.sqrt(Math.max(0, m2 - m1 * m1)) };
}

// Linear interpolation of a tabulated function.
export function interpGrid(xs, ys, x) {
  const n = xs.length;
  if (x <= xs[0] || x >= xs[n - 1]) return x <= xs[0] ? ys[0] : ys[n - 1];
  const f = ((x - xs[0]) / (xs[n - 1] - xs[0])) * (n - 1);
  const i = Math.min(n - 2, Math.floor(f));
  return ys[i] + (f - i) * (ys[i + 1] - ys[i]);
}

// Inverse-CDF sampling from a tabulated density: u in (0, 1) -> x.
export function sampleGrid(g, u) {
  let lo = 0;
  let hi = g.cdf.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (g.cdf[mid] < u) lo = mid;
    else hi = mid;
  }
  const span = g.cdf[hi] - g.cdf[lo];
  const f = span > 0 ? (u - g.cdf[lo]) / span : 0.5;
  return g.xs[lo] + f * (g.xs[hi] - g.xs[lo]);
}
