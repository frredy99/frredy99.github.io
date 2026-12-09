// Special functions. JavaScript has no erf, and the flow map needs erfc with
// *relative* accuracy in the tails, so fixed-absolute-error approximations
// (e.g. Abramowitz-Stegun 7.1.26) are not usable here.

const SQRT_PI = Math.sqrt(Math.PI);

// erf(x) = 2/sqrt(pi) * exp(-x^2) * sum_{n>=0} 2^n x^(2n+1) / (1*3*...*(2n+1)).
// All terms are positive, so there is no cancellation. Used for 0 <= x < 2.
function erfSeries(x) {
  const x2 = x * x;
  let term = x;
  let sum = x;
  for (let n = 1; n < 200; n++) {
    term *= (2 * x2) / (2 * n + 1);
    sum += term;
    if (term < sum * 1e-17) break;
  }
  return (2 / SQRT_PI) * Math.exp(-x2) * sum;
}

// sqrt(pi) exp(x^2) erfc(x) = 1 / (x + (1/2)/(x + 1/(x + (3/2)/(x + ...)))).
// Evaluated bottom-up. The truncation error decays like exp(-2 x sqrt(2 n)),
// so the depth n needed for double precision shrinks as 1/x^2. Used for x >= 2.
function erfcContinuedFraction(x) {
  let f = x;
  for (let k = Math.ceil(240 / (x * x)) + 6; k >= 1; k--) f = x + k / 2 / f;
  return Math.exp(-x * x) / (SQRT_PI * f);
}

export function erfc(x) {
  if (x < 0) return 2 - erfc(-x);
  if (x < 2) return 1 - erfSeries(x);
  return erfcContinuedFraction(x);
}

export function erf(x) {
  if (x < 0) return -erf(-x);
  if (x < 2) return erfSeries(x);
  return 1 - erfcContinuedFraction(x);
}

// Standard normal CDF and survival function.
export function normCdf(z) {
  return 0.5 * erfc(-z / Math.SQRT2);
}

export function normSf(z) {
  return 0.5 * erfc(z / Math.SQRT2);
}

export function normPdf(z) {
  return Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
}
