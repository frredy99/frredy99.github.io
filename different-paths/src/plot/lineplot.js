// Generic 2D plot frame (linear or log axes) for charts and scatter plots.

import { theme, fitCanvas, linear, logarithmic, fmtTick, setFont, remPx } from './canvas.js';

export class Plot2D {
  constructor(canvas) {
    this.canvas = canvas;
  }

  // x, y: [lo, hi] domains. margin in rem: { left, right, top, bottom }.
  layout({ x, y, xLog = false, yLog = false, margin = {} }) {
    const { ctx, w, h } = fitCanvas(this.canvas);
    const R = remPx();
    const m = { left: 3.2, right: 0.6, top: 0.6, bottom: 2.3, ...margin };
    this.ctx = ctx;
    this.w = w;
    this.h = h;
    this.rect = { x: m.left * R, y: m.top * R, w: w - (m.left + m.right) * R, h: h - (m.top + m.bottom) * R };
    const r = this.rect;
    this.px = (xLog ? logarithmic : linear)(x[0], x[1], r.x, r.x + r.w);
    this.py = (yLog ? logarithmic : linear)(y[0], y[1], r.y + r.h, r.y);
    ctx.clearRect(0, 0, w, h);
    return this;
  }

  frame({ xTicks = [], yTicks = [], xLabel = '', yLabel = '', xFmt = fmtTick, yFmt = fmtTick, grid = true }) {
    const { ctx, rect: r } = this;
    const R = remPx();
    ctx.lineWidth = 1;
    setFont(ctx, 0.62);
    ctx.fillStyle = theme.muted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const v of xTicks) {
      const x = this.px(v);
      if (grid) {
        ctx.strokeStyle = theme.faint;
        ctx.beginPath();
        ctx.moveTo(x, r.y);
        ctx.lineTo(x, r.y + r.h);
        ctx.stroke();
      }
      ctx.fillText(xFmt(v), x, r.y + r.h + 0.3 * R);
    }
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const v of yTicks) {
      const y = this.py(v);
      if (grid) {
        ctx.strokeStyle = theme.faint;
        ctx.beginPath();
        ctx.moveTo(r.x, y);
        ctx.lineTo(r.x + r.w, y);
        ctx.stroke();
      }
      ctx.fillText(yFmt(v), r.x - 0.3 * R, y);
    }
    ctx.strokeStyle = theme.muted;
    ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(xLabel, r.x + r.w / 2, r.y + r.h + 1.2 * R);
    ctx.save();
    ctx.translate(0.6 * R, r.y + r.h / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textBaseline = 'middle';
    ctx.fillText(yLabel, 0, 0);
    ctx.restore();
  }

  clip() {
    const { ctx, rect: r } = this;
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();
  }

  unclip() {
    this.ctx.restore();
  }

  line(xs, ys, { color = theme.ink, width = 2, dash = [] } = {}) {
    const { ctx } = this;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < xs.length; i++) {
      const X = this.px(xs[i]);
      const Y = this.py(ys[i]);
      if (i === 0) ctx.moveTo(X, Y);
      else ctx.lineTo(X, Y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  dots(xs, ys, { color = theme.ink, radius = 3 } = {}) {
    const { ctx } = this;
    ctx.fillStyle = color;
    for (let i = 0; i < xs.length; i++) {
      ctx.beginPath();
      ctx.arc(this.px(xs[i]), this.py(ys[i]), radius, 0, 2 * Math.PI);
      ctx.fill();
    }
  }

  label(text, x, y, { color = theme.ink, align = 'left', baseline = 'middle', size = 0.62, weight = 400, dx = 0, dy = 0 } = {}) {
    const { ctx } = this;
    const R = remPx();
    setFont(ctx, size, weight);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = baseline;
    ctx.fillText(text, this.px(x) + dx * R, this.py(y) + dy * R);
  }
}
