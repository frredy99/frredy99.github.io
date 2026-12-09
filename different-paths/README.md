# Different Paths, Same Distributions

Interactive visualization for *Mathematical Principles of Diffusion Models* (Fall 2026).
It compares the reverse-time SDE and the probability flow ODE on a one-dimensional
Gaussian mixture whose score is known in closed form. No neural network is trained.

- **Website:** <https://frredy99.github.io/different-paths/>
- **Run locally:** `python3 -m http.server 8000`, then open <http://localhost:8000/>.
  The page uses ES modules, so it must be served over HTTP; opening `index.html` from disk does not work.

## 1. Topic and mathematical background

**Claim.** The marginals $p_t$ of a diffusion do not determine the process that generates them.
The site shows, one scene at a time, what processes with the same marginals do *not* share:
their paths, their couplings, their discretisation error, and their response to a modified score.

**Toy model.** The target is $p_0=\tfrac12\mathcal N(-m,v_0)+\tfrac12\mathcal N(m,v_0)$ and the forward
process is $dX_t=dW_t$, so

$$p_t=\tfrac12\mathcal N(-m,v_0+t)+\tfrac12\mathcal N(m,v_0+t),\qquad
s_t(x)=\partial_x\log p_t(x)=\frac{m\tanh\!\big(mx/(v_0+t)\big)-x}{v_0+t}.$$

In the lecture's notation $\alpha_t=1$, $\sigma_t=\sqrt t$, $\lambda_t=-\tfrac12\log t$, the noise head is
$\epsilon^\star=-\sigma_t s_t$ and the denoiser is $x^\star(x,t)=\mathbb E[x_0\mid x_t=x]=x+t\,s_t(x)$
(Tweedie; Lecture 3 slide 77, Lecture 5 slide 10). Runs go from $T=4$ down to $0$ and start from exact samples of $p_T$.

**One marginal family, many processes** (Lecture 3, slides 62, 66, 71). For any $\eta\ge0$,

$$d\bar x=-\tfrac{1+\eta^2}{2}\,\nabla\log p_t(\bar x)\,dt+\eta\,d\bar w$$

run backward from $p_T$ has law $p_t$ at every time. $\eta=1$ is the reverse-time SDE and $\eta=0$ the
probability flow ODE. One numerical step from $t$ to $t-h$ is

$$x_{t-h}=x_t+\tfrac{1+\eta^2}{2}\,h\,s_t(x_t)+\eta\sqrt h\,z,\qquad z\sim\mathcal N(0,1),$$

which is Euler at $\eta=0$ and Euler–Maruyama at $\eta=1$ (Lecture A, slides 13, 24).

**Exact flow map in one dimension.** PF-ODE paths cannot cross (Lecture A, slides 8–11) and every
time-slice has law $p_t$, so a path keeps its quantile:

$$\Psi_{s\to t}(x)=F_t^{-1}\big(F_s(x)\big),\qquad F_t(x)=\tfrac12\Phi\!\Big(\tfrac{x-m}{\sqrt{v_0+t}}\Big)+\tfrac12\Phi\!\Big(\tfrac{x+m}{\sqrt{v_0+t}}\Big).$$

This gives the consistency function $f^\star(x,s)=\Psi_{s\to0}(x)$ of Lecture 9 (slides 4–5) in closed form and
an exact reference for every ODE solver. The identity is specific to one dimension.

**Forward posterior.** $p(x_0\mid x_t=a)$ is again a two-component mixture with weights
$w_\pm\propto\exp\!\big(-(a\mp m)^2/2(v_0+t)\big)$, means $\pm m+\tfrac{v_0}{v_0+t}(a\mp m)$ and variance $\tfrac{v_0t}{v_0+t}$.
The reverse-time SDE is the time reversal of the forward process (Anderson's theorem, Lecture 3 slide 62),
so started from one point $a$ it must end with this law.

**Solvers** (Lecture 7). With $s>t$: plain Euler $x_t=x_s+\tfrac12(s-t)s_s(x_s)$;
DDIM $=$ exponential Euler $=$ DPM-Solver-1, $x_t=x_s-(\sigma_s-\sigma_t)\epsilon^\star(x_s,s)$ (slides 13, 35);
DPM-Solver-2 with $\gamma=\tfrac12$, whose midpoint in $\lambda$ is $t_{\rm mid}=\sqrt{st}$ (slide 37).
Time grids are uniform in $t$ or uniform in $\lambda$ (slide 38).

**Guidance** (Lecture 6, slides 9, 12, 14–16). The class $c$ is a mixture component, so
$s_t(x\mid c)=(cm-x)/(v_0+t)$ is exact and

$$s^{\rm CFG}_t(x)=\omega\,s_t(x\mid c)+(1-\omega)\,s_t(x)$$

is, at each fixed $t$, the score of the tilted density $\tilde p_t(x)\propto p_t(x)\,p_t(c\mid x)^\omega$.
For $\omega\notin\{0,1\}$ the family $\{\tilde p_t\}$ does not satisfy the forward Fokker–Planck equation (slide 15).

## 2. How to use it

The page is one 16:9 stage with a scene per tab.

| Key | Action |
|---|---|
| `←` `→` (or PageUp / PageDown) | previous / next scene |
| `1`–`9` | apply a preset of the current scene |
| `Space` | play / pause |
| `,` `.` | one step back / forward |
| `R`, `Shift+R` | redraw the stepwise noise / reset it |
| `F` | fullscreen |

The URL hash stores the scene and its parameters, so reloading restores the same picture.

1. **Paths.** Left: ODE ($\eta=0$). Right: adjustable $\eta\in[0,2]$. Both use the same start particles.
   Each panel shows trajectories over a heatmap of $p_t$ and, on its right, the histogram of 8000 particles at the
   current time against the analytic $p_t$, with the KS distance. Controls: $\eta$, step count $N$, time, play / step,
   *Redraw noise* (same starts, new noise), *Reset seed*, and the target parameters $m$, $v_0$.
2. **Couplings.** Left: drag the start point $a$; 2000 particles leave from it. The dashed curve is the exact
   path $t\mapsto\Psi_{T\to t}(a)$, the histogram shows the end points, and at $\eta=1$ the forward posterior is overlaid.
   Right: scatter of $(x_s,x_0)$ for the whole population with the flow map $\Psi_{s\to0}$ and the denoiser $x^\star(\cdot,s)$;
   the strips on the edges are the two marginals.
3. **Solvers.** Choose a solver, a time grid and an NFE budget. Left: numerical paths (dots are the grid nodes)
   against the exact flow-map curves (dashed) and the output histogram. Right: error against NFE for every
   solver and grid on log–log axes.
4. **Guidance.** Guidance weight $\omega$, class $c$, and $\eta$. The two panels show the guided ODE and the guided
   $\eta$-sampler over a heatmap of the tilted family; the chart on the right overlays both histograms, the tilted
   density and the conditional density, with their means and standard deviations.
5. **Takeaways.** One summary screen.

## 3. Implementation

Plain HTML, CSS and JavaScript (ES modules) with the Canvas API. There is no build step and no framework.
KaTeX 0.19.1 is vendored under `vendor/katex/` for the formulas.

```
index.html, styles.css
src/core/      math with no DOM dependency (unit-tested under Node)
  special.js   erfc with relative accuracy (series for x < 2, continued fraction beyond)
  rng.js       seeded sfc32 generator, Box–Muller normals
  gmm.js       density, score, CDF, quantile, flow map, denoiser, forward posterior
  samplers.js  time grids, the eta-family sampler, Euler / DDIM / DPM-Solver-2
  guidance.js  CFG score and the tilted density on a grid
  metrics.js   KS and W1 distances, log–log slope
src/plot/      canvas helpers, the space-time panel, a generic 2D plot
src/scenes/    one module per scene (+ the shared two-panel component)
src/variants.js  which scenes the site contains
test/          unit tests (node --test)
tools/smoke.mjs  headless-Chrome test of every scene
```

- **Flow map.** A direct $F_t^{-1}(F_s(x))$ loses all precision between well-separated modes (where $F\approx\tfrac12$)
  and in the tails (where $F$ rounds to 1). `flowMap` folds to $x\ge0$ by symmetry and matches either the central mass
  $P(0<X<x)$ or the survival $P(X>x)$, whichever is smaller, by bisection. Both are computed from `erfc`, which is why
  `erfc` needs relative accuracy. The result agrees with a fine RK4 integration of the ODE to $10^{-8}$ (see tests).
- **Randomness.** Start particles and stepwise noise use separate seeded streams. *Redraw noise* changes only the
  second, so ODE paths repeat exactly and SDE paths do not.
- **Simulation.** A parameter change re-simulates on the main thread (8000 particles, up to 512 steps) and stores
  per-step histograms and moments plus 60 displayed paths; the time slider only redraws.
- **Scene-specific choices.** *Paths* uses a grid uniform in $t$ down to $t=0$. *Couplings* uses a grid uniform in
  $\sigma=\sqrt t$ (320 steps) so that discretisation error stays out of that scene. *Solvers* ends every grid at
  $t_{\min}=10^{-3}$ and compares with $\Psi_{T\to t_{\min}}$, because a grid uniform in $\lambda$ cannot reach $t=0$
  (Lecture 7, slide 5). *Guidance* uses 512 steps and starts from $\tilde p_T$, sampled by inverse CDF on a grid.
- **Variants.** `src/variants.js` lists the scenes: `V1` = paths, couplings, solvers, guidance; `V2` = paths,
  couplings, guidance; `V3` = paths, solvers. `DEFAULT_VARIANT` selects the deployed one and `?v=V2` overrides it.

### Checks

```
node --test                                         # 25 unit tests
node --experimental-websocket tools/smoke.mjs out/  # every scene and preset in headless Chrome
```

The unit tests cover: `erfc` against reference values; the score against a finite difference of $\log p_t$;
CDF ↔ quantile; the flow map against RK4, including the two failure regions above; empirical against analytic
CDF at several times for $\eta\in\{0,1\}$, with step count and particle count varied separately and a wrong-drift
negative control; SDE end points from one start against the forward posterior; solver orders; and the guided
sampler at $\omega=1$ and $\omega=3$.

## 4. Observations and interpretation

Numbers are for $m=1$, $T=4$ and the stated settings; they come from this implementation.

1. **Same marginals, different paths.** With $N=256$ both histograms sit on $p_t$ at every time
   (KS at $t=0$: 0.020 for $\eta=0$, 0.014 for $\eta=1$; sampling noise for 8000 particles is about 0.010).
   ODE paths are smooth and never cross; SDE paths jitter and cross. *Redraw noise* leaves the ODE panel unchanged.
   The randomness of the ODE sampler sits entirely in $x_T$.
2. **Same marginals, different couplings.** From one start $a=0.3$ ($v_0=0.05$) the ODE ends at the single point
   $\Psi_{T\to0}(a)=0.719$, while the SDE end points follow the forward posterior, split between both modes, with mean
   $x^\star(a,T)=0.077$. In the $(x_T,x_0)$ plane the ODE population lies on the curve $\Psi_{T\to0}$ and the SDE
   population fills a two-blob cloud; the marginals on both axes coincide. The denoiser is the mean of each column of
   that cloud, so using it as a one-step generator collapses samples toward the middle, while the flow map transports
   $p_T$ to $p_0$ exactly. This is why consistency and flow-map models learn $\Psi$ and not $x^\star$ (Lecture 9, slide 9).
   As $v_0\to0$ the map becomes nearly discontinuous at $x_T=0$.
3. **Discretisation separates the samplers.** With few steps ($N=8$) both histograms leave $p_t$. On the grid uniform
   in $\lambda$ the error decays with slope about $-1$ for Euler and DDIM and about $-2$ for DPM-Solver-2
   (fitted $-1.93$). At 8 NFE the mean path error is 0.22 for Euler on the uniform-$t$ grid and 0.024 for
   DPM-Solver-2 on the uniform-$\lambda$ grid. The grid matters as much as the solver: on the uniform-$t$ grid DDIM
   decays with a fitted slope of only $-0.60$ and falls behind plain Euler from about 64 NFE on, and DPM-Solver-2 drops
   to first order ($-1.01$). A uniform-$t$ grid puts almost all nodes at large $t$, and its last step alone crosses most
   of the log-SNR range (visible on the log-$t$ axis), which is the likely cause.
4. **Guidance breaks the equivalence.** At $\omega=1$ every $\eta$ returns $p_0(\cdot\mid c)$ (mean 1.00, sd 0.70 for
   $v_0=0.5$). At $\omega=3$ the end laws differ (mean / sd): tilted $\tilde p_0$ 1.190 / 0.592, guided ODE 1.643 / 0.446,
   guided SDE ($\eta=1$) 1.432 / 0.561. The score is exact and the step is small, so this is the statement of
   Lecture 6, slide 16: the mismatch is in the dynamics, not the discretisation.
5. **An observation beyond the slides.** Raising $\eta$ moves the guided end law toward the tilted density
   ($\eta=2$: 1.275 / 0.590). A plausible reading is that for large $\eta$ the sampler behaves like Langevin dynamics
   whose stationary law at level $t$ is $\tilde p_t$. This was only checked numerically on this toy; it is consistent with
   the predictor–corrector view of CFG in [7].

## 5. Deployment

The site is the `different-paths/` folder of the `frredy99.github.io` repository. GitHub Pages serves that
repository's `main` branch, so the folder is published at <https://frredy99.github.io/different-paths/>.
All URLs are relative, so the folder works from any path.

## References

1. T. Moon, *Mathematical Principles of Diffusion Models*, lecture notes, Fall 2026: Lecture 3 (Score SDE Framework),
   Lecture A (Ordinary and Stochastic Differential Equations), Lecture 5 (A Unified and Systematic Lens),
   Lecture 6 (Guidance and Controllable Generation), Lecture 7 (Sophisticated Solvers for Fast Sampling),
   Lecture 8 (Distillation-Based Methods), Lecture 9 (Learning Fast Generators from Scratch).
2. C.-H. Lai, Y. Song, D. Kim, Y. Mitsufuji, S. Ermon, *The Principles of Diffusion Models*, arXiv:2510.21890.
3. B. D. O. Anderson, "Reverse-time diffusion equation models," *Stochastic Processes and their Applications* 12(3):313–326, 1982.
4. Y. Song, J. Sohl-Dickstein, D. P. Kingma, A. Kumar, S. Ermon, B. Poole, "Score-Based Generative Modeling through Stochastic Differential Equations," ICLR 2021.
5. C. Lu, Y. Zhou, F. Bao, J. Chen, C. Li, J. Zhu, "DPM-Solver: A Fast ODE Solver for Diffusion Probabilistic Model Sampling in Around 10 Steps," NeurIPS 2022.
6. J. Ho, T. Salimans, "Classifier-Free Diffusion Guidance," arXiv:2207.12598, 2022 (short version at the NeurIPS 2021 Workshop on Deep Generative Models and Downstream Applications).
7. A. Bradley, P. Nakkiran, "Classifier-Free Guidance is a Predictor-Corrector," arXiv:2408.09000, 2024.
8. Y. Song, P. Dhariwal, M. Chen, I. Sutskever, "Consistency Models," ICML 2023.
9. Z. Geng, M. Deng, X. Bai, J. Z. Kolter, K. He, "Mean Flows for One-step Generative Modeling," NeurIPS 2025.

KaTeX (MIT licence) is included under `vendor/katex/`.
