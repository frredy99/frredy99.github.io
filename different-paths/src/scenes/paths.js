// Section 1 - One marginal family, many processes (Lecture 3, slides 62, 66, 71).
// The text and layout are in index.html (#paths); this module adds the figures and controls.

import { pdf, logPdf, score, cdf, sampleMarginal } from '../core/gmm.js';
import { ksHist } from '../core/metrics.js';
import { makeRng } from '../core/rng.js';
import { theme } from '../plot/canvas.js';
import { createTwoPanel, BINS } from './twopanel.js';
import { el, slider, button, presetBar, pulse, fmt } from '../ui/controls.js';

const T = 4;
const N_PARTICLES = 8000;
const STEP_CHOICES = [4, 8, 16, 32, 64, 128, 256, 512];

const defaults = { eta: 1, N: 256, m: 1, v0: 0.05, u: 1, ne: 0 };

const presets = [
  { label: 'ODE vs SDE', patch: { eta: 1, N: 256, m: 1, v0: 0.05, u: 0 }, play: true },
  { label: 'Few steps (N = 8)', patch: { eta: 1, N: 8, m: 1, v0: 0.05, u: 1 } },
];

function plotHalfRange(P) {
  return Math.ceil(2 * (P.m + 2.7 * Math.sqrt(P.v0 + T))) / 2;
}

function mount(root, ctx) {
  const state = { ...defaults, ...ctx.initial };
  if (!STEP_CHOICES.includes(state.N)) state.N = defaults.N;
  state.eta = Math.min(1, Math.max(0, state.eta));


  const stats = [root.querySelector('[data-stat="0"]'), root.querySelector('[data-stat="1"]')];
  const rightTitle = root.querySelector('[data-title="1"]');
  const rightPanel = root.querySelector('[data-panel="1"]');
  let P = null;
  let X = 0;

  const tp = createTwoPanel({
    leftCanvas: root.querySelector('canvas[data-side="0"]'),
    rightCanvas: root.querySelector('canvas[data-side="1"]'),
    onFrame({ k, t, runs }) {
      const floor = 0.87 / Math.sqrt(N_PARTICLES);
      for (let side = 0; side < 2; side++) {
        const run = runs[side];
        const ks = ksHist(run.hist, k * BINS, BINS, -X, X, N_PARTICLES, run.below[k], (x) => cdf(x, t, P));
        const off = run.below[k] + run.above[k];
        stats[side].innerHTML = `<span class="chip"><span>KS to p<sub>t</sub></span><b>${fmt(ks, 3)}</b></span>`
          + `<span class="chip">noise ≈ ${fmt(floor, 3)}</span>`
          + (off ? `<span class="chip">${off} outside plot</span>` : '');
      }
    },
    onTime(frac) {
      state.u = Math.round(frac * 1000) / 1000;
      ctx.onState(state);
    },
  });

  function rebuildModel() {
    P = { m: state.m, v0: state.v0 };
    X = plotHalfRange(P);
    tp.setModel({
      T,
      xLo: -X,
      xHi: X,
      logDens: (x, t) => logPdf(x, t, P),
      scoreFn: (x, t) => score(x, t, P),
      start: sampleMarginal(N_PARTICLES, T, P, makeRng(1, 0)),
      curves: (t) => [{ fn: (x) => pdf(x, t, P), color: theme.ink, dash: [6, 4], width: 2, label: 'analytic density' }],
    });
  }

  function titleFor(eta) {
    const name = eta === 0 ? 'probability flow ODE' : eta === 1 ? 'reverse-time SDE' : 'a member of the η-family';
    return `<b class="sde">η = ${fmt(eta)}</b> · ${name}`;
  }

  const etaSlider = slider({
    label: 'stochasticity η', min: 0, max: 1, step: 0.05, value: state.eta,
    format: (v) => `${fmt(v)} <span class="dim">· score coefficient (1+η²)/2 = ${fmt((1 + v * v) / 2)}</span>`,
    onInput: (v) => apply({ eta: v }),
  });
  const stepSlider = slider({
    label: 'steps N', values: STEP_CHOICES, value: state.N, format: (v) => String(v),
    onInput: (v) => apply({ N: v }),
  });
  const mSlider = slider({
    label: 'modes at ±m', min: 0.5, max: 2, step: 0.05, value: state.m, format: (v) => fmt(v),
    onInput: (v) => apply({ m: v }),
  });
  const vSlider = slider({
    label: 'variance v<sub>0</sub>', min: 0.01, max: 1, step: 0.01, value: state.v0, format: (v) => fmt(v),
    onInput: (v) => apply({ v0: v }),
  });
  root.querySelector('[data-row="sampler"]').append(etaSlider.el, stepSlider.el, mSlider.el, vSlider.el);
  root.querySelector('[data-row="transport"]').append(
    tp.transport,
    button({ label: 'Redraw noise <kbd>R</kbd>', title: 'R: same start particles, new stepwise noise', onClick: () => apply({ ne: state.ne + 1 }) }),
    button({ label: 'Reset seed', title: 'Shift+R: back to the original noise', onClick: () => apply({ ne: 0 }) }),
  );
  root.querySelector('[data-row="presets"]').append(
    presetBar(presets, (p) => preset(presets.indexOf(p))),
    el('span', { class: 'hint', html: 'Try <b>Redraw noise</b>: the ODE panel does not move; the SDE paths change, its histogram still sits on p<sub>t</sub>.' }),
  );

  function apply(patch) {
    const before = { ...state };
    Object.assign(state, patch);
    if (state.m !== before.m || state.v0 !== before.v0 || !P) rebuildModel();
    tp.setSteps(state.N);
    tp.setEta(state.eta);
    tp.setNoise(state.ne);
    if ('u' in patch) tp.setFrac(state.u);
    etaSlider.set(state.eta);
    stepSlider.set(state.N);
    mSlider.set(state.m);
    vSlider.set(state.v0);
    rightTitle.innerHTML = titleFor(state.eta);
    if (state.ne !== before.ne) pulse(rightPanel);
    tp.requestDraw();
    ctx.onState(state);
  }

  function preset(i) {
    const p = presets[i];
    if (!p) return;
    tp.pause();
    apply(p.patch);
    if (p.play) tp.play();
  }

  apply({ u: state.u });

  return {
    get: () => ({ ...state }),
    preset,
    resize: () => tp.draw(),
    pause: () => tp.pause(),
    onKey(e) {
      if (e.key === ' ') tp.toggle();
      else if (e.key === '.') tp.stepBy(1);
      else if (e.key === ',') tp.stepBy(-1);
      else if (e.key === 'r') apply({ ne: state.ne + 1 });
      else if (e.key === 'R') apply({ ne: 0 });
      else return false;
      return true;
    },
  };
}

export default { id: 'paths', defaults, mount };
