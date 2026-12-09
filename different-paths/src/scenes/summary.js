// Closing scene: what the processes share and what they do not.

import { renderTex } from '../ui/controls.js';

const ROWS = {
  paths: [
    'Sample paths',
    'At η = 0 each particle follows a smooth curve fixed by its start; at η > 0 the paths jitter and cross. Both histograms follow p<sub>t</sub>, up to the error of the finite step.',
    'Lecture 3, slides 62, 66, 71',
  ],
  coupling: [
    'Couplings',
    'The ODE pairs each x<sub>T</sub> with one x<sub>0</sub>, the flow map Ψ<sub>T→0</sub>(x<sub>T</sub>). The reverse SDE pairs it with the whole forward posterior p(x<sub>0</sub> | x<sub>T</sub>). Same marginals on both axes.',
    'Lecture 9, slides 4–5, 9 · Lecture 8, slide 9',
  ],
  solvers: [
    'Discretisation error',
    'The samplers agree only as h → 0. How fast they get there depends on the solver order and on where the time grid spends its steps.',
    'Lecture 7, slides 5, 13, 35, 37, 38',
  ],
  guidance: [
    'Response to a changed score',
    'With a guided score field the η-family no longer shares marginals: ODE and SDE end at different distributions, and neither is the tilted density.',
    'Lecture 6, slides 9, 12, 14–16',
  ],
};

function mount(root, ctx) {
  const rows = ctx.scenes
    .filter((id) => ROWS[id])
    .map((id) => `<tr><th>${ROWS[id][0]}</th><td>${ROWS[id][1]}<div class="ref">${ROWS[id][2]}</div></td></tr>`)
    .join('');
  root.innerHTML = `
    <section class="scene summary">
      <h2>Different paths, same distributions</h2>
      <p class="claim big">Shared by every member of the family: the marginals
        <span class="tex">p_t</span>. With the exact score, any <span class="tex">\\eta\\ge 0</span> in
        <span class="tex">\\;d\\bar x=-\\tfrac{1+\\eta^2}{2}\\nabla\\log p_t(\\bar x)\\,dt+\\eta\\,d\\bar w\\;</span>
        passes through every <span class="tex">p_t</span>.</p>
      <p class="claim big"><b>Not shared:</b></p>
      <table class="takeaways">${rows}</table>
      <p class="ref">Toy model: <span class="tex">p_0=\\tfrac12\\mathcal N(-m,v_0)+\\tfrac12\\mathcal N(m,v_0)</span>,
        forward process <span class="tex">dX_t=dW_t</span>, exact score, no neural network.
        Course: Mathematical Principles of Diffusion Models (Fall 2026).</p>
    </section>`;
  renderTex(root);
  return { get: () => ({}), preset() {}, resize() {}, onKey: () => false, destroy() {} };
}

export default { id: 'summary', tab: 'Takeaways', defaults: {}, mount };
