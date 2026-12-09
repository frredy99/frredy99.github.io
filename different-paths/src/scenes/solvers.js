// Scene - Generation is numerical integration (Lecture 7; Lecture 3, slide 79).
//
// All solvers integrate the same PF-ODE with the exact score. In 1D the exact
// solution is known (a path keeps its quantile), so the error is measured
// against Psi_{T -> t_min} itself.

import { pdf, logPdf, score, cdf, quantile, flowMap, sampleMarginal } from '../core/gmm.js';
import { timeGrid, integrate, errorCurve, simulate, SOLVERS } from '../core/samplers.js';
import { w1Sorted, sortedCopy, logLogSlope } from '../core/metrics.js';
import { makeRng } from '../core/rng.js';
import { SpaceTimePanel } from '../plot/spacetime.js';
import { Plot2D } from '../plot/lineplot.js';
import { theme, remPx } from '../plot/canvas.js';
import { el, slider, choice, presetBar, renderTex, fmt } from '../ui/controls.js';

const T = 4;
const T_MIN = 1e-3;
const P = { m: 1, v0: 0.05 };
const X = 6.5;
const BINS = 160;
const N_POP = 1000;
const N_EM = 10000;
const FLOOR_REPEATS = 12;
const NFE_LIST = [4, 8, 16, 32, 64, 128, 256];
const SHOWN_QUANTILES = [0.03, 0.12, 0.27, 0.42, 0.58, 0.73, 0.88, 0.97];
const SOLVER_IDS = ['euler', 'ddim', 'dpm2'];
const GRID_IDS = ['uniform-lambda', 'uniform-t'];
const GRID_LABEL = { 'uniform-lambda': 'uniform in λ', 'uniform-t': 'uniform in t' };
const COLOR = { euler: theme.muted, ddim: theme.ode, dpm2: theme.third };

const defaults = { solver: 'dpm2', grid: 'uniform-lambda', nfe: 8, axis: 'log' };

const presets = [
  { label: 'Euler · uniform t · 8 NFE', patch: { solver: 'euler', grid: 'uniform-t', nfe: 8 } },
  { label: 'DPM-Solver-2 · uniform λ · 8 NFE', patch: { solver: 'dpm2', grid: 'uniform-lambda', nfe: 8 } },
  { label: 'DDIM · uniform t vs λ', patch: { solver: 'ddim', grid: 'uniform-t', nfe: 32 } },
];

function mount(root, ctx) {
  const state = { ...defaults, ...ctx.initial };
  if (!SOLVERS[state.solver]) state.solver = defaults.solver;
  if (!GRID_IDS.includes(state.grid)) state.grid = defaults.grid;
  if (!NFE_LIST.includes(state.nfe)) state.nfe = defaults.nfe;
  if (state.axis !== 'linear') state.axis = 'log';

  root.innerHTML = `
    <section class="scene">
      <div class="scene-head">
        <div>
          <h2>Generation is numerical integration</h2>
          <p class="claim">"Same marginals" is a statement about the continuous-time equations. A sampler only gets a
          budget of score evaluations (NFE) on a time grid. In one dimension the exact ODE solution is known — a path
          keeps its quantile, <span class="tex">\\Psi_{s\\to t}=F_t^{-1}\\!\\circ F_s</span> — so every solver's error
          can be measured against it.</p>
          <p class="ref">Lecture 7, slides 5, 13, 35, 37, 38 · Lecture 3, slide 79 · Lecture A, slide 13</p>
        </div>
        <div class="eqbox">
          <div class="eqrow"><b>Euler</b><span class="tex">x_t=x_s+\\tfrac12(s-t)\\,s_s(x_s)</span></div>
          <div class="eqrow"><b>DDIM</b><span class="tex">x_t=x_s-(\\sigma_s-\\sigma_t)\\,\\epsilon^\\star(x_s,s)</span></div>
          <div class="eqrow"><b>DPM-Solver-2</b><span class="tex">\\text{DDIM}+\\text{one midpoint in }\\lambda:\\;t_{\\rm mid}=\\sqrt{st}</span></div>
          <div class="eqnote"><span class="tex">\\sigma_t=\\sqrt t,\\;\\;\\epsilon^\\star=-\\sigma_t s_t,\\;\\;\\lambda_t=-\\tfrac12\\log t</span>
          · all grids end at <span class="tex">t_{\\min}=10^{-3}</span></div>
        </div>
      </div>
      <div class="panels">
        <div class="panel">
          <div class="panel-title"><span data-title></span><span class="stat" data-stat></span></div>
          <div class="cv"><canvas data-plot="paths"></canvas></div>
        </div>
        <div class="panel">
          <div class="panel-title"><span><b>Error vs. cost</b> · all solvers, both grids</span><span class="stat" data-slope></span></div>
          <div class="cv"><canvas data-plot="chart"></canvas></div>
        </div>
      </div>
      <div class="controls">
        <div class="row" data-row="main"></div>
        <div class="row" data-row="presets"></div>
      </div>
    </section>`;
  renderTex(root);

  const titleEl = root.querySelector('[data-title]');
  const statEl = root.querySelector('[data-stat]');
  const slopeEl = root.querySelector('[data-slope]');
  const panel = new SpaceTimePanel(root.querySelector('canvas[data-plot="paths"]'), { histFrac: 0.24 });
  const chart = new Plot2D(root.querySelector('canvas[data-plot="chart"]'));
  panel.setDensity((x, t) => logPdf(x, t, P));

  // Start points: a few fixed quantiles to display, then a population.
  const shown = SHOWN_QUANTILES.map((u) => quantile(u, T, P));
  const population = sampleMarginal(N_POP, T, P, makeRng(1, 0));
  const start = Float64Array.from([...shown, ...population]);
  const reference = Float64Array.from(start, (x) => flowMap(x, T, T_MIN, P));

  // Error curves for every solver and grid (deterministic, computed once).
  const curves = {};
  for (const solver of SOLVER_IDS) {
    for (const gridKind of GRID_IDS) {
      curves[`${solver}|${gridKind}`] = errorCurve({
        solver, gridKind, nfeList: NFE_LIST, start, reference, P, T, tEnd: T_MIN,
      });
    }
  }

  // Euler-Maruyama on the reverse SDE as a reference line: W1 to p_{t_min}.
  // A random sampler has a sampling floor, shown as a dotted line. Computed
  // after the first paint, one NFE budget per task, so the page stays live.
  const emCurves = {};
  const cdfEnd = (x) => cdf(x, T_MIN, P);
  const w1ToEnd = (values) => w1Sorted(sortedCopy(values), cdfEnd, -X, X, 6500);
  let emFloor = null;
  let destroyed = false;
  function ensureEm(gridKind) {
    if (emCurves[gridKind]) return;
    const values = (emCurves[gridKind] = []);
    const emStart = sampleMarginal(N_EM, T, P, makeRng(2, 0));
    const next = () => {
      if (destroyed) return;
      if (emFloor === null) {
        // Mean W1 of exact samples of the same size. For a bimodal target it
        // is dominated by the random imbalance between the two modes.
        let sum = 0;
        for (let r = 0; r < FLOOR_REPEATS; r++) sum += w1ToEnd(sampleMarginal(N_EM, T_MIN, P, makeRng(3, r)));
        emFloor = sum / FLOOR_REPEATS;
      }
      const nfe = NFE_LIST[values.length];
      const res = simulate({
        grid: timeGrid(gridKind, T, T_MIN, nfe), eta: 1, scoreFn: (x, t) => score(x, t, P),
        start: emStart, rng: makeRng(2, nfe), lo: -X, hi: X, bins: 8,
      });
      values.push(w1ToEnd(res.end));
      draw();
      if (values.length < NFE_LIST.length) setTimeout(next, 0);
    };
    setTimeout(next, 50);
  }

  function draw() {
    const steps = Math.max(1, Math.round(state.nfe / SOLVERS[state.solver].nfe));
    const grid = timeGrid(state.grid, T, T_MIN, steps);
    const run = integrate({ grid, solver: state.solver, start, P, nPaths: shown.length });
    const color = COLOR[state.solver];
    const R = remPx();

    // ---- left: paths against the exact flow map --------------------------
    panel.setDomain({ T, tEnd: T_MIN, X, timeAxis: state.axis });
    panel.layout();
    panel.drawBase({ timeLabel: state.axis === 'log' ? 'time t  (log scale = uniform in λ;  sampling runs →)' : 'time t  (sampling runs →)' });
    const { ctx, plot } = panel;
    ctx.save();
    ctx.strokeStyle = 'rgba(26, 26, 26, 0.28)';
    ctx.lineWidth = 1;
    for (let k = 0; k <= steps; k++) {
      const px = panel.tx(grid[k]);
      ctx.beginPath();
      ctx.moveTo(px, plot.y);
      ctx.lineTo(px, plot.y + plot.h);
      ctx.stroke();
    }
    ctx.restore();
    for (const u of SHOWN_QUANTILES) {
      panel.drawTimeCurve((t) => quantile(u, t, P), { color: theme.ink, width: 1.6, dash: [5, 4] });
    }
    panel.drawPaths({ paths: run.paths, nPaths: shown.length, grid, upTo: steps, color, alpha: 1, width: 2.2 });
    ctx.fillStyle = color;
    for (let j = 0; j < shown.length; j++) {
      for (let k = 0; k <= steps; k++) {
        ctx.beginPath();
        ctx.arc(panel.tx(grid[k]), panel.yx(run.paths[j * (steps + 1) + k]), 0.17 * R, 0, 2 * Math.PI);
        ctx.fill();
      }
    }
    const counts = new Uint32Array(BINS);
    for (let i = shown.length; i < start.length; i++) {
      const b = Math.floor(((run.end[i] + X) / (2 * X)) * BINS);
      if (b >= 0 && b < BINS) counts[b]++;
    }
    panel.drawHist({
      counts, bins: BINS, lo: -X, hi: X, n: N_POP, color: color === theme.muted ? '#5b6670' : color,
      curves: [{ fn: (x) => pdf(x, T_MIN, P), color: theme.ink, dash: [6, 4], width: 2, label: 'analytic density' }],
      label: 'density at t_min', particlesLabel: 'solver output',
    });

    const errs = curves[`${state.solver}|${state.grid}`];
    const err = errs[NFE_LIST.indexOf(state.nfe)];
    titleEl.innerHTML = `<b style="color:${color}">${SOLVERS[state.solver].label}</b> · ${GRID_LABEL[state.grid]} · `
      + `${steps} step${steps > 1 ? 's' : ''} × ${SOLVERS[state.solver].nfe} = ${state.nfe} NFE`;
    statEl.innerHTML = `dashed: exact Ψ · error ${err.toExponential(2)}`;

    // ---- right: error against NFE ----------------------------------------
    chart.layout({ x: [3.2, 330], y: [1e-5, 1.5], xLog: true, yLog: true, margin: { right: 7.4 } });
    chart.frame({
      xTicks: NFE_LIST, yTicks: [1e-5, 1e-4, 1e-3, 1e-2, 1e-1, 1],
      xLabel: 'NFE (score evaluations)', yLabel: 'mean |x̂ − Ψ(x_T)| at t_min',
      xFmt: (v) => String(v), yFmt: (v) => `1e${Math.round(Math.log10(v))}`.replace('-', '−'),
    });
    chart.clip();
    // Slope guides.
    chart.line([8, 256], [0.5, 0.5 * (8 / 256)], { color: theme.faint, width: 1.5, dash: [2, 3] });
    chart.line([8, 256], [0.5, 0.5 * (8 / 256) ** 2], { color: theme.faint, width: 1.5, dash: [2, 3] });
    for (const solver of SOLVER_IDS) {
      for (const gridKind of GRID_IDS) {
        const selected = solver === state.solver && gridKind === state.grid;
        chart.line(NFE_LIST, curves[`${solver}|${gridKind}`], {
          color: COLOR[solver], width: selected ? 3.6 : 1.8, dash: gridKind === 'uniform-t' ? [7, 5] : [],
        });
      }
    }
    const em = emCurves[state.grid];
    const emDone = em && em.length === NFE_LIST.length;
    if (em && em.length > 1) {
      chart.line(NFE_LIST.slice(0, em.length), em, { color: theme.sde, width: 1.8, dash: state.grid === 'uniform-t' ? [7, 5] : [] });
    }
    if (emFloor !== null) chart.line([3.2, 330], [emFloor, emFloor], { color: theme.sde, width: 1.2, dash: [2, 4] });
    chart.dots([state.nfe], [err], { color, radius: 0.3 * R });
    chart.unclip();
    chart.label('slope −1', 256, 0.5 * (8 / 256), { color: theme.muted, dx: 0.3 });
    chart.label('slope −2', 256, 0.5 * (8 / 256) ** 2, { color: theme.muted, dx: 0.3 });
    for (const solver of SOLVER_IDS) {
      const ys = curves[`${solver}|uniform-lambda`];
      chart.label(SOLVERS[solver].label, 256, ys[ys.length - 1], { color: COLOR[solver], dx: 0.3, weight: 600 });
    }
    if (emDone) chart.label('Euler–Maruyama (SDE)', 256, em[em.length - 1], { color: theme.sde, dx: 0.3, dy: -0.75, weight: 600 });
    chart.label('solid: uniform in λ    dashed: uniform in t', 3.6, 2.2e-5, { color: theme.muted });
    chart.label(`SDE line: W₁ to p with ${N_EM} particles; dotted: mean W₁ of exact samples`, 3.6, 5.5e-5, { color: theme.muted });

    const tail = NFE_LIST.slice(2);
    slopeEl.innerHTML = `fitted slope (NFE ≥ 16): ${fmt(logLogSlope(tail, errs.slice(2)), 2)}`;
    ensureEm(state.grid);
  }

  const solverChoice = choice({
    label: 'solver', value: state.solver,
    options: SOLVER_IDS.map((id) => ({ value: id, label: SOLVERS[id].label })),
    onChange: (v) => apply({ solver: v }),
  });
  const gridChoice = choice({
    label: 'time grid', value: state.grid,
    options: GRID_IDS.map((id) => ({ value: id, label: GRID_LABEL[id] })),
    onChange: (v) => apply({ grid: v }),
  });
  const nfeSlider = slider({
    label: 'budget (NFE)', values: NFE_LIST, value: state.nfe, format: (v) => String(v),
    onInput: (v) => apply({ nfe: v }),
  });
  const axisChoice = choice({
    label: 'time axis', value: state.axis,
    options: [{ value: 'log', label: 'log t' }, { value: 'linear', label: 'linear t' }],
    onChange: (v) => apply({ axis: v }),
  });
  root.querySelector('[data-row="main"]').append(solverChoice.el, gridChoice.el, nfeSlider.el, axisChoice.el);
  root.querySelector('[data-row="presets"]').append(
    presetBar(presets, (p) => apply(p.patch)),
    el('span', { class: 'hint', html: 'Vertical lines are the time nodes. On the log-t axis a uniform-t grid crosses most of the log-SNR range in its last step.' }),
  );

  function apply(patch) {
    Object.assign(state, patch);
    solverChoice.set(state.solver);
    gridChoice.set(state.grid);
    nfeSlider.set(state.nfe);
    axisChoice.set(state.axis);
    draw();
    ctx.onState(state);
  }

  apply({});

  return {
    get: () => ({ ...state }),
    preset: (i) => presets[i] && apply(presets[i].patch),
    resize: draw,
    onKey: () => false,
    destroy() {
      destroyed = true;
    },
  };
}

export default { id: 'solvers', tab: 'Solvers', defaults, mount };
