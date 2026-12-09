// Two synchronized space-time panels fed by the same start particles:
// left = eta 0 (deterministic reference), right = adjustable eta.
// Used by the "paths" scene (exact score) and the "guidance" scene (CFG score).

import { SpaceTimePanel } from '../plot/spacetime.js';
import { theme } from '../plot/canvas.js';
import { simulate, timeGrid } from '../core/samplers.js';
import { makeRng } from '../core/rng.js';
import { el, button, fillRange } from '../ui/controls.js';

const PLAY_SECONDS = 4;
export const BINS = 160;
export const N_PATHS = 60;
const N_HIGHLIGHT = 3;

export function createTwoPanel({ leftCanvas, rightCanvas, onFrame, onTime, histFrac = 0.27 }) {
  const panels = [new SpaceTimePanel(leftCanvas, { histFrac }), new SpaceTimePanel(rightCanvas, { histFrac })];
  const runs = [null, null];
  const dirty = [true, true];
  let model = null; // { T, xLo, xHi, logDens, scoreFn, start, curves(t) }
  let pending = false;
  let steps = 256;
  let eta = 1;
  let noiseSeed = 0;
  let seed = 1;
  let grid = null;
  let frac = 0; // progress through the run: 0 at t = T, 1 at t = 0
  let playing = false;
  let raf = 0;
  let last = 0;

  // ---- transport controls ---------------------------------------------------
  const PLAY = '<span class="ico ico-play"></span>Play <kbd>Space</kbd>';
  const PAUSE = '<span class="ico ico-pause"></span>Pause <kbd>Space</kbd>';
  const playBtn = button({ label: PLAY, cls: 'wide', title: 'Space', onClick: () => (playing ? pause() : play()) });
  const stepBtn = button({ label: 'Step <kbd>.</kbd>', title: '. (period) forward, , (comma) back', onClick: () => stepBy(1) });
  const timeInput = el('input', { type: 'range', min: 0, max: 1000, step: 1, class: 'time' });
  const timeRead = el('span', { class: 'ctl-value time-read' });
  timeInput.addEventListener('input', () => {
    pause();
    frac = Number(timeInput.value) / 1000;
    draw();
  });
  timeInput.addEventListener('pointerup', () => timeInput.blur());
  const transport = el('div', { class: 'transport' }, [
    playBtn, stepBtn, el('label', { class: 'ctl grow' }, [el('span', { class: 'ctl-label', text: 'time' }), timeInput, timeRead]),
  ]);

  function index() {
    return Math.min(steps, Math.max(0, Math.round(frac * steps)));
  }

  function ensureRuns() {
    if (!model) return;
    if (!grid || grid.length !== steps + 1 || grid[0] !== model.T) grid = timeGrid('uniform-t', model.T, 0, steps);
    const common = {
      grid, scoreFn: model.scoreFn, start: model.start, lo: model.xLo, hi: model.xHi, bins: BINS, nPaths: N_PATHS,
    };
    if (dirty[0]) {
      runs[0] = simulate({ ...common, eta: 0, rng: makeRng(seed, 1000) });
      dirty[0] = false;
    }
    if (dirty[1]) {
      runs[1] = simulate({ ...common, eta, rng: makeRng(seed, 1000 + noiseSeed) });
      dirty[1] = false;
    }
  }

  function draw() {
    if (!model) return;
    ensureRuns();
    const k = index();
    const t = grid[k];
    const curves = histFrac > 0 ? model.curves(t) : [];
    const colors = [theme.ode, theme.sde]; // read per draw: the theme can change
    for (let side = 0; side < 2; side++) {
      const panel = panels[side].layout();
      panel.drawBase();
      panel.drawPaths({ paths: runs[side].paths, nPaths: N_PATHS, grid, upTo: k, color: colors[side] });
      // The same three start particles are emphasised in both panels.
      panel.drawPaths({ paths: runs[side].paths, nPaths: N_HIGHLIGHT, grid, upTo: k, color: theme.ink, alpha: 0.9, width: 1.8 });
      panel.drawCursor(t);
      if (histFrac > 0) {
        panel.drawHist({
          counts: runs[side].hist, offset: k * BINS, bins: BINS, lo: model.xLo, hi: model.xHi, n: model.start.length,
          color: colors[side], curves, label: `density at t = ${t.toFixed(2)}`,
        });
      }
    }
    timeInput.value = Math.round(frac * 1000);
    fillRange(timeInput);
    timeRead.textContent = `t = ${t.toFixed(2)}`;
    if (onFrame) onFrame({ k, t, grid, runs, steps });
  }

  // Coalesce bursts of slider events into one simulation + draw per frame.
  function requestDraw() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      draw();
    });
  }

  function tick(now) {
    if (!playing) return;
    // The frame timestamp can be slightly earlier than the time play() read.
    const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
    last = now;
    frac = Math.min(1, frac + dt / PLAY_SECONDS);
    draw();
    if (frac >= 1) {
      pause();
      return;
    }
    raf = requestAnimationFrame(tick);
  }

  function play() {
    if (playing) return;
    if (frac >= 1) frac = 0;
    playing = true;
    playBtn.innerHTML = PAUSE;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }

  function pause() {
    if (playing) {
      playing = false;
      cancelAnimationFrame(raf);
      playBtn.innerHTML = PLAY;
    }
    if (onTime) onTime(frac);
  }

  function stepBy(delta) {
    pause();
    frac = Math.min(1, Math.max(0, (index() + delta) / steps));
    draw();
    if (onTime) onTime(frac);
  }

  return {
    transport,
    // Replace the model (target, score field, start particles): both runs redo.
    setModel(next) {
      model = next;
      for (const panel of panels) {
        panel.setDomain({ T: next.T, xLo: next.xLo, xHi: next.xHi });
        panel.setDensity(next.logDens);
      }
      dirty[0] = dirty[1] = true;
    },
    setSteps(value) {
      if (value === steps) return;
      steps = value;
      grid = null;
      dirty[0] = dirty[1] = true;
    },
    setEta(value) {
      if (value === eta) return;
      eta = value;
      dirty[1] = true;
    },
    setNoise(value, nextSeed = seed) {
      if (value === noiseSeed && nextSeed === seed) return;
      noiseSeed = value;
      seed = nextSeed;
      dirty[1] = true;
    },
    setFrac(value) {
      frac = Math.min(1, Math.max(0, value));
    },
    draw,
    requestDraw,
    play,
    pause,
    toggle: () => (playing ? pause() : play()),
    stepBy,
  };
}
