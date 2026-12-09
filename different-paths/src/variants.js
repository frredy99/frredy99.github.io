// Which scenes the site contains. One codebase, three variants:
//   V1  core + couplings + solvers + guidance
//   V2  core + couplings + guidance
//   V3  core + solvers
// Change DEFAULT_VARIANT to choose what is deployed; `?v=V2` in the URL
// overrides it for a single visit. A closing "Takeaways" scene is always added.

export const VARIANTS = {
  V1: ['paths', 'coupling', 'solvers', 'guidance'],
  V2: ['paths', 'coupling', 'guidance'],
  V3: ['paths', 'solvers'],
};

export const DEFAULT_VARIANT = 'V1';
