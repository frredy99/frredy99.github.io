import test from 'node:test';
import assert from 'node:assert/strict';
import { erfc, erf, normCdf, normSf } from '../src/core/special.js';
import { makeRng } from '../src/core/rng.js';

// Reference values from Python's math.erfc.
const ERFC_REF = [
  [-6, 2.0], [-3, 1.9999779095030015], [-1.5, 1.9661051464753108],
  [-0.5, 1.5204998778130465], [-0.001, 1.0011283787909693], [0, 1.0],
  [1e-8, 0.9999999887162083], [0.1, 0.8875370839817152],
  [0.5, 0.4795001221869535], [1, 0.15729920705028513],
  [1.5, 0.033894853524689274], [1.99, 0.004888586800383003],
  [2, 0.004677734981047265], [2.01, 0.004475150644751763],
  [2.5, 0.0004069520174449589], [3, 2.2090496998585438e-5],
  [4, 1.541725790028002e-8], [5, 1.5374597944280351e-12],
  [7, 4.183825607779414e-23], [10, 2.088487583762545e-45],
  [15, 7.212994172451206e-100], [20, 5.3958656116079005e-176],
  [26, 5.663192408856143e-296],
];

test('erfc matches the reference to relative 1e-12, tails included', () => {
  for (const [x, ref] of ERFC_REF) {
    const rel = Math.abs(erfc(x) - ref) / ref;
    assert.ok(rel < 1e-12, `erfc(${x}): rel err ${rel}`);
  }
});

test('erf is odd and consistent with erfc', () => {
  for (const x of [0.01, 0.3, 1.2, 1.999, 2.5, 4]) {
    assert.ok(Math.abs(erf(x) + erf(-x)) < 1e-15);
    assert.ok(Math.abs(erf(x) + erfc(x) - 1) < 1e-15);
  }
});

test('normal CDF and survival function are complementary', () => {
  for (const z of [-8, -2, -0.3, 0, 0.7, 3, 9]) {
    assert.ok(Math.abs(normCdf(z) + normSf(z) - 1) < 1e-15);
    assert.ok(Math.abs(normCdf(z) - normSf(-z)) <= 1e-300 + 1e-15 * normCdf(z));
  }
});

test('rng is reproducible, stream-separated, and roughly standard normal', () => {
  const a = makeRng(7, 0);
  const b = makeRng(7, 0);
  const c = makeRng(7, 1);
  let same = true;
  let differs = false;
  for (let i = 0; i < 100; i++) {
    const x = a.normal();
    if (x !== b.normal()) same = false;
    if (x !== c.normal()) differs = true;
  }
  assert.ok(same);
  assert.ok(differs);

  const r = makeRng(1, 0);
  const n = 200000;
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < n; i++) {
    const x = r.normal();
    s1 += x;
    s2 += x * x;
  }
  assert.ok(Math.abs(s1 / n) < 0.01);
  assert.ok(Math.abs(s2 / n - 1) < 0.02);
});
