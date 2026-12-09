// Scene 1 - One marginal family, many processes (Lecture 3, slides 62, 66, 71).

import { pdf, logPdf, score, cdf, sampleMarginal } from '../core/gmm.js';
import { lastStepFactor } from '../core/samplers.js';
import { ksHist } from '../core/metrics.js';
import { makeRng } from '../core/rng.js';
import { theme } from '../plot/canvas.js';
import { createTwoPanel, BINS } from './twopanel.js';
import { el, slider, button, presetBar, renderTex, fmt } from '../ui/controls.js';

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

  root.innerHTML = `
    <section class="scene">
      <div class="scene-head">
        <div>
          <h2>One marginal family, many processes</h2>
          <p class="claim">Both panels start from the <b>same particles</b> <span class="tex">x_T\\sim p_T</span>
          and use the <b>exact score</b>. Their paths differ, yet at every time the two histograms follow the
          same <span class="tex">p_t</span>: the marginals do not pick out a process.</p>
          <p class="ref">Lecture 3, slides 62, 66, 71 · Lecture A, slides 13, 24</p>
        </div>
        <div class="eqbox">
          <div class="tex display">x_{t-h}=x_t+\\tfrac{1+\\eta^2}{2}\\,h\\,s_t(x_t)+\\eta\\sqrt{h}\\,z,\\qquad z\\sim\\mathcal N(0,1)</div>
          <div class="eqnote"><span class="tex">\\eta=0</span>: Euler on the probability flow ODE ·
          <span class="tex">\\eta=1</span>: Euler–Maruyama on the reverse-time SDE</div>
          <div class="eqnote"><span class="tex">p_0=\\tfrac12\\mathcal N(-m,v_0)+\\tfrac12\\mathcal N(m,v_0),\\;\\; dX_t=dW_t
          \\;\\Rightarrow\\; p_t=\\tfrac12\\mathcal N(-m,v_0{+}t)+\\tfrac12\\mathcal N(m,v_0{+}t)</span></div>
        </div>
      </div>
      <div class="panels">
        <div class="panel">
          <div class="panel-title"><span><b class="ode">Probability flow ODE</b> · η = 0</span><span class="stat" data-stat="0"></span></div>
          <div class="cv"><canvas data-side="0"></canvas></div>
        </div>
        <div class="panel">
          <div class="panel-title"><span data-title="1"></span><span class="stat" data-stat="1"></span></div>
          <div class="cv"><canvas data-side="1"></canvas></div>
        </div>
      </div>
      <div class="controls">
        <div class="row" data-row="sampler"></div>
        <div class="row" data-row="transport"></div>
        <div class="row" data-row="presets"></div>
      </div>
    </section>`;
  renderTex(root);

  const stats = [root.querySelector('[data-stat="0"]'), root.querySelector('[data-stat="1"]')];
  const rightTitle = root.querySelector('[data-title="1"]');
  let P = null;
  let X = 0;

  const tp = createTwoPanel({
    leftCanvas: root.querySelector('canvas[data-side="0"]'),
    rightCanvas: root.querySelector('canvas[data-side="1"]'),
    onFrame({ k, t, grid, runs }) {
      const floor = 0.87 / Math.sqrt(N_PARTICLES);
      for (let side = 0; side < 2; side++) {
        const run = runs[side];
        const ks = ksHist(run.hist, k * BINS, BINS, -X, X, N_PARTICLES, run.below[k], (x) => cdf(x, t, P));
        const off = run.below[k] + run.above[k];
        stats[side].innerHTML = `KS to p<sub>t</sub> = ${fmt(ks, 3)} (noise ≈ ${fmt(floor, 3)})`
          + (off ? ` · ${off} outside plot` : '');
      }
      // Coarse steps at large eta make the last Euler step overshoot the mode.
      if (lastStepFactor(grid, state.eta, P) < 0) {
        stats[1].innerHTML += ' · <span class="warn">⚠ last step overshoots</span>';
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
    label: 'stochasticity η', min: 0, max: 2, step: 0.05, value: state.eta,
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
    label: 'variance v₀', min: 0.01, max: 1, step: 0.01, value: state.v0, format: (v) => fmt(v),
    onInput: (v) => apply({ v0: v }),
  });
  root.querySelector('[data-row="sampler"]').append(etaSlider.el, stepSlider.el, mSlider.el, vSlider.el);
  root.querySelector('[data-row="transport"]').append(
    tp.transport,
    button({ label: 'Redraw noise', title: 'R — same start particles, new stepwise noise', onClick: () => apply({ ne: state.ne + 1 }) }),
    button({ label: 'Reset seed', title: 'Shift+R — back to the original noise', onClick: () => apply({ ne: 0 }) }),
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

export default { id: 'paths', tab: 'Paths', defaults, mount };
