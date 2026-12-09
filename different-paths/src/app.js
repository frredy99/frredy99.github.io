// App shell: one page of full-height sections (overview, paths, guidance,
// takeaways). It scales the layout, tracks the section in view, mounts the
// figures, and handles navigation, the keyboard, the theme and URL state.

import { renderTex } from './ui/controls.js';
import { syncTheme } from './plot/canvas.js';
import { mountHero } from './scenes/hero.js';
import paths from './scenes/paths.js';
import guidance from './scenes/guidance.js';

const SCENES = { paths, guidance };

const root = document.documentElement;
const sections = [...document.querySelectorAll('.sec')];
const ids = sections.map((section) => section.id);
const links = [...document.querySelectorAll('#links a')];
const indicator = document.querySelector('.nav-ind');
const keysDialog = document.getElementById('keys');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const mounted = new Map(); // section id -> scene instance
let hero = null;
let active = -1;
let anchor = 0; // section the page is on or scrolling to
let hashTimer = 0;

// The whole layout is sized in rem. Tie 1rem to the viewport so that it is
// always at least 92 x 51.75 rem (16:9): type and spacing keep their
// proportions on any screen. A window of another shape has rem to spare in
// one direction, which the sections use (see .stage in styles.css).
function fitStage() {
  root.style.fontSize = `${Math.min(root.clientWidth / 92, window.innerHeight / 51.75)}px`;
}

function parseHash() {
  const [id, rest = ''] = location.hash.slice(1).split('?');
  const values = {};
  for (const [key, value] of new URLSearchParams(rest)) values[key] = value;
  return { id, values };
}

// Keep only keys the scene knows, converted to the type of its default.
function coerce(defaults, values) {
  const out = {};
  for (const [key, fallback] of Object.entries(defaults)) {
    if (!(key in values)) continue;
    if (typeof fallback === 'number') {
      const n = Number(values[key]);
      if (Number.isFinite(n)) out[key] = n;
    } else {
      out[key] = values[key];
    }
  }
  return out;
}

// The hash names the section in view and that section's non-default state.
function writeHash() {
  clearTimeout(hashTimer);
  hashTimer = setTimeout(() => {
    const id = ids[active];
    const instance = mounted.get(id);
    const params = new URLSearchParams();
    if (instance) {
      const state = instance.get();
      for (const [key, fallback] of Object.entries(SCENES[id].defaults)) {
        if (state[key] !== fallback) params.set(key, state[key]);
      }
    }
    const tail = params.toString();
    const hash = active === 0 ? '' : `#${id}${tail ? `?${tail}` : ''}`;
    history.replaceState(null, '', `${location.pathname}${location.search}${hash}`);
  }, 200);
}

function moveIndicator() {
  const link = links[active];
  indicator.style.width = `${link.offsetWidth}px`;
  indicator.style.transform = `translateX(${link.offsetLeft}px)`;
}

function setActive(index) {
  if (index === active) return;
  const previous = mounted.get(ids[active]);
  if (previous) previous.pause();
  active = index;
  sections.forEach((section, i) => section.classList.toggle('active', i === index));
  links.forEach((link, i) => {
    link.classList.toggle('on', i === index);
    link.toggleAttribute('aria-current', i === index);
  });
  moveIndicator();
  if (index === 0) hero.start();
  else hero.stop();
  writeHash();
}

function onScroll() {
  const h = window.innerHeight;
  for (const section of sections) {
    if (section.classList.contains('seen')) continue;
    const rect = section.getBoundingClientRect();
    if (rect.top < 0.85 * h && rect.bottom > 0.15 * h) section.classList.add('seen');
  }
  anchor = Math.min(sections.length - 1, Math.max(0, Math.round(window.scrollY / h)));
  setActive(anchor);
}

function go(index, smooth = true) {
  const i = Math.min(sections.length - 1, Math.max(0, index));
  anchor = i;
  window.scrollTo({ top: i * window.innerHeight, behavior: smooth && !reducedMotion.matches ? 'smooth' : 'instant' });
}

function redraw() {
  for (const instance of mounted.values()) instance.resize();
  hero.draw();
}

function setTheme(name, animate = false) {
  const apply = () => {
    root.dataset.theme = name;
    syncTheme();
    if (hero) redraw();
  };
  if (animate && document.startViewTransition && !reducedMotion.matches) document.startViewTransition(apply);
  else apply();
  const query = new URLSearchParams(location.search);
  if (name === 'dark') query.set('theme', 'dark');
  else query.delete('theme');
  const search = query.toString();
  history.replaceState(null, '', `${location.pathname}${search ? `?${search}` : ''}${location.hash}`);
}

const toggleTheme = () => setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark', true);

function mountScene(id, initial = {}) {
  const stage = document.getElementById(id).querySelector('.stage');
  mounted.set(id, SCENES[id].mount(stage, {
    initial,
    onState: () => {
      if (ids[active] === id) writeHash();
    },
  }));
}

// ---- events ------------------------------------------------------------------

window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (keysDialog.open) {
    if (e.key === '?') {
      keysDialog.close();
      e.preventDefault();
    }
    return;
  }
  const focused = document.activeElement;
  if (focused && focused.tagName === 'INPUT') return;
  const here = Math.round(window.scrollY / window.innerHeight);
  const scene = mounted.get(ids[active]);
  let handled = true;
  if (['ArrowRight', 'ArrowDown', 'PageDown'].includes(e.key)) go(here + 1);
  else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) go(here - 1);
  else if (e.key === 'Home') go(0);
  else if (e.key === 'End') go(sections.length - 1);
  else if (/^[1-9]$/.test(e.key) && scene) scene.preset(Number(e.key) - 1);
  else if (e.key === 'f') {
    if (document.fullscreenElement) document.exitFullscreen();
    else root.requestFullscreen();
  } else if (e.key === 't') toggleTheme();
  else if (e.key === '?') keysDialog.showModal();
  else if (scene) handled = scene.onKey(e);
  else if (e.key === ' ') go(here + 1);
  else handled = false;
  if (handled) e.preventDefault();
}, true);

// Links to sections scroll there instead of replacing the hash (which holds state).
document.addEventListener('click', (e) => {
  const link = e.target.closest('[data-go]');
  if (!link) return;
  e.preventDefault();
  go(ids.indexOf(link.dataset.go));
  link.blur();
});

document.getElementById('theme-btn').addEventListener('click', (e) => {
  toggleTheme();
  e.currentTarget.blur();
});

document.getElementById('keys-btn').addEventListener('click', (e) => {
  keysDialog.showModal();
  e.currentTarget.blur();
});

// ---- start -------------------------------------------------------------------

history.scrollRestoration = 'manual';
fitStage();
setTheme(new URLSearchParams(location.search).get('theme') === 'dark' ? 'dark' : 'light');
renderTex(document.body);
// Canvas text uses the page font, so wait for it before the first draw.
await document.fonts.load('400 1rem Inter');

const start = parseHash();
window.scrollTo({ top: Math.max(0, ids.indexOf(start.id)) * window.innerHeight, behavior: 'instant' });
hero = mountHero(document.querySelector('canvas[data-hero]'), { animate: !reducedMotion.matches });
hero.draw();
onScroll();

// Mount the scene named in the URL first; each mount simulates on its next frame.
const order = Object.keys(SCENES).sort((a, b) => (b === start.id) - (a === start.id));
for (const id of order) {
  mountScene(id, id === start.id ? coerce(SCENES[id].defaults, start.values) : {});
  await new Promise((resolve) => { setTimeout(resolve, 60); });
}

window.addEventListener('scroll', onScroll, { passive: true });

// One wheel or trackpad gesture moves one section. A gesture starts after a
// pause in the event stream or with a jump in speed, so the decaying tail of
// a trackpad's momentum does not cause a second move.
const wheel = { at: 0, size: 0, movedAt: 0 };
window.addEventListener('wheel', (e) => {
  if (e.ctrlKey || keysDialog.open) return;
  e.preventDefault();
  const now = performance.now();
  const size = Math.abs(e.deltaY);
  const fresh = now - wheel.at > 150 || size > wheel.size + 4;
  wheel.at = now;
  wheel.size = size;
  if (!fresh || size < 2 || now - wheel.movedAt < 500) return;
  wheel.movedAt = now;
  go(anchor + Math.sign(e.deltaY));
}, { passive: false });

window.addEventListener('resize', () => {
  fitStage();
  window.scrollTo({ top: anchor * window.innerHeight, behavior: 'instant' });
  moveIndicator();
  redraw();
});

// A hash typed or pasted into the address bar: scene state is only read at
// start, so reload when the hash carries any.
window.addEventListener('hashchange', () => {
  const next = parseHash();
  if (Object.keys(next.values).length) location.reload();
  else if (ids.includes(next.id)) go(ids.indexOf(next.id), false);
});

root.dataset.ready = '1';
