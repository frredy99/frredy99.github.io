// Closed-form quantities for the toy model.
//
//   target   p_0 = 1/2 N(-m, v0) + 1/2 N(+m, v0)
//   forward  dX = dW           =>  p_t = 1/2 N(-m, v0+t) + 1/2 N(+m, v0+t)
//
// so alpha_t = 1, sigma_t = sqrt(t). P = { m, v0 } everywhere below.

import { normCdf, normSf } from './special.js';

const LOG_2PI = Math.log(2 * Math.PI);

export function logPdf(x, t, P) {
  const v = P.v0 + t;
  const a = Math.abs((P.m * x) / v);
  // p_t(x) = N(x; 0, v) exp(-m^2/2v) cosh(m x / v), with log cosh written so
  // that it cannot overflow.
  const logCosh = a + Math.log1p(Math.exp(-2 * a)) - Math.LN2;
  return -(x * x + P.m * P.m) / (2 * v) - 0.5 * (LOG_2PI + Math.log(v)) + logCosh;
}

export function pdf(x, t, P) {
  return Math.exp(logPdf(x, t, P));
}

// Score d/dx log p_t(x).
export function score(x, t, P) {
  const v = P.v0 + t;
  return (P.m * Math.tanh((P.m * x) / v) - x) / v;
}

// Class c in {-1, +1} is the mixture component: p_t(x | c) = N(c m, v0 + t).
export function condLogPdf(x, t, c, P) {
  const v = P.v0 + t;
  const d = x - c * P.m;
  return -(d * d) / (2 * v) - 0.5 * (LOG_2PI + Math.log(v));
}

export function condPdf(x, t, c, P) {
  return Math.exp(condLogPdf(x, t, c, P));
}

export function condScore(x, t, c, P) {
  return (c * P.m - x) / (P.v0 + t);
}

export function cdf(x, t, P) {
  const sd = Math.sqrt(P.v0 + t);
  return 0.5 * (normCdf((x - P.m) / sd) + normCdf((x + P.m) / sd));
}

// Tweedie: E[x_0 | x_t = x] = x + sigma_t^2 s_t(x), with sigma_t^2 = t.
export function denoise(x, t, P) {
  return x + t * score(x, t, P);
}

// Noise head: eps*(x, t) = -sigma_t s_t(x).
export function epsStar(x, t, P) {
  return -Math.sqrt(t) * score(x, t, P);
}

// ---- quantiles and the exact flow map ------------------------------------
//
// p_t is symmetric, so work on a >= 0 and describe a point either by the
// central mass D(a) = P(0 < X_t < a) or by the survival S(a) = P(X_t > a).
// D + S = 1/2. Matching whichever is smaller keeps relative precision both
// between the modes (where F is flat near 1/2) and in the tails (where F
// rounds to 1).

function centralMass(a, t, P) {
  const sd = Math.sqrt(P.v0 + t);
  return 0.5 * (normSf((P.m - a) / sd) - normSf((P.m + a) / sd));
}

function survival(a, t, P) {
  const sd = Math.sqrt(P.v0 + t);
  return 0.5 * (normSf((a - P.m) / sd) + normSf((a + P.m) / sd));
}

function upperBound(t, P) {
  return P.m + 40 * Math.sqrt(P.v0 + t);
}

function solveCentral(D, t, P) {
  let lo = 0;
  let hi = upperBound(t, P);
  for (let i = 0; i < 64; i++) {
    const mid = 0.5 * (lo + hi);
    if (centralMass(mid, t, P) < D) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

function solveSurvival(S, t, P) {
  let lo = 0;
  let hi = upperBound(t, P);
  for (let i = 0; i < 64; i++) {
    const mid = 0.5 * (lo + hi);
    if (survival(mid, t, P) > S) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

// F_t^{-1}(u).
export function quantile(u, t, P) {
  if (u < 0.5) return -quantile(1 - u, t, P);
  const D = u - 0.5;
  return D < 0.25 ? solveCentral(D, t, P) : solveSurvival(1 - u, t, P);
}

// Exact probability-flow map Psi_{s -> t}(x) = F_t^{-1}(F_s(x)).
// In one dimension PF-ODE paths cannot cross and each time-slice has law p_t,
// so a path keeps its quantile.
export function flowMap(x, s, t, P) {
  if (s === t || x === 0) return x;
  const a = Math.abs(x);
  const sign = x < 0 ? -1 : 1;
  const D = centralMass(a, s, P);
  if (D < 0.25) return sign * solveCentral(D, t, P);
  const S = survival(a, s, P);
  if (!(S > 1e-300)) {
    // Far tail: only the nearer component matters and the map is affine.
    return sign * (P.m + ((a - P.m) * Math.sqrt(P.v0 + t)) / Math.sqrt(P.v0 + s));
  }
  return sign * solveSurvival(S, t, P);
}

// ---- forward posterior -----------------------------------------------------
//
// p(x_0 | x_t = a) is again a two-component mixture.
// Returned as { w: [w-, w+], mu: [mu-, mu+], var }.
export function posterior(a, t, P) {
  const v = P.v0 + t;
  const wPlus = 1 / (1 + Math.exp((-2 * P.m * a) / v));
  const shrink = P.v0 / v;
  return {
    w: [1 - wPlus, wPlus],
    mu: [-P.m + shrink * (a + P.m), P.m + shrink * (a - P.m)],
    var: (P.v0 * t) / v,
  };
}

export function mixPdf(x, mix) {
  const sd = Math.sqrt(mix.var);
  let p = 0;
  for (let k = 0; k < mix.w.length; k++) {
    const z = (x - mix.mu[k]) / sd;
    p += (mix.w[k] * Math.exp(-0.5 * z * z)) / (sd * Math.sqrt(2 * Math.PI));
  }
  return p;
}

export function mixCdf(x, mix) {
  const sd = Math.sqrt(mix.var);
  let c = 0;
  for (let k = 0; k < mix.w.length; k++) c += mix.w[k] * normCdf((x - mix.mu[k]) / sd);
  return c;
}

export function mixMean(mix) {
  let mean = 0;
  for (let k = 0; k < mix.w.length; k++) mean += mix.w[k] * mix.mu[k];
  return mean;
}

// Draw n samples from p_t (a component sign plus Gaussian noise).
export function sampleMarginal(n, t, P, rng) {
  const sd = Math.sqrt(P.v0 + t);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const c = rng.uniform() < 0.5 ? -1 : 1;
    out[i] = c * P.m + sd * rng.normal();
  }
  return out;
}
