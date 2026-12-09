// Small canvas helpers shared by all plots.

export const theme = {
  ink: '#1a1a1a',
  muted: '#5b6670',
  faint: '#d5dbe1',
  bg: '#ffffff',
  ode: '#0072B2',
  sde: '#D55E00',
  third: '#009E73',
  heat: [150, 168, 186],
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';

// 1rem in CSS pixels. The app scales the root font size with the stage, so
// sizing canvas text in rem keeps it in proportion on any screen.
export function remPx() {
  return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

// Match the backing store to the CSS size times devicePixelRatio and return a
// context that draws in CSS pixels.
export function fitCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(rect.width));
  const h = Math.max(1, Math.round(rect.height));
  const bw = Math.round(w * dpr);
  const bh = Math.round(h * dpr);
  if (canvas.width !== bw || canvas.height !== bh) {
    canvas.width = bw;
    canvas.height = bh;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

export function linear(d0, d1, r0, r1) {
  const k = (r1 - r0) / (d1 - d0);
  const f = (v) => r0 + (v - d0) * k;
  f.inv = (p) => d0 + (p - r0) / k;
  f.at = (u) => d0 + u * (d1 - d0);
  return f;
}

export function logarithmic(d0, d1, r0, r1) {
  const l0 = Math.log(d0);
  const k = (r1 - r0) / (Math.log(d1) - l0);
  const f = (v) => r0 + (Math.log(v) - l0) * k;
  f.inv = (p) => Math.exp(l0 + (p - r0) / k);
  f.at = (u) => d0 * Math.pow(d1 / d0, u);
  return f;
}

export function niceTicks(lo, hi, target = 5) {
  const span = hi - lo;
  const raw = span / target;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  const out = [];
  for (let i = Math.ceil(lo / step - 1e-9); i * step <= hi + 1e-9 * span; i++) out.push(i * step);
  return out;
}

export function fmtTick(v) {
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e4 || a < 1e-3) return v.toExponential(0).replace('e+', 'e').replace('e-', 'e−');
  return String(+v.toPrecision(3)).replace('-', '−');
}

export function rgba(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

export function setFont(ctx, sizeRem, weight = 400) {
  ctx.font = `${weight} ${sizeRem * remPx()}px ${FONT}`;
}

// Legend rows: [{ label, color, dash?, swatch? }], right-aligned at (x, y).
export function legend(ctx, items, x, y) {
  const R = remPx();
  setFont(ctx, 0.62);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  let yy = y;
  for (const item of items) {
    const tw = ctx.measureText(item.label).width;
    ctx.fillStyle = theme.ink;
    ctx.fillText(item.label, x, yy);
    const x1 = x - tw - 0.35 * R;
    const x0 = x1 - 1.1 * R;
    if (item.swatch) {
      ctx.fillStyle = item.color;
      ctx.fillRect(x0, yy - 0.22 * R, x1 - x0, 0.44 * R);
    } else {
      ctx.save();
      ctx.strokeStyle = item.color;
      ctx.lineWidth = item.width || 2;
      ctx.setLineDash(item.dash || []);
      ctx.beginPath();
      ctx.moveTo(x0, yy);
      ctx.lineTo(x1, yy);
      ctx.stroke();
      ctx.restore();
    }
    yy += 0.9 * R;
  }
}
