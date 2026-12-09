// DOM helpers for controls. Plain elements, no framework.

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class') node.className = value;
    else if (key === 'html') node.innerHTML = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value);
  }
  for (const child of [].concat(children)) {
    if (child) node.append(child);
  }
  return node;
}

// Render every `.tex` element under root with KaTeX (the element's text is
// the TeX source; `.display` selects display style).
export function renderTex(root) {
  for (const node of root.querySelectorAll('.tex')) {
    if (node.dataset.done) continue;
    const src = node.textContent;
    window.katex.render(src, node, { displayMode: node.classList.contains('display'), throwOnError: false });
    node.dataset.done = '1';
  }
}

// Paint the part of a range input's track left of the thumb (styles.css reads --fill).
export function fillRange(input) {
  const min = Number(input.min);
  const max = Number(input.max);
  input.style.setProperty('--fill', `${(100 * (Number(input.value) - min)) / (max - min)}%`);
}

// Restart the CSS `pulse` animation on a node.
export function pulse(node) {
  node.classList.remove('pulse');
  void node.offsetWidth;
  node.classList.add('pulse');
}

// Labelled range input. `format(value)` renders the read-out. Values may be
// mapped through `values` (an array) so a slider can step through a list.
export function slider({ label, min, max, step, value, values, format = String, onInput, title }) {
  const read = el('span', { class: 'ctl-value' });
  const input = el('input', { type: 'range' });
  if (values) {
    input.min = 0;
    input.max = values.length - 1;
    input.step = 1;
  } else {
    input.min = min;
    input.max = max;
    input.step = step;
  }
  const toValue = () => (values ? values[Number(input.value)] : Number(input.value));
  const show = () => {
    read.innerHTML = format(toValue());
    fillRange(input);
  };
  const set = (v) => {
    input.value = values ? Math.max(0, values.indexOf(v)) : v;
    show();
  };
  input.addEventListener('input', () => {
    show();
    onInput(toValue());
  });
  // Release focus so the arrow keys keep switching scenes after a drag.
  input.addEventListener('pointerup', () => input.blur());
  input.addEventListener('change', () => input.blur());
  set(value);
  const node = el('label', { class: 'ctl', title: title || '' }, [el('span', { class: 'ctl-label', html: label }), input, read]);
  return { el: node, set, input };
}

export function button({ label, onClick, title, cls = '' }) {
  const node = el('button', { class: `btn ${cls}`.trim(), type: 'button', html: label, title: title || '' });
  node.addEventListener('click', () => {
    onClick();
    node.blur();
  });
  return node;
}

// Segmented choice. options: [{ value, label }].
export function choice({ label, options, value, onChange }) {
  const buttons = new Map();
  const group = el('span', { class: 'seg' });
  const set = (v) => {
    for (const [val, node] of buttons) node.classList.toggle('on', val === v);
  };
  for (const opt of options) {
    const node = el('button', { class: 'seg-btn', type: 'button', html: opt.label });
    node.addEventListener('click', () => {
      set(opt.value);
      onChange(opt.value);
      node.blur();
    });
    buttons.set(opt.value, node);
    group.append(node);
  }
  set(value);
  const node = el('span', { class: 'ctl' }, [label ? el('span', { class: 'ctl-label', html: label }) : null, group]);
  return { el: node, set };
}

// Numbered preset chips; key 1..9 triggers the matching preset.
export function presetBar(presets, onPick) {
  const bar = el('div', { class: 'presets' }, [el('span', { class: 'ctl-label', text: 'Presets' })]);
  presets.forEach((preset, i) => {
    bar.append(
      button({
        label: `<kbd>${i + 1}</kbd> ${preset.label}`,
        cls: 'preset',
        title: preset.note || '',
        onClick: () => onPick(preset, i),
      }),
    );
  });
  return bar;
}

export function fmt(value, digits = 2) {
  return Number(value).toFixed(digits).replace('-', '−');
}
