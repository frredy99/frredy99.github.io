// Distances between particle sets and analytic distributions.

// Kolmogorov-Smirnov distance of a sorted sample to a CDF.
export function ksSorted(sorted, cdfFn) {
  const n = sorted.length;
  let d = 0;
  for (let i = 0; i < n; i++) {
    const F = cdfFn(sorted[i]);
    d = Math.max(d, Math.abs(F - i / n), Math.abs(F - (i + 1) / n));
  }
  return d;
}

// KS distance evaluated at histogram bin edges only (cheap; used live).
// `counts` holds `bins` bin counts on [lo, hi]; `below` is the number of
// particles left of lo, and n is the total particle count.
export function ksHist(counts, offset, bins, lo, hi, n, below, cdfFn) {
  let cum = below;
  let d = Math.abs(cum / n - cdfFn(lo));
  const width = (hi - lo) / bins;
  for (let b = 0; b < bins; b++) {
    cum += counts[offset + b];
    d = Math.max(d, Math.abs(cum / n - cdfFn(lo + (b + 1) * width)));
  }
  return d;
}

// Wasserstein-1 distance of a sorted sample to a distribution with CDF cdfFn:
// W1 = integral of |F_n(x) - F(x)| dx, by the midpoint rule on [lo, hi].
export function w1Sorted(sorted, cdfFn, lo, hi, cells = 4000) {
  const n = sorted.length;
  const dx = (hi - lo) / cells;
  let j = 0;
  let sum = 0;
  for (let i = 0; i < cells; i++) {
    const x = lo + (i + 0.5) * dx;
    while (j < n && sorted[j] <= x) j++;
    sum += Math.abs(j / n - cdfFn(x));
  }
  return sum * dx;
}

export function sortedCopy(values) {
  return Float64Array.from(values).sort();
}

// Least-squares slope of log(y) against log(x).
export function logLogSlope(xs, ys) {
  const n = xs.length;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const lx = Math.log(xs[i]);
    const ly = Math.log(ys[i]);
    sx += lx;
    sy += ly;
    sxx += lx * lx;
    sxy += lx * ly;
  }
  return (n * sxy - sx * sy) / (n * sxx - sx * sx);
}
