// Scene - When the paths stop agreeing: guidance (Lecture 6, slides 9, 12, 14-16).
//
// The score is replaced by the classifier-free-guided field. At each t it is
// the score of the tilted density p~_t, but for omega outside {0, 1} the
// family {p~_t} does not solve the forward Fokker-Planck equation, so members
// of the eta-family stop sharing marginals.

import { condPdf } from '../core/gmm.js';
import { cfgScore, tiltedLogDensity, tiltedGrid, interpGrid, sampleGrid } from '../core/guidance.js';
import { makeRng } from '../core/rng.js';
import { Plot2D } from '../plot/lineplot.js';
import { theme, niceTicks, rgba, remPx, setFont } from '../plot/canvas.js';
import { createTwoPanel, BINS } from './twopanel.js';
import { el, slider, button, choice, presetBar, renderTex, fmt } from '../ui/controls.js';

const T = 4;
const STEPS = 512;
const N_PARTICLES = 6000;
const M = 1;

const defaults = { omega: 3, c: 1, eta: 1, v0: 0.5, u: 1, ne: 0 };

const presets = [
  { label: 'ω = 1: everything agrees', patch: { omega: 1, eta: 1, c: 1, v0: 0.5, u: 1 } },
  { label: 'ω = 3: ODE ≠ SDE ≠ tilt', patch: { omega: 3, eta: 1, c: 1, v0: 0.5, u: 1 } },
  { label: 'ω = 3, η = 2: toward the tilt', patch: { omega: 3, eta: 2, c: 1, v0: 0.5, u: 1 } },
];

function mount(root, ctx) {
  const state = { ...defaults, ...ctx.initial };
  state.c = state.c < 0 ? -1 : 1;

  root.innerHTML = `
    <section class="scene">
      <div class="scene-head">
        <div>
          <h2>When the paths stop agreeing: guidance</h2>
          <p class="claim">Swap the score for the classifier-free-guided field (class <span class="tex">c</span> = one
          mixture component, both scores exact). At each <span class="tex">t</span> it is the score of a tilted density
          <span class="tex">\\tilde p_t</span>, but for <span class="tex">\\omega\\notin\\{0,1\\}</span> the family
          <span class="tex">\\{\\tilde p_t\\}</span> is not a marginal path. The η-family then no longer shares
          marginals: ODE and SDE end at different laws, and neither is <span class="tex">\\tilde p_0</span>.</p>
          <p class="ref">Lecture 6, slides 9, 12, 14–16 · “the mismatch persists even with exact scores and exact
          integration: it is in the dynamics, not the discretization” (slide 16)</p>
        </div>
        <div class="eqbox">
          <div class="eqrow"><b>guided score</b><span class="tex">s^{\\rm CFG}_t(x)=\\omega\\,s_t(x\\mid c)+(1-\\omega)\\,s_t(x)</span></div>
          <div class="eqrow"><b>tilted density</b><span class="tex">\\tilde p_t(x)\\;\\propto\\;p_t(x)\\,p_t(c\\mid x)^{\\omega}</span></div>
          <div class="eqnote">start <span class="tex">x_T\\sim\\tilde p_T</span> · ${STEPS} steps · same sampler
          <span class="tex">x_{t-h}=x_t+\\tfrac{1+\\eta^2}{2}h\\,s^{\\rm CFG}_t+\\eta\\sqrt h\\,z</span></div>
        </div>
      </div>
      <div class="panels three">
        <div class="panel">
          <div class="panel-title"><span><b class="ode">Guided ODE</b> · η = 0</span></div>
          <div class="cv"><canvas data-side="0"></canvas></div>
        </div>
        <div class="panel">
          <div class="panel-title"><span data-title="1"></span></div>
          <div class="cv"><canvas data-side="1"></canvas></div>
        </div>
        <div class="panel">
          <div class="panel-title"><span data-title="cmp"></span><span class="stat" data-stat="cmp"></span></div>
          <div class="cv"><canvas data-plot="cmp"></canvas></div>
        </div>
      </div>
      <div class="controls">
        <div class="row" data-row="main"></div>
        <div class="row" data-row="transport"></div>
        <div class="row" data-row="presets"></div>
      </div>
    </section>`;
  renderTex(root);

  const rightTitle = root.querySelector('[data-title="1"]');
  const cmpTitle = root.querySelector('[data-title="cmp"]');
  const cmpStat = root.querySelector('[data-stat="cmp"]');
  const cmp = new Plot2D(root.querySelector('canvas[data-plot="cmp"]'));
  let P = null;
  let xLo = 0;
  let xHi = 0;

  function drawComparison({ k, t, runs }) {
    const c = state.c;
    const R = remPx();
    const tilt = tiltedGrid(t, c, state.omega, P);
    const condMean = c * M;
    const condSd = Math.sqrt(P.v0 + t);
    // Fixed window around the guided class.
    const w0 = c > 0 ? -2.4 : -5.6;
    const w1 = c > 0 ? 5.6 : 2.4;
    const width = (xHi - xLo) / BINS;
    const density = (run, b) => run.hist[k * BINS + b] / (N_PARTICLES * width);
    let peak = 0;
    for (let i = 0; i < tilt.pdf.length; i++) peak = Math.max(peak, tilt.pdf[i]);
    peak = Math.max(peak, 1 / (condSd * Math.sqrt(2 * Math.PI)));
    for (let b = 0; b < BINS; b++) peak = Math.max(peak, density(runs[0], b), density(runs[1], b));

    cmp.layout({ x: [w0, w1], y: [0, 1.5 * peak], margin: { left: 2.6 } });
    cmp.frame({ xTicks: niceTicks(w0, w1, 8), yTicks: niceTicks(0, 1.5 * peak, 4), xLabel: 'x', yLabel: 'density' });
    const { ctx, rect } = cmp;
    cmp.clip();
    [theme.ode, theme.sde].forEach((color, side) => {
      ctx.beginPath();
      ctx.moveTo(cmp.px(xLo), cmp.py(0));
      for (let b = 0; b < BINS; b++) {
        const d = cmp.py(density(runs[side], b));
        ctx.lineTo(cmp.px(xLo + b * width), d);
        ctx.lineTo(cmp.px(xLo + (b + 1) * width), d);
      }
      ctx.lineTo(cmp.px(xHi), cmp.py(0));
      ctx.fillStyle = rgba(color, 0.22);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    });
    const xs = [];
    const tiltYs = [];
    const condYs = [];
    for (let i = 0; i <= 300; i++) {
      const x = w0 + ((w1 - w0) * i) / 300;
      xs.push(x);
      tiltYs.push(interpGrid(tilt.xs, tilt.pdf, x));
      condYs.push(condPdf(x, t, c, P));
    }
    cmp.line(xs, condYs, { color: theme.third, width: 2.2, dash: [3, 4] });
    cmp.line(xs, tiltYs, { color: theme.ink, width: 2.4, dash: [8, 5] });
    cmp.unclip();

    // Table of moments; it doubles as the legend.
    const rows = [
      ['guided ODE, η = 0', runs[0].mean[k], runs[0].sd[k], theme.ode],
      [`guided sampler, η = ${fmt(state.eta)}`, runs[1].mean[k], runs[1].sd[k], theme.sde],
      ['tilted density (dashed)', tilt.mean, tilt.sd, theme.ink],
      ['conditional p(· | c) (dotted)', condMean, condSd, theme.third],
    ];
    const right = rect.x + rect.w - 0.4 * R;
    let y = rect.y + 0.9 * R;
    setFont(ctx, 0.6);
    ctx.textBaseline = 'middle';
    ctx.fillStyle = theme.muted;
    ctx.textAlign = 'right';
    ctx.fillText('mean', right - 3.0 * R, y);
    ctx.fillText('sd', right, y);
    for (const [label, mean, sd, color] of rows) {
      y += 1.0 * R;
      setFont(ctx, 0.66, 600);
      ctx.fillStyle = color;
      ctx.textAlign = 'right';
      ctx.fillText(label, right - 6.2 * R, y);
      ctx.fillText(fmt(mean, 3), right - 3.0 * R, y);
      ctx.fillText(fmt(sd, 3), right, y);
    }

    cmpTitle.innerHTML = `<b>All four laws at t = ${t.toFixed(2)}</b>`;
    const off = runs[1].below[k] + runs[1].above[k] + runs[0].below[k] + runs[0].above[k];
    cmpStat.innerHTML = off ? `${off} particles outside the panels' x-range` : '';
  }

  const tp = createTwoPanel({
    leftCanvas: root.querySelector('canvas[data-side="0"]'),
    rightCanvas: root.querySelector('canvas[data-side="1"]'),
    histFrac: 0,
    onFrame: drawComparison,
    onTime(frac) {
      state.u = Math.round(frac * 1000) / 1000;
      ctx.onState(state);
    },
  });
  tp.setSteps(STEPS);

  function rebuildModel() {
    P = { m: M, v0: state.v0 };
    const { c, omega } = state;
    xLo = c > 0 ? -6 : -8;
    xHi = c > 0 ? 8 : 6;
    const startGrid = tiltedGrid(T, c, omega, P);
    const rng = makeRng(1, 0);
    tp.setModel({
      T,
      xLo,
      xHi,
      logDens: (x, t) => tiltedLogDensity(x, t, c, omega, P),
      scoreFn: (x, t) => cfgScore(x, t, c, omega, P),
      start: Float64Array.from({ length: N_PARTICLES }, () => sampleGrid(startGrid, rng.uniform())),
      curves: () => [],
    });
  }

  const omegaSlider = slider({
    label: 'guidance weight ω', min: 0, max: 5, step: 0.1, value: state.omega, format: (v) => fmt(v, 1),
    onInput: (v) => apply({ omega: v }),
  });
  const classChoice = choice({
    label: 'class c', value: state.c,
    options: [{ value: -1, label: 'left mode (−m)' }, { value: 1, label: 'right mode (+m)' }],
    onChange: (v) => apply({ c: v }),
  });
  const etaSlider = slider({
    label: 'stochasticity η', min: 0, max: 2, step: 0.05, value: state.eta, format: (v) => fmt(v),
    onInput: (v) => apply({ eta: v }),
  });
  const vSlider = slider({
    label: 'variance v₀ (class overlap)', min: 0.05, max: 1, step: 0.01, value: state.v0, format: (v) => fmt(v),
    onInput: (v) => apply({ v0: v }),
  });
  root.querySelector('[data-row="main"]').append(omegaSlider.el, classChoice.el, etaSlider.el, vSlider.el);
  root.querySelector('[data-row="transport"]').append(
    tp.transport,
    button({ label: 'Redraw noise', title: 'R', onClick: () => apply({ ne: state.ne + 1 }) }),
  );
  root.querySelector('[data-row="presets"]').append(
    presetBar(presets, (p) => preset(presets.indexOf(p))),
    el('span', { class: 'hint', html: 'Heatmap: the tilted family p̃<sub>t</sub>. Raising η pulls the end law toward p̃<sub>0</sub> — an observation on this toy (Langevin-like limit), not a claim from the slides.' }),
  );

  function apply(patch) {
    const before = { ...state };
    Object.assign(state, patch);
    if (!P || state.omega !== before.omega || state.c !== before.c || state.v0 !== before.v0) rebuildModel();
    tp.setEta(state.eta);
    tp.setNoise(state.ne);
    if ('u' in patch) tp.setFrac(state.u);
    omegaSlider.set(state.omega);
    classChoice.set(state.c);
    etaSlider.set(state.eta);
    vSlider.set(state.v0);
    rightTitle.innerHTML = `<b class="sde">Guided sampler</b> · η = ${fmt(state.eta)}`;
    tp.requestDraw();
    ctx.onState(state);
  }

  function preset(i) {
    if (!presets[i]) return;
    tp.pause();
    apply(presets[i].patch);
  }

  apply({ u: state.u });

  return {
    get: () => ({ ...state }),
    preset,
    resize: () => tp.draw(),
    onKey(e) {
      if (e.key === ' ') tp.toggle();
      else if (e.key === '.') tp.stepBy(1);
      else if (e.key === ',') tp.stepBy(-1);
      else if (e.key === 'r') apply({ ne: state.ne + 1 });
      else if (e.key === 'R') apply({ ne: 0 });
      else return false;
      return true;
    },
    destroy: () => tp.destroy(),
  };
}

export default { id: 'guidance', tab: 'Guidance', defaults, mount };
