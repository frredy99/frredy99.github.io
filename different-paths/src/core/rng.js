// Seeded random numbers: sfc32 seeded through splitmix32.
// Two independent streams are used by the scenes: one for the start particles
// and one for the stepwise noise, so "redraw noise" keeps the starts fixed.

function splitmix32(a) {
  return function next() {
    a |= 0;
    a = (a + 0x9e3779b9) | 0;
    let t = a ^ (a >>> 16);
    t = Math.imul(t, 0x21f0aaad);
    t = t ^ (t >>> 15);
    t = Math.imul(t, 0x735a2d97);
    return (t ^ (t >>> 15)) >>> 0;
  };
}

export function makeRng(seed, stream = 0) {
  const sm = splitmix32((seed | 0) ^ Math.imul((stream | 0) + 1, 0x9e3779b1));
  let a = sm();
  let b = sm();
  let c = sm();
  let d = 1;

  function u32() {
    a |= 0;
    b |= 0;
    c |= 0;
    d |= 0;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return t >>> 0;
  }
  for (let i = 0; i < 12; i++) u32();

  // Open interval (0, 1): never returns 0, so log() below is safe.
  function uniform() {
    return (u32() + 0.5) / 4294967296;
  }

  let spare = 0;
  let hasSpare = false;
  function normal() {
    if (hasSpare) {
      hasSpare = false;
      return spare;
    }
    const r = Math.sqrt(-2 * Math.log(uniform()));
    const phi = 2 * Math.PI * uniform();
    spare = r * Math.sin(phi);
    hasSpare = true;
    return r * Math.cos(phi);
  }

  return { u32, uniform, normal };
}
