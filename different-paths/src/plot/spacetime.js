// Space-time panel: time on the horizontal axis (t = T on the left, the data
// end on the right, so sampling runs left to right), state x on the vertical
// axis, an optional sideways histogram sharing the x axis on the right.

import {
  theme, fitCanvas, linear, logarithmic, niceTicks, fmtTick, rgba, setFont, remPx, legend,
} from './canvas.js';

const HEAT_COLS = 240;
const HEAT_ROWS = 180;

export class SpaceTimePanel {
  constructor(canvas, { histFrac = 0.27 } = {}) {
    this.canvas = canvas;
    this.histFrac = histFrac;
    this.heat = document.createElement('canvas');
    this.heat.width = HEAT_COLS;
    this.heat.height = HEAT_ROWS;
    this.heatDirty = true;
    this.domain = null;
    this.logDens = null;
  }

  // { T, tEnd, xLo, xHi, timeAxis: 'linear' | 'log' }; X is shorthand for
  // the symmetric range [-X, X].
  setDomain(domain) {
    const d = { tEnd: 0, timeAxis: 'linear', ...domain };
    if (d.xLo === undefined) d.xLo = -d.X;
    if (d.xHi === undefined) d.xHi = d.X;
    this.domain = d;
    this.heatDirty = true;
  }

  // (x, t) => log density, up to a constant per t. The heatmap is normalised
  // column by column, so it shows the shape of each time-slice.
  setDensity(logDens) {
    this.logDens = logDens;
    this.heatDirty = true;
  }

  layout() {
    const { ctx, w, h } = fitCanvas(this.canvas);
    const R = remPx();
    const left = 2.2 * R;
    const right = 0.3 * R;
    const top = 0.5 * R;
    const bottom = 2.2 * R;
    const inner = w - left - right;
    const gap = this.histFrac > 0 ? 0.7 * R : 0;
    const histW = this.histFrac * inner;
    const plotW = inner - histW - gap;
    const plotH = h - top - bottom;
    this.ctx = ctx;
    this.w = w;
    this.h = h;
    this.plot = { x: left, y: top, w: plotW, h: plotH };
    this.hist = { x: left + plotW + gap, y: top, w: histW, h: plotH };
    const { T, tEnd, xLo, xHi, timeAxis } = this.domain;
    this.tx = timeAxis === 'log'
      ? logarithmic(T, tEnd, left, left + plotW)
      : linear(T, tEnd, left, left + plotW);
    this.yx = linear(xLo, xHi, top + plotH, top);
    return this;
  }

  buildHeat() {
    const hctx = this.heat.getContext('2d');
    const img = hctx.createImageData(HEAT_COLS, HEAT_ROWS);
    const { xLo, xHi } = this.domain;
    const column = new Float64Array(HEAT_ROWS);
    const [hr, hg, hb] = theme.heat;
    const [br, bg, bb] = theme.heatBase;
    for (let j = 0; j < HEAT_COLS; j++) {
      const t = this.tx.at((j + 0.5) / HEAT_COLS);
      let peak = -Infinity;
      for (let i = 0; i < HEAT_ROWS; i++) {
        const x = xHi - ((i + 0.5) / HEAT_ROWS) * (xHi - xLo);
        column[i] = this.logDens(x, t);
        if (column[i] > peak) peak = column[i];
      }
      for (let i = 0; i < HEAT_ROWS; i++) {
        const v = Math.pow(Math.exp(column[i] - peak), 0.8);
        const o = 4 * (i * HEAT_COLS + j);
        img.data[o] = br + (hr - br) * v;
        img.data[o + 1] = bg + (hg - bg) * v;
        img.data[o + 2] = bb + (hb - bb) * v;
        img.data[o + 3] = 255;
      }
    }
    hctx.putImageData(img, 0, 0);
    this.heatDirty = false;
    this.heatVersion = theme.version;
  }

  // Clear, draw the density heatmap, the frame and both axes.
  drawBase({ timeLabel = 'time t   (sampling runs →)' } = {}) {
    const { ctx, plot } = this;
    const R = remPx();
    ctx.clearRect(0, 0, this.w, this.h);
    if (this.logDens) {
      if (this.heatDirty || this.heatVersion !== theme.version) this.buildHeat();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.heat, plot.x, plot.y, plot.w, plot.h);
    }
    ctx.strokeStyle = theme.muted;
    ctx.lineWidth = 1;
    ctx.strokeRect(plot.x + 0.5, plot.y + 0.5, plot.w - 1, plot.h - 1);

    const { T, tEnd, xLo, xHi, timeAxis } = this.domain;
    setFont(ctx, 0.62);
    ctx.fillStyle = theme.muted;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const v of niceTicks(xLo, xHi, 6)) {
      const y = this.yx(v);
      ctx.fillText(fmtTick(v), plot.x - 0.3 * R, y);
      ctx.beginPath();
      ctx.moveTo(plot.x - 0.2 * R, y);
      ctx.lineTo(plot.x, y);
      ctx.stroke();
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const tTicks = timeAxis === 'log' ? logTicks(tEnd, T) : niceTicks(tEnd, T, 4);
    for (const v of tTicks) {
      const x = this.tx(v);
      ctx.fillText(fmtTick(v), x, plot.y + plot.h + 0.3 * R);
      ctx.beginPath();
      ctx.moveTo(x, plot.y + plot.h);
      ctx.lineTo(x, plot.y + plot.h + 0.2 * R);
      ctx.stroke();
    }
    ctx.fillText(timeLabel, plot.x + plot.w / 2, plot.y + plot.h + 1.15 * R);
    ctx.save();
    ctx.translate(0.55 * R, plot.y + plot.h / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textBaseline = 'middle';
    ctx.fillText('x', 0, 0);
    ctx.restore();
  }

  // paths[j * (N + 1) + k] for j < nPaths, drawn up to grid index `upTo`.
  drawPaths({ paths, nPaths, grid, upTo, color, alpha = 0.5, width = 1.2, from = 0 }) {
    const { ctx, plot } = this;
    const stride = grid.length;
    ctx.save();
    ctx.beginPath();
    ctx.rect(plot.x, plot.y, plot.w, plot.h);
    ctx.clip();
    ctx.strokeStyle = rgba(color, alpha);
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    for (let j = from; j < nPaths; j++) {
      ctx.beginPath();
      ctx.moveTo(this.tx(grid[0]), this.yx(paths[j * stride]));
      for (let k = 1; k <= upTo; k++) ctx.lineTo(this.tx(grid[k]), this.yx(paths[j * stride + k]));
      ctx.stroke();
    }
    ctx.restore();
  }

  // Draw t -> fn(t) as a curve over the plot, sampled along the time axis.
  drawTimeCurve(fn, { color = theme.ink, width = 2, dash = [], samples = 160, tFrom, tTo } = {}) {
    const { ctx, plot } = this;
    const { T, tEnd } = this.domain;
    const u0 = tFrom === undefined ? 0 : (this.tx(tFrom) - plot.x) / plot.w;
    const u1 = tTo === undefined ? 1 : (this.tx(tTo) - plot.x) / plot.w;
    ctx.save();
    ctx.beginPath();
    ctx.rect(plot.x, plot.y, plot.w, plot.h);
    ctx.clip();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.beginPath();
    for (let i = 0; i <= samples; i++) {
      const u = u0 + ((u1 - u0) * i) / samples;
      const t = Math.min(T, Math.max(tEnd, this.tx.at(u)));
      const px = plot.x + u * plot.w;
      const py = this.yx(fn(t));
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  drawCursor(t) {
    const { ctx, plot } = this;
    const x = this.tx(t);
    ctx.save();
    ctx.strokeStyle = theme.ink;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, plot.y);
    ctx.lineTo(x, plot.y + plot.h);
    ctx.stroke();
    ctx.restore();
  }

  // Sideways histogram of `counts[offset .. offset + bins)` on [lo, hi] with
  // analytic density curves on top. curves: [{ fn, color, dash, width, label }].
  // The density axis is scaled by the first curve so both panels agree.
  drawHist({ counts, offset = 0, bins, lo, hi, n, color, curves = [], label = 'density', particlesLabel = 'particles' }) {
    const { ctx, hist } = this;
    const R = remPx();
    const samples = 240;
    let peak = 0;
    if (curves.length) {
      for (let i = 0; i <= samples; i++) peak = Math.max(peak, curves[0].fn(lo + ((hi - lo) * i) / samples));
    }
    const width = (hi - lo) / bins;
    if (!curves.length && counts) {
      for (let b = 0; b < bins; b++) peak = Math.max(peak, counts[offset + b] / (n * width));
    }
    const dx = linear(0, 1.3 * peak || 1, hist.x, hist.x + hist.w);

    ctx.save();
    ctx.beginPath();
    ctx.rect(hist.x, hist.y, hist.w, hist.h);
    ctx.clip();
    if (counts) {
      ctx.fillStyle = rgba(color, 0.45);
      ctx.beginPath();
      ctx.moveTo(hist.x, this.yx(lo));
      for (let b = 0; b < bins; b++) {
        const d = dx(counts[offset + b] / (n * width));
        ctx.lineTo(d, this.yx(lo + b * width));
        ctx.lineTo(d, this.yx(lo + (b + 1) * width));
      }
      ctx.lineTo(hist.x, this.yx(hi));
      ctx.closePath();
      ctx.fill();
    }
    for (const c of curves) {
      ctx.strokeStyle = c.color || theme.ink;
      ctx.lineWidth = c.width || 2;
      ctx.setLineDash(c.dash || []);
      ctx.beginPath();
      for (let i = 0; i <= samples; i++) {
        const x = lo + ((hi - lo) * i) / samples;
        const px = dx(c.fn(x));
        const py = this.yx(x);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();

    ctx.strokeStyle = theme.muted;
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(hist.x + 0.5, hist.y);
    ctx.lineTo(hist.x + 0.5, hist.y + hist.h);
    ctx.lineTo(hist.x + hist.w, hist.y + hist.h + 0.5);
    ctx.stroke();
    setFont(ctx, 0.62);
    ctx.fillStyle = theme.muted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(label, hist.x + hist.w / 2, hist.y + hist.h + 1.15 * R);

    const items = [];
    if (counts) items.push({ label: particlesLabel, color: rgba(color, 0.45), swatch: true });
    for (const c of curves) {
      if (c.label) items.push({ label: c.label, color: c.color || theme.ink, dash: c.dash, width: c.width });
    }
    legend(ctx, items, hist.x + hist.w - 0.2 * R, hist.y + 0.6 * R);
  }
}

function logTicks(lo, hi) {
  const out = [];
  for (let e = Math.ceil(Math.log10(lo) - 1e-9); Math.pow(10, e) <= hi * (1 + 1e-9); e++) out.push(Math.pow(10, e));
  return out;
}
