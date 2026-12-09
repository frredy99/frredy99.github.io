// App shell: fits the 16:9 stage, loads the scenes of the chosen variant,
// and handles tabs, keyboard navigation and URL-hash state.

import { VARIANTS, DEFAULT_VARIANT } from './variants.js';
import { el } from './ui/controls.js';

const query = new URLSearchParams(location.search);
const variant = VARIANTS[query.get('v')] ? query.get('v') : DEFAULT_VARIANT;
const sceneIds = [...VARIANTS[variant], 'summary'];
const scenes = (await Promise.all(sceneIds.map((id) => import(`./scenes/${id}.js`)))).map((m) => m.default);

const stage = document.getElementById('stage');
const container = document.getElementById('scene');
const tabs = document.getElementById('tabs');
let current = null;
let currentIndex = -1;
let hashTimer = 0;

// The whole layout is sized in rem; tie 1rem to the stage height so the page
// scales as one piece on any screen or projector.
function fitStage() {
  document.documentElement.style.fontSize = `${stage.getBoundingClientRect().height / 45}px`;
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

function writeHash(scene, state) {
  clearTimeout(hashTimer);
  hashTimer = setTimeout(() => {
    const params = new URLSearchParams();
    for (const [key, fallback] of Object.entries(scene.defaults)) {
      if (state[key] !== fallback) params.set(key, state[key]);
    }
    const tail = params.toString();
    history.replaceState(null, '', `${location.pathname}${location.search}#${scene.id}${tail ? `?${tail}` : ''}`);
  }, 200);
}

function show(index, initial = {}) {
  if (index < 0 || index >= scenes.length) return;
  if (current) current.destroy();
  const scene = scenes[index];
  currentIndex = index;
  container.innerHTML = '';
  current = scene.mount(container, {
    initial,
    scenes: sceneIds,
    onState: (state) => writeHash(scene, state),
  });
  [...tabs.children].forEach((tab, i) => tab.classList.toggle('on', i === index));
  writeHash(scene, current.get());
}

scenes.forEach((scene, i) => {
  const tab = el('button', { class: 'tab', type: 'button', text: `${i + 1} · ${scene.tab}` });
  tab.addEventListener('click', () => {
    show(i);
    tab.blur();
  });
  tabs.append(tab);
});

window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const active = document.activeElement;
  if (active && active.tagName === 'INPUT') return;
  let handled = true;
  if (e.key === 'ArrowRight' || e.key === 'PageDown') show(currentIndex + 1);
  else if (e.key === 'ArrowLeft' || e.key === 'PageUp') show(currentIndex - 1);
  else if (/^[1-9]$/.test(e.key)) current.preset(Number(e.key) - 1);
  else if (e.key === 'f') {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen();
  } else handled = current.onKey(e);
  if (handled) e.preventDefault();
}, true);

window.addEventListener('resize', () => {
  fitStage();
  if (current) current.resize();
});

fitStage();
const start = parseHash();
const startIndex = Math.max(0, scenes.findIndex((s) => s.id === start.id));
show(startIndex, scenes[startIndex].id === start.id ? coerce(scenes[startIndex].defaults, start.values) : {});
document.documentElement.dataset.ready = '1';
