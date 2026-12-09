# Different Paths, Same Distributions

Interactive visualization for *Mathematical Principles of Diffusion Models* (Fall 2026).
It compares the reverse-time SDE and the probability flow ODE on a one-dimensional
Gaussian mixture whose score is known in closed form, and then shows how classifier-free
guidance breaks their agreement. No neural network is trained.

- **Website:** <https://frredy99.github.io/different-paths/>
- **Run locally:** `python3 -m http.server 8000`, then open <http://localhost:8000/>.
  The page uses ES modules, so it must be served over HTTP; opening `index.html` from disk does not work.

## 1. Topic and mathematical background

**Claim.** The marginals $p_t$ of a diffusion do not determine the process that generates them: a whole family of
samplers, from the deterministic ODE to the stochastic SDE, passes through the same $p_t$. This holds because the
drift uses the score of those marginals. Replace the score by a guided field and the samplers stop agreeing.

**Toy model.** The target is $p_0=\tfrac12\mathcal N(-m,v_0)+\tfrac12\mathcal N(m,v_0)$ and the forward
process is $dX_t=dW_t$, so

$$p_t=\tfrac12\mathcal N(-m,v_0+t)+\tfrac12\mathcal N(m,v_0+t),\qquad
s_t(x)=\partial_x\log p_t(x)=\frac{m\tanh\!\big(mx/(v_0+t)\big)-x}{v_0+t}.$$

Runs go from $T=4$ down to $0$ with the exact score.

**One marginal family, many processes** (Lecture 3, slides 62, 66, 71). For any $\eta\ge0$,

$$d\bar x=-\tfrac{1+\eta^2}{2}\,\nabla\log p_t(\bar x)\,dt+\eta\,d\bar w$$

run backward from $p_T$ has law $p_t$ at every time. $\eta=1$ is the reverse-time SDE and $\eta=0$ the
probability flow ODE. In the Fokker–Planck equation of this process the score term contributes
$-\tfrac{1+\eta^2}{2}\Delta p$ and the noise contributes $+\tfrac{\eta^2}{2}\Delta p$, which always sum to
$-\tfrac12\Delta p$; the step that turns the score term into a Laplacian is $p\,\nabla\log p=\nabla p$, so it needs the
score to be the score of $p_t$ itself. One numerical step from $t$ to $t-h$ is

$$x_{t-h}=x_t+\tfrac{1+\eta^2}{2}\,h\,s_t(x_t)+\eta\sqrt h\,z,\qquad z\sim\mathcal N(0,1),$$

which is Euler at $\eta=0$ and Euler–Maruyama at $\eta=1$ (Lecture A, slides 13, 24).

**Guidance** (Lecture 6, slides 9, 12, 14–16). Let the class $c\in\{-1,+1\}$ be the mixture component. Then
$p_t(x\mid c)=\mathcal N(cm,\,v_0+t)$, its score $s_t(x\mid c)=(cm-x)/(v_0+t)$ is exact, and the
classifier-free-guided field is

$$s^{\rm CFG}_t(x)=\omega\,s_t(x\mid c)+(1-\omega)\,s_t(x).$$

At each fixed $t$ this is the score of the tilted density

$$\tilde p_t(x)\;\propto\;p_t(x)\,p_t(c\mid x)^{\omega}\;\propto\;p_t(x)^{1-\omega}\,p_t(x\mid c)^{\omega}.$$

For $\omega=0$ and $\omega=1$ the tilted family is a true marginal path ($p_t$ and $p_t(\cdot\mid c)$). For any other
constant $\omega$ the family $\{\tilde p_t\}$ does not in general satisfy the forward Fokker–Planck equation
(slide 15), so the argument above no longer applies: "guidance specifies a score field at each time, not the
distribution that sampling ends at" (slide 16).

## 2. How to use it

The site is one page with four full-height sections: Overview, Paths, Guidance and Takeaways. Scroll, use the
navigation bar, or use the keyboard. The layout scales with the window; it is designed for desktop and projector
screens, not for phones.

| Key | Action |
|---|---|
| `←` `→` (also `↑` `↓`, PageUp / PageDown) | previous / next section |
| `1`–`9` | apply a preset of the current section |
| `Space` | play / pause |
| `,` `.` | one step back / forward |
| `R`, `Shift+R` | redraw the stepwise noise / reset it |
| `T` | light / dark theme |
| `F` | fullscreen |
| `?` | list of shortcuts |

The URL stores the section, its parameters and the theme, so reloading restores the same picture.

1. **Overview.** The claim in one paragraph and a looping figure: the same start particles carried by the ODE and by
   the SDE over the shared marginals. Each loop keeps the ODE paths and redraws the SDE noise.
2. **Paths.** Left: ODE ($\eta=0$). Right: adjustable $\eta\in[0,1]$. Both use the same start particles
   $x_T\sim p_T$. Each panel shows trajectories over a heatmap of $p_t$ and, on its right, the histogram of 8000
   particles at the current time against the analytic $p_t$, with the Kolmogorov–Smirnov (KS) distance.
   Controls: $\eta$ (with the score coefficient $(1+\eta^2)/2$), step count $N$, time, play / step,
   *Redraw noise* (same starts, new noise), *Reset seed*, and the target parameters $m$, $v_0$.
   Presets: `1` plays ODE against SDE; `2` uses only $N=8$ steps.
3. **Guidance.** Controls: guidance weight $\omega\in[0,5]$, class $c$, $\eta$, and the mode variance $v_0$, which sets
   how much the two classes overlap. The two panels show the guided ODE and the guided $\eta$-sampler over a heatmap of
   the tilted family $\tilde p_t$. The chart on the right overlays, at the current time, both particle histograms,
   the tilted density (dashed) and the conditional density (dotted), and lists their means and standard deviations.
   Presets: `1` sets $\omega=1$; `2` sets $\omega=3$.
4. **Takeaways.** What the samplers share and what they do not, with the numbers of section 4 below, the toy model
   and the references.

## 3. Implementation

Plain HTML, CSS and JavaScript (ES modules) with the Canvas API. There is no build step and no framework.
KaTeX 0.19.1 (formulas) and two typefaces, Inter (text) and Source Serif 4 (headings), are vendored under `vendor/`.

```
index.html     all text and layout: navigation, the four sections, the shortcut list
styles.css     layout, light and dark themes
src/app.js     shell: scaling, section in view, keyboard, theme, URL state
src/core/      math with no DOM dependency (unit-tested under Node)
  gmm.js       density, score, class-conditional score, CDF of the mixture
  samplers.js  time grids and the eta-family sampler
  guidance.js  CFG score and the tilted density on a grid
  rng.js       seeded sfc32 generator, Box–Muller normals
  special.js   erfc (for the CDF)
  metrics.js   KS distance
src/plot/      canvas helpers, the space-time panel, a generic 2D plot
src/scenes/    hero.js (overview figure), paths.js, guidance.js and the shared twopanel.js
src/ui/        control widgets
test/          unit tests (node --test)
tools/smoke.mjs  headless-Chrome test of every section
```

- **Page structure.** The text is static HTML; the scripts only add figures and controls. Each section is one
  viewport high and the page snaps from section to section. `app.js` sets `1rem = min(width / 92, height / 51.75)`,
  so type and spacing keep their proportions on any screen and the viewport is never smaller than 92 × 51.75 rem.
  A section's content box fills the space under the navigation bar, up to 98 × 50.5 rem, so a window that is wider or
  taller than 16:9 gives the figures more room. Spacing comes from three values in `styles.css` (`--gutter`,
  `--gap`, `--pad`).
- **Themes.** All colours are CSS custom properties. `syncTheme` in `src/plot/canvas.js` copies them into the canvas
  code, so the figures follow the light or dark theme of the page.
- **One sampler, two score fields.** `simulate` in `samplers.js` implements the step above for a given score
  function. The Paths scene passes the exact score, the Guidance scene passes $s^{\rm CFG}$; nothing else differs.
- **Randomness.** Start particles and stepwise noise use separate seeded streams. *Redraw noise* changes only the
  second, so ODE paths repeat exactly and SDE paths do not.
- **Simulation.** A parameter change re-simulates both panels on the main thread and stores per-step histograms and
  moments plus 60 displayed paths; the time slider only redraws. Paths uses 8000 particles and a grid uniform in $t$
  with $N$ steps. Guidance uses 6000 particles and 512 steps.
- **Guidance start.** Guided runs start from $\tilde p_T$, as slide 14 of Lecture 6 assumes. The tilted density is
  tabulated on a grid (trapezoid rule) and sampled by inverse CDF.
- **Unused helpers.** `src/core/` also contains functions the page does not call (the exact 1D flow map, the forward
  posterior, DDIM and DPM-Solver-2 steps, a Wasserstein distance). They belong to two earlier scenes that were
  removed from the site and are still covered by the unit tests.

### Checks

```
node --test                                         # 24 unit tests
node --experimental-websocket tools/smoke.mjs out/  # every section and preset, four window sizes, both themes
```

The unit tests relevant to the submitted site cover: the score against a finite difference of $\log p_t$; the
empirical against the analytic CDF at several times for $\eta\in\{0,1\}$, with step count and particle count varied
separately and a wrong-drift negative control; *Redraw noise* changing SDE but not ODE end points; $s^{\rm CFG}$
against a finite difference of $\log\tilde p_t$; and the guided sampler at $\omega=1$ (every $\eta$ returns
$p_0(\cdot\mid c)$) and $\omega=3$ (ODE and SDE differ from each other and from $\tilde p_0$).

## 4. Observations and interpretation

Numbers are for $m=1$, $T=4$ and come from this implementation.

1. **Same marginals, different paths.** With $v_0=0.05$ and $N=256$ both histograms sit on $p_t$ at every time: the
   KS distance at $t=0$ is 0.020 for $\eta=0$ and 0.014 for $\eta=1$, against a sampling noise of about 0.010 for
   8000 particles. ODE paths are smooth and never cross; SDE paths jitter and cross. *Redraw noise* leaves the ODE
   panel unchanged, so all randomness of the ODE sampler sits in $x_T$.
2. **The statement is about continuous time.** With only $N=8$ steps the KS distance at $t=0$ rises to 0.123
   ($\eta=0$) and 0.161 ($\eta=1$), while at $t=2$ it is still at the noise level. The error builds up near $t=0$,
   where the score changes fastest.
3. **Control: $\omega=1$.** With $v_0=0.5$ and $\omega=1$ the guided ODE ends at mean 1.008, sd 0.703 and the guided
   SDE at 1.003, 0.702; the conditional $p_0(\cdot\mid c)$ has 1.000, 0.707. The same code and step count are used
   below, so the differences there are not discretisation error.
4. **Guidance breaks the equivalence.** At $\omega=3$ the end laws differ (mean / sd): tilted $\tilde p_0$
   1.190 / 0.592, guided ODE 1.643 / 0.446, guided SDE ($\eta=1$) 1.432 / 0.561. Both samplers overshoot the tilted
   mean and the ODE is the narrower of the two. This is the statement of Lecture 6, slide 16, made visible: the score
   is exact and the step is small, so the mismatch is in the dynamics. That DDIM- and DDPM-type samplers with CFG
   produce different laws, neither of them the tilted one, is also reported in [6].

## 5. Deployment

The site is the `different-paths/` folder of the `frredy99.github.io` repository. GitHub Pages serves that
repository's `main` branch, so the folder is published at <https://frredy99.github.io/different-paths/>.
All URLs are relative, so the folder works from any path.

## References

1. T. Moon, *Mathematical Principles of Diffusion Models*, lecture notes, Fall 2026: Lecture 3 (Score SDE Framework),
   Lecture A (Ordinary and Stochastic Differential Equations), Lecture 6 (Guidance and Controllable Generation).
2. C.-H. Lai, Y. Song, D. Kim, Y. Mitsufuji, S. Ermon, *The Principles of Diffusion Models*, arXiv:2510.21890.
3. B. D. O. Anderson, "Reverse-time diffusion equation models," *Stochastic Processes and their Applications* 12(3):313–326, 1982.
4. Y. Song, J. Sohl-Dickstein, D. P. Kingma, A. Kumar, S. Ermon, B. Poole, "Score-Based Generative Modeling through Stochastic Differential Equations," ICLR 2021.
5. J. Ho, T. Salimans, "Classifier-Free Diffusion Guidance," arXiv:2207.12598, 2022 (short version at the NeurIPS 2021 Workshop on Deep Generative Models and Downstream Applications).
6. A. Bradley, P. Nakkiran, "Classifier-Free Guidance is a Predictor-Corrector," arXiv:2408.09000, 2024.

KaTeX (MIT licence) is included under `vendor/katex/`. The Inter and Source Serif 4 typefaces (both SIL Open Font
License 1.1) are under `vendor/inter/` and `vendor/source-serif/`.
