// Plain math without drawing. All functions ignore NaN and infinite values.

function finite(values: ArrayLike<number>): Float64Array {
  const out = new Float64Array(values.length)
  let n = 0
  for (let i = 0; i < values.length; i++) if (isFinite(values[i])) out[n++] = values[i]
  return out.subarray(0, n)
}

/** Quantile of sorted values, 0 ≤ p ≤ 1, interpolated linearly (as numpy and Excel's QUARTILE.INC do) */
export function quantile(sorted: ArrayLike<number>, p: number): number {
  const n = sorted.length
  if (n === 0) return NaN
  const k = Math.max(0, Math.min(1, p)) * (n - 1)
  const i = Math.floor(k)
  const a = sorted[i]
  return i + 1 < n ? a + (sorted[i + 1] - a) * (k - i) : a
}

export interface Statistics {
  count: number
  min: number
  max: number
  sum: number
  mean: number
  median: number
  q1: number
  q3: number
  /** Sample variance (divided by n − 1); 0 for a single value */
  variance: number
  stdDev: number
  /** Standard error of the mean */
  stdErr: number
}

function describeSorted(s: Float64Array): Statistics {
  const n = s.length
  let sum = 0
  for (let i = 0; i < n; i++) sum += s[i]
  const mean = n ? sum / n : NaN
  let sq = 0
  for (let i = 0; i < n; i++) sq += (s[i] - mean) ** 2
  const variance = n > 1 ? sq / (n - 1) : n ? 0 : NaN
  const stdDev = Math.sqrt(variance)
  return {
    count: n, sum, mean, variance, stdDev,
    stdErr: stdDev / Math.sqrt(n),
    min: n ? s[0] : NaN, max: n ? s[n - 1] : NaN,
    median: quantile(s, 0.5), q1: quantile(s, 0.25), q3: quantile(s, 0.75),
  }
}

/** Descriptive statistics */
export function describe(values: ArrayLike<number>): Statistics {
  return describeSorted(finite(values).sort())
}

export interface BoxStats {
  q1: number
  median: number
  q3: number
  whiskerLow: number
  whiskerHigh: number
  mean?: number
  outliers?: ArrayLike<number>
}

/**
 * Values of a box plot. The whiskers reach the outermost values within `whisker` × (q3 − q1) of the box
 * (default 1.5, Tukey); what lies beyond is an outlier. 'range' = whiskers at min and max, no outliers.
 */
export function boxStats(values: ArrayLike<number>, whisker: number | 'range' = 1.5): BoxStats {
  const s = finite(values).sort()
  const { q1, median, q3, mean, min, max } = describeSorted(s)
  if (whisker === 'range' || s.length === 0) return { q1, median, q3, mean, whiskerLow: min, whiskerHigh: max, outliers: [] }
  const reach = (q3 - q1) * whisker
  let a = 0, b = s.length - 1
  while (s[a] < q1 - reach) a++
  while (s[b] > q3 + reach) b--
  return {
    q1, median, q3, mean,
    // quartiles are interpolated, so the outermost value left can lie inside the box
    whiskerLow: Math.min(s[a], q1), whiskerHigh: Math.max(s[b], q3),
    outliers: [...s.subarray(0, a), ...s.subarray(b + 1)],
  }
}

/** Density of the normal distribution */
export function normalPdf(x: number, mean = 0, stdDev = 1): number {
  return Math.exp(-0.5 * ((x - mean) / stdDev) ** 2) / (stdDev * Math.sqrt(2 * Math.PI))
}

export interface LinearFit {
  slope: number
  /** y at x = 0 */
  offset: number
  /** 1 = all points on the line */
  rSquared: number
  /** y on the line */
  predict(x: number): number
  /** e.g. "y = 2.13x + 0.5" */
  formula(digits?: number): string
}

/** Least-squares line through the points. Pairs with a NaN are ignored; at least 2 different x are needed. */
export function linearRegression(xs: ArrayLike<number>, ys: ArrayLike<number>): LinearFit {
  if (xs.length !== ys.length) throw new Error('xs and ys must have the same length')
  let n = 0, mx = 0, my = 0, sxx = 0, sxy = 0, syy = 0
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i], y = ys[i]
    if (!isFinite(x) || !isFinite(y)) continue
    // running means keep the precision for x far from 0 (timestamps)
    n++
    const dx = x - mx, dy = y - my
    mx += dx / n
    my += dy / n
    sxx += dx * (x - mx)
    sxy += dx * (y - my)
    syy += dy * (y - my)
  }
  const slope = sxx > 0 ? sxy / sxx : NaN
  const offset = my - slope * mx
  const rSquared = syy > 0 ? (sxy * sxy) / (sxx * syy) : sxx > 0 ? 1 : NaN
  return {
    slope, offset, rSquared,
    predict: (x) => my + slope * (x - mx),
    formula: (digits = 3) => {
      const f = (v: number) => String(+v.toPrecision(digits))
      return `y = ${f(slope)}x ${offset < 0 ? '−' : '+'} ${f(Math.abs(offset))}`
    },
  }
}

// ---- kernel density estimation ----

export type Kernel = 'gaussian' | 'epanechnikov' | 'uniform' | 'triangular' | 'quartic' | 'triweight' | 'cosine'

const SQRT_2PI = Math.sqrt(2 * Math.PI)
/** Kernels of area 1. All but the Gaussian end at |u| = 1. */
const KERNELS: Record<Kernel, (u: number) => number> = {
  gaussian: (u) => Math.exp(-0.5 * u * u) / SQRT_2PI,
  epanechnikov: (u) => (Math.abs(u) < 1 ? 0.75 * (1 - u * u) : 0),
  uniform: (u) => (Math.abs(u) <= 1 ? 0.5 : 0),
  triangular: (u) => Math.max(0, 1 - Math.abs(u)),
  quartic: (u) => (Math.abs(u) < 1 ? (15 / 16) * (1 - u * u) ** 2 : 0),
  triweight: (u) => (Math.abs(u) < 1 ? (35 / 32) * (1 - u * u) ** 3 : 0),
  cosine: (u) => (Math.abs(u) < 1 ? (Math.PI / 4) * Math.cos((Math.PI / 2) * u) : 0),
}
/**
 * Bandwidth relative to the Gaussian one for the same smoothness (ratio of canonical bandwidths),
 * so that switching the kernel does not make the automatic bandwidth look wrong.
 */
const KERNEL_WIDTH: Record<Kernel, number> = {
  gaussian: 1, epanechnikov: 2.214, uniform: 1.74, triangular: 2.432, quartic: 2.623, triweight: 2.978, cosine: 2.288,
}

export interface KdeOptions {
  /** Default 'gaussian' */
  kernel?: Kernel
  /**
   * Width of the kernel in data units (standard deviation of the Gaussian, half width of the others),
   * or a rule that chooses it. Default 'silverman'.
   */
  bandwidth?: number | 'silverman' | 'scott'
  /** Number of points of the curve (default 256) */
  points?: number
  /** Where to evaluate; default: the data plus the reach of the kernel */
  range?: [number, number]
}

export interface Density {
  xs: Float64Array
  /** The area under the curve is 1 */
  ys: Float64Array
  bandwidth: number
}

/** Above this many values, they are counted in fine bins first */
const KDE_EXACT = 5000

/** Kernel density estimate: a smooth version of a histogram */
export function kernelDensity(values: ArrayLike<number>, opts: KdeOptions = {}): Density {
  const s = finite(values).sort()
  const n = s.length
  if (n === 0) return { xs: new Float64Array(0), ys: new Float64Array(0), bandwidth: NaN }
  const name = opts.kernel ?? 'gaussian'
  const kernel = KERNELS[name]
  const st = describeSorted(s)
  let h = typeof opts.bandwidth === 'number' ? opts.bandwidth : NaN
  if (!(h > 0)) {
    const iqr = (st.q3 - st.q1) / 1.34
    const spread = opts.bandwidth === 'scott' ? st.stdDev : Math.min(st.stdDev, iqr > 0 ? iqr : Infinity)
    h = (opts.bandwidth === 'scott' ? 1.059 : 0.9) * spread * n ** -0.2 * KERNEL_WIDTH[name]
    if (!(h > 0)) h = Math.abs(st.mean) * 0.01 || 1 // all values are the same
  }
  const reach = name === 'gaussian' ? 4 * h : h
  const [x0, x1] = opts.range ?? [st.min - reach, st.max + reach]

  // many values: replace them by bins much narrower than the kernel, each value split between its 2 neighbors
  let pos = s, weight: Float64Array | null = null
  const bins = Math.ceil(((st.max - st.min) / h) * 25) + 2
  if (st.max === st.min) {
    pos = s.subarray(0, 1)
    weight = Float64Array.of(n)
  } else if (n > KDE_EXACT && bins < n) {
    const w = (st.max - st.min) / (bins - 1)
    pos = new Float64Array(bins)
    weight = new Float64Array(bins)
    for (let i = 0; i < bins; i++) pos[i] = st.min + i * w
    for (let i = 0; i < n; i++) {
      const k = (s[i] - st.min) / w
      const j = Math.min(bins - 2, Math.floor(k))
      weight[j] += 1 - (k - j)
      weight[j + 1] += k - j
    }
  }

  const m = Math.max(2, Math.floor(opts.points ?? 256))
  const xs = new Float64Array(m), ys = new Float64Array(m)
  let from = 0
  for (let i = 0; i < m; i++) {
    const x = x0 + ((x1 - x0) * i) / (m - 1)
    while (from < pos.length && pos[from] < x - reach) from++
    let sum = 0
    for (let j = from; j < pos.length && pos[j] <= x + reach; j++) sum += kernel((x - pos[j]) / h) * (weight ? weight[j] : 1)
    xs[i] = x
    ys[i] = sum / (n * h)
  }
  return { xs, ys, bandwidth: h }
}
