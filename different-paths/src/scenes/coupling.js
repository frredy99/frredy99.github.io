// Scene - Same marginals, different couplings (Lecture 9, slides 4-5, 9;
// Lecture 8, slide 9; Lecture 3, slides 62, 70).
//
// Left: many particles launched from one start point x_T = a. The ODE sends
// them to the single point Psi_{T->0}(a); the reverse SDE spreads them over
// the forward posterior p(x_0 | x_T = a).
// Right: the joint law of (x_s, x_0) under the chosen sampler, with the exact
// flow map and the Tweedie denoiser drawn on top.

import {
  pdf, logPdf, score, flowMap, denoise, posterior, mixPdf, sampleMarginal,
} from '../core/gmm.js';
import { simulate, timeGrid } from '../core/samplers.js';
import { makeRng } from '../core/rng.js';
import { SpaceTimePanel } from '../plot/spacetime.js';
import { Plot2D } from '../plot/lineplot.js';
import { theme, niceTicks, rgba, remPx, setFont, linear } from '../plot/canvas.js';
import { el, slider, button, presetBar, renderTex, fmt } from '../ui/controls.js';

const T = 4;
const STEPS = 320;
const N_FAN = 2000;
const N_FAN_PATHS = 70;
const N_POP = 4000;
const N_SCATTER = 2500;
const BINS = 160;
const BINS_0 = 90;

const defaults = { eta: 1, a: 0.3, s: 4, m: 1, v0: 0.05, ne: 0 };

const presets = [
  { label: 'ODE: one point', patch: { eta: 0, a: 0.3, s: 4, m: 1, v0: 0.05 } },
  { label: 'SDE: the posterior', patch: { eta: 1, a: 0.3, s: 4, m: 1, v0: 0.05 } },
  { label: 'Sharp modes (v₀ = 0.01)', patch: { eta: 0, a: 0.3, s: 4, m: 1, v0: 0.01 } },
];

function mount(root, ctx) {
  const state = { ...defaults, ...ctx.initial };

  root.innerHTML = `
    <section class="scene">
      <div class="scene-head">
        <div>
          <h2>Same marginals, different couplings</h2>
          <p class="claim">Launch many particles from <b>one</b> start point <span class="tex">x_T=a</span>
          (drag the dot). The ODE sends it to a single point, the flow map
          <span class="tex">\\Psi_{T\\to0}(a)</span>. The reverse SDE spreads it over the forward posterior
          <span class="tex">p(x_0\\mid x_T=a)</span>. Averaged over <span class="tex">x_T\\sim p_T</span>, both give
          <span class="tex">p_0</span>.</p>
          <p class="ref">Lecture 9, slides 4–5, 9, 45–46 · Lecture 8, slide 9 · Lecture 3, slides 62, 70 · Lecture A, slides 10–11</p>
        </div>
        <div class="eqbox">
          <div class="eqrow"><b>flow map</b><span class="tex">\\Psi_{s\\to t}(x)=F_t^{-1}\\big(F_s(x)\\big)\\quad\\text{(1D: a path keeps its quantile)}</span></div>
          <div class="eqrow"><b>consistency fn.</b><span class="tex">f^\\star(x,s)=\\Psi_{s\\to0}(x)</span></div>
          <div class="eqrow"><b>denoiser</b><span class="tex">x^\\star(x,s)=\\mathbb E[x_0\\mid x_s=x]=x+s\\,s_s(x)</span></div>
        </div>
      </div>
      <div class="panels">
        <div class="panel">
          <div class="panel-title"><span data-title="fan"></span><span class="stat" data-stat="fan"></span></div>
          <div class="cv"><canvas data-plot="fan" style="cursor: ns-resize"></canvas></div>
        </div>
        <div class="panel">
          <div class="panel-title"><span data-title="joint"></span><span class="stat" data-stat="joint"></span></div>
          <div class="cv"><canvas data-plot="joint"></canvas></div>
        </div>
      </div>
      <div class="controls">
        <div class="row tight" data-row="main"></div>
        <div class="row" data-row="presets"></div>
      </div>
    </section>`;
  renderTex(root);

  const fanCanvas = root.querySelector('canvas[data-plot="fan"]');
  const fanTitle = root.querySelector('[data-title="fan"]');
  const fanStat = root.querySelector('[data-stat="fan"]');
  const jointTitle = root.querySelector('[data-title="joint"]');
  const jointStat = root.querySelector('[data-stat="joint"]');
  const panel = new SpaceTimePanel(fanCanvas, { histFrac: 0.27 });
  const joint = new Plot2D(root.querySelector('canvas[data-plot="joint"]'));
  // Uniform in sigma = sqrt(t): fine steps near t = 0, so the dots sit on the
  // exact map even for sharp modes and discretisation stays out of this scene.
  const grid = timeGrid('uniform-sigma', T, 0, STEPS);

  let P = null;
  let X = 0;
  let Y = 0;
  let popStart = null;
  let pop = null;
  let fan = null;
  let popKey = '';
  let fanKey = '';

  function ensureRuns() {
    const modelKey = `${state.m}|${state.v0}`;
    if (!P || `${P.m}|${P.v0}` !== modelKey) {
      P = { m: state.m, v0: state.v0 };
      X = Math.ceil(2 * (P.m + 2.7 * Math.sqrt(P.v0 + T))) / 2;
      Y = Math.ceil(4 * (P.m + 3.6 * Math.sqrt(P.v0))) / 4;
      popStart = sampleMarginal(N_POP, T, P, makeRng(1, 0));
      panel.setDomain({ T, X });
      panel.setDensity((x, t) => logPdf(x, t, P));
    }
    const scoreFn = (x, t) => score(x, t, P);
    const nextPopKey = `${modelKey}|${state.eta}|${state.ne}`;
    if (nextPopKey !== popKey) {
      pop = simulate({
        grid, eta: state.eta, scoreFn, start: popStart, rng: makeRng(7, 500 + state.ne),
        lo: -X, hi: X, bins: BINS, nSnap: N_SCATTER,
      });
      popKey = nextPopKey;
    }
    const nextFanKey = `${nextPopKey}|${state.a}`;
    if (nextFanKey !== fanKey) {
      fan = simulate({
        grid, eta: state.eta, scoreFn, start: new Float64Array(N_FAN).fill(state.a), rng: makeRng(7, 100 + state.ne),
        lo: -X, hi: X, bins: BINS, nPaths: N_FAN_PATHS,
      });
      fanKey = nextFanKey;
    }
  }

  function drawFan() {
    const color = state.eta === 0 ? theme.ode : theme.sde;
    const R = remPx();
    const end = flowMap(state.a, T, 0, P);
    const mean = denoise(state.a, T, P);
    panel.layout();
    panel.drawBase();
    panel.drawPaths({ paths: fan.paths, nPaths: N_FAN_PATHS, grid, upTo: STEPS, color, alpha: state.eta === 0 ? 0.9 : 0.4, width: 1.2 });
    // Average velocity of MeanFlow: the chord from (T, a) to (0, Psi(a)).
    panel.drawTimeCurve((t) => end + ((state.a - end) * t) / T, { color: theme.third, width: 2, dash: [2, 4] });
    // Exact PF-ODE path through the start point.
    panel.drawTimeCurve((t) => flowMap(state.a, T, t, P), { color: theme.ink, width: 2.4, dash: [7, 4] });

    const curves = [];
    if (state.eta === 1) {
      const post = posterior(state.a, T, P);
      curves.push({ fn: (x) => mixPdf(x, post), color: theme.ink, dash: [6, 4], width: 2, label: 'forward posterior' });
    }
    panel.drawHist({
      counts: fan.hist, offset: STEPS * BINS, bins: BINS, lo: -X, hi: X, n: N_FAN, color, curves,
      label: 'end points at t = 0', particlesLabel: 'end points',
    });

    const { ctx, plot, hist } = panel;
    // Markers on the histogram: flow-map end point and posterior mean.
    for (const [value, col, text] of [[end, theme.ink, 'Ψ(a)'], [mean, theme.third, 'x*(a)']]) {
      const y = panel.yx(value);
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(hist.x, y);
      ctx.lineTo(hist.x + hist.w, y);
      ctx.stroke();
      setFont(ctx, 0.62, 600);
      ctx.fillStyle = col;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(text, hist.x + hist.w - 0.2 * R, y - 0.1 * R);
    }
    // Draggable start point.
    ctx.fillStyle = theme.ink;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(plot.x, panel.yx(state.a), 0.42 * R, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();

    fanTitle.innerHTML = `<b>From one start point</b> · a = ${fmt(state.a)} · `
      + `<b style="color:${color}">η = ${fmt(state.eta)}</b>`;
    fanStat.innerHTML = `Ψ(a) = ${fmt(end, 3)} · x*(a) = ${fmt(mean, 3)} · `
      + `end points: mean ${fmt(fan.mean[STEPS], 3)}, sd ${fmt(fan.sd[STEPS], 3)}`;
  }

  // Histogram strip along the top (horizontal = true) or the right edge.
  function marginal(counts, offset, bins, lo, hi, n, densFn, horizontal, color) {
    const { ctx, rect: r } = joint;
    const R = remPx();
    const size = 2.6 * R;
    const width = (hi - lo) / bins;
    let peak = 0;
    for (let i = 0; i <= 200; i++) peak = Math.max(peak, densFn(lo + ((hi - lo) * i) / 200));
    for (let b = 0; b < bins; b++) peak = Math.max(peak, counts[offset + b] / (n * width));
    const along = horizontal ? joint.px : joint.py;
    const base = horizontal ? r.y - 0.25 * R : r.x + r.w + 0.25 * R;
    const depth = horizontal ? linear(0, peak, base, base - size) : linear(0, peak, base, base + size);
    const point = (v, d) => (horizontal ? [along(v), depth(d)] : [depth(d), along(v)]);
    ctx.fillStyle = rgba(color, 0.45);
    ctx.beginPath();
    ctx.moveTo(...point(lo, 0));
    for (let b = 0; b < bins; b++) {
      const d = counts[offset + b] / (n * width);
      ctx.lineTo(...point(lo + b * width, d));
      ctx.lineTo(...point(lo + (b + 1) * width, d));
    }
    ctx.lineTo(...point(hi, 0));
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = theme.ink;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 3]);
    ctx.beginPath();
    for (let i = 0; i <= 200; i++) {
      const v = lo + ((hi - lo) * i) / 200;
      const [px, py] = point(v, densFn(v));
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function drawJoint() {
    const color = state.eta === 0 ? theme.ode : theme.sde;
    const R = remPx();
    // Grid node closest to the requested level (the grid is decreasing).
    let k = 0;
    while (k < STEPS && Math.abs(grid[k + 1] - state.s) <= Math.abs(grid[k] - state.s)) k++;
    const s = grid[k];
    joint.layout({ x: [-X, X], y: [-Y, Y], margin: { top: 3.3, right: 3.4 } });
    joint.frame({
      xTicks: niceTicks(-X, X, 6), yTicks: niceTicks(-Y, Y, 6),
      xLabel: `state at level s = ${s.toFixed(2)}:   x_s`, yLabel: 'generated sample x₀',
    });
    const { ctx } = joint;
    joint.clip();
    ctx.fillStyle = rgba(color, 0.28);
    const stride = STEPS + 1;
    for (let j = 0; j < N_SCATTER; j++) {
      ctx.fillRect(joint.px(pop.snaps[j * stride + k]) - 1, joint.py(pop.snaps[j * stride + STEPS]) - 1, 2.2, 2.2);
    }
    const xs = [];
    const map = [];
    const den = [];
    for (let i = 0; i <= 320; i++) {
      const x = -X + (2 * X * i) / 320;
      xs.push(x);
      map.push(flowMap(x, s, 0, P));
      den.push(denoise(x, s, P));
    }
    joint.line(xs, den, { color: theme.third, width: 2.4, dash: [7, 4] });
    joint.line(xs, map, { color: theme.ink, width: 2.4 });
    if (k === 0) {
      // The slice of the joint above x_T = a is what the left panel shows.
      joint.line([state.a, state.a], [-Y, Y], { color: theme.ink, width: 1.2, dash: [2, 3] });
      joint.dots([state.a], [flowMap(state.a, T, 0, P)], { color: theme.ink, radius: 0.28 * R });
    }
    joint.unclip();
    joint.label('solid: flow map Ψ(x) to t = 0, the exact transport', -X, Y, { dx: 0.5, dy: 0.7, weight: 600 });
    joint.label('dashed: denoiser x*(x), the mean of each column', -X, Y, { dx: 0.5, dy: 1.6, weight: 600, color: theme.third });
    if (k === 0) joint.label('a', state.a, -Y, { dx: 0.25, dy: -0.6, weight: 600 });

    marginal(pop.hist, k * BINS, BINS, -X, X, N_POP, (x) => pdf(x, s, P), true, color);
    const counts0 = new Uint32Array(BINS_0);
    for (let i = 0; i < N_POP; i++) {
      const b = Math.floor(((pop.end[i] + Y) / (2 * Y)) * BINS_0);
      if (b >= 0 && b < BINS_0) counts0[b]++;
    }
    marginal(counts0, 0, BINS_0, -Y, Y, N_POP, (x) => pdf(x, 0, P), false, color);

    jointTitle.innerHTML = `<b>Coupling of (x<sub>s</sub>, x<sub>0</sub>)</b> · s = ${s.toFixed(2)} · `
      + `<b style="color:${color}">η = ${fmt(state.eta)}</b>`;
    jointStat.innerHTML = 'edge strips: marginals vs. analytic (dashed)';
  }

  function draw() {
    ensureRuns();
    drawFan();
    drawJoint();
  }

  const etaSlider = slider({
    label: 'stochasticity η', min: 0, max: 2, step: 0.05, value: state.eta, format: (v) => fmt(v),
    onInput: (v) => apply({ eta: v }),
  });
  const aSlider = slider({
    label: 'start a', min: -5, max: 5, step: 0.05, value: state.a, format: (v) => fmt(v),
    onInput: (v) => apply({ a: v }),
  });
  const sSlider = slider({
    label: 'level s', min: 0.05, max: T, step: 0.05, value: state.s, format: (v) => fmt(v),
    onInput: (v) => apply({ s: v }),
  });
  const mSlider = slider({
    label: 'modes at ±m', min: 0.5, max: 2, step: 0.05, value: state.m, format: (v) => fmt(v),
    onInput: (v) => apply({ m: v }),
  });
  const vSlider = slider({
    label: 'variance v₀', min: 0.01, max: 1, step: 0.01, value: state.v0, format: (v) => fmt(v),
    onInput: (v) => apply({ v0: v }),
  });
  root.querySelector('[data-row="main"]').append(
    etaSlider.el, aSlider.el, sSlider.el, mSlider.el, vSlider.el,
    button({ label: 'Redraw noise', title: 'R', onClick: () => apply({ ne: state.ne + 1 }) }),
  );
  root.querySelector('[data-row="presets"]').append(
    presetBar(presets, (p) => apply(p.patch)),
    el('span', { class: 'hint', html: 'Green dotted line: the chord from (T, a) to (0, Ψ(a)), whose slope is the MeanFlow average velocity.' }),
  );

  // Drag the start point on the left plot.
  let dragging = false;
  function dragTo(e) {
    const rect = fanCanvas.getBoundingClientRect();
    const value = panel.yx.inv(e.clientY - rect.top);
    const limit = X - 0.5;
    apply({ a: Math.round(Math.min(limit, Math.max(-limit, value)) * 20) / 20 });
  }
  fanCanvas.addEventListener('pointerdown', (e) => {
    dragging = true;
    fanCanvas.setPointerCapture(e.pointerId);
    dragTo(e);
  });
  fanCanvas.addEventListener('pointermove', (e) => {
    if (dragging) dragTo(e);
  });
  fanCanvas.addEventListener('pointerup', () => {
    dragging = false;
  });

  function apply(patch) {
    Object.assign(state, patch);
    etaSlider.set(state.eta);
    aSlider.set(state.a);
    sSlider.set(state.s);
    mSlider.set(state.m);
    vSlider.set(state.v0);
    draw();
    ctx.onState(state);
  }

  apply({});

  return {
    get: () => ({ ...state }),
    preset: (i) => presets[i] && apply(presets[i].patch),
    resize: draw,
    onKey(e) {
      if (e.key === 'r') apply({ ne: state.ne + 1 });
      else if (e.key === 'R') apply({ ne: 0 });
      else return false;
      return true;
    },
    destroy() {},
  };
}

export default { id: 'coupling', tab: 'Couplings', defaults, mount };
