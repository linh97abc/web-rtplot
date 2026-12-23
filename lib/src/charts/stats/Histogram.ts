/** More bins than this is certainly a mistake (e.g. a tiny bin size) */
const MAX_BINS = 1_000_000

/** Rounded so that results such as 3 × 0.1 become 0.3 */
const tidy = (v: number) => +v.toPrecision(15)

/** Multiples `first`, `first` + 1... of the bin size, `count` + 1 of them */
function gridEdges(first: number, count: number, size: number): Float64Array {
  if (!(size > 0) || !(count >= 1) || count > MAX_BINS) throw new Error(`cannot make ${count} bins of size ${size}`)
  const e = Float64Array.from({ length: count + 1 }, (_, i) => tidy((first + i) * size))
  for (let i = 1; i <= count; i++) if (!(e[i] > e[i - 1])) throw new Error(`bins of size ${size} are too small for values around ${e[i]}`)
  return e
}

function extent(values: ArrayLike<number>): [number, number] {
  let lo = Infinity, hi = -Infinity
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    if (!isFinite(v)) continue
    if (v < lo) lo = v
    if (v > hi) hi = v
  }
  return lo <= hi ? [lo, hi] : [0, 1]
}

/**
 * Counts values in bins. Bin i covers edges[i] ≤ v < edges[i + 1]; the last bin includes its upper edge
 * (except when bins are added as needed: then a value there gets the next bin).
 * Values can be added at any time, and every HistogramPlot showing the histogram redraws.
 */
export class Histogram {
  /** Increasing, one more than there are bins */
  edges: Float64Array
  counts: Float64Array
  /** Number of values outside the bins */
  below = 0
  above = 0
  /** Goes up with every change */
  version = 0
  /** Size of the bins if all are equal, otherwise 0 */
  private binSize = 0
  /** true → values outside add new bins instead of being counted in `below` and `above` */
  private growing = false
  /** true → no values yet, so the bins of a growing histogram can still move */
  private untouched = true
  private listeners = new Set<() => void>()

  /** With given edges (any widths, e.g. increasing by a factor for a log axis) */
  constructor(edges: ArrayLike<number>) {
    this.edges = Float64Array.from(edges)
    if (this.edges.length < 2) throw new Error('a histogram needs at least 2 edges')
    for (let i = 1; i < this.edges.length; i++) {
      if (!(this.edges[i] > this.edges[i - 1])) throw new Error('edges must be increasing')
    }
    this.counts = new Float64Array(this.edges.length - 1)
  }

  /** `count` bins of the same size over the range of the values, or over `range` */
  static withBinCount(count: number, values: ArrayLike<number> = [], range = extent(values)): Histogram {
    let [lo, hi] = range
    count = Math.floor(count)
    if (!(count >= 1) || count > MAX_BINS) throw new Error(`cannot make ${count} bins`)
    // all values (almost) the same: far from 0, neighboring numbers are far apart too, and the edges must differ
    const smallest = Math.max(Math.abs(lo), Math.abs(hi)) * Number.EPSILON * 4 * count
    if (!(hi > lo) || hi - lo < smallest) {
      const center = lo + (hi - lo) / 2, half = Math.max(hi > lo ? 0 : 0.5, smallest)
      lo = center - half
      hi = center + half
    }
    const size = (hi - lo) / count
    // the last edge is exact, so that the maximum is counted
    const h = new Histogram(Float64Array.from({ length: count + 1 }, (_, i) => (i === count ? hi : lo + i * size)))
    h.binSize = size
    h.add(values)
    return h
  }

  /**
   * Bins of a fixed size, with edges at multiples of it. Without `range`, bins are added as needed for
   * every value that arrives; with it, the bins stay as they are.
   */
  static withBinSize(size: number, values: ArrayLike<number> = [], range?: [number, number]): Histogram {
    const first = range ? Math.floor(tidy(range[0] / size)) : 0, last = range ? Math.ceil(tidy(range[1] / size)) : 1
    const h = new Histogram(gridEdges(first, Math.max(1, last - first), size))
    h.binSize = size
    h.growing = !range
    h.add(values)
    return h
  }

  /** Total of all values counted in the bins */
  get total() {
    let n = 0
    for (let i = 0; i < this.counts.length; i++) n += this.counts[i]
    return n
  }

  get binCount() {
    return this.counts.length
  }

  /** Centers of the bins */
  get centers(): Float64Array {
    return Float64Array.from(this.counts, (_, i) => (this.edges[i] + this.edges[i + 1]) / 2)
  }

  /** Index of the bin of a value, or -1 */
  indexOf(v: number): number {
    const e = this.edges, n = this.counts.length
    if (!(v >= e[0] && v <= e[n])) return -1
    let i: number
    if (this.binSize > 0) {
      i = Math.max(0, Math.min(n - 1, Math.floor((v - e[0]) / this.binSize)))
      // the division may be off by one rounding error
      if (v < e[i]) i--
      else if (i < n - 1 && v >= e[i + 1]) i++
      return i
    }
    let lo = 0, hi = n - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1
      if (e[mid] <= v) lo = mid
      else hi = mid - 1
    }
    return lo
  }

  /** Count one or more values; NaN and infinite values are ignored */
  add(values: number | ArrayLike<number>) {
    const list = typeof values === 'number' ? [values] : values
    if (list.length === 0) return
    if (this.growing) {
      let lo = Infinity, hi = -Infinity
      for (let i = 0; i < list.length; i++) {
        const v = list[i]
        if (!isFinite(v)) continue
        if (v < lo) lo = v
        if (v > hi) hi = v
      }
      if (lo <= hi) this.growTo(lo, hi)
      this.untouched &&= !(lo <= hi)
    }
    for (let i = 0; i < list.length; i++) {
      const v = list[i]
      if (!isFinite(v)) continue
      const k = this.indexOf(v)
      if (k >= 0) this.counts[k]++
      else if (v < this.edges[0]) this.below++
      else this.above++
    }
    this.changed()
  }

  /** Number k of the bin from k × size to (k + 1) × size that a value belongs to */
  private gridIndex(v: number): number {
    const size = this.binSize, k = Math.floor(tidy(v / size))
    // compare with the real edges: the division and the rounding can move v across one
    return v < tidy(k * size) ? k - 1 : v >= tidy((k + 1) * size) ? k + 1 : k
  }

  private growTo(lo: number, hi: number) {
    const size = this.binSize, a = this.gridIndex(lo), b = this.gridIndex(hi)
    const n = this.untouched ? 0 : this.counts.length
    const first = this.untouched ? a : Math.round(this.edges[0] / size)
    const before = Math.max(0, first - a)
    const after = Math.max(0, b + 1 - (first + n))
    if (n > 0 && before + after === 0) return
    const edges = gridEdges(first - before, Math.max(1, n + before + after), size)
    const counts = new Float64Array(edges.length - 1)
    if (n > 0) counts.set(this.counts, before)
    this.counts = counts
    this.edges = edges
  }

  /** Set all counts to 0; the bins stay */
  clear() {
    this.counts.fill(0)
    this.below = this.above = 0
    this.changed()
  }

  /** Fraction of the values per bin; the sum is 1 */
  probability(): Float64Array {
    const t = this.total || 1
    return this.counts.map((c) => c / t)
  }

  /** Probability per unit of x; the area is 1, comparable with a probability density function */
  density(): Float64Array {
    const t = this.total || 1
    return this.counts.map((c, i) => c / t / (this.edges[i + 1] - this.edges[i]))
  }

  /** Number of values up to the upper edge of each bin */
  cumulative(): Float64Array {
    let sum = 0
    return this.counts.map((c) => (sum += c))
  }

  /** Fraction of the values up to the upper edge of each bin; the last one is 1 */
  cumulativeProbability(): Float64Array {
    const t = this.total || 1
    return this.cumulative().map((c) => c / t)
  }

  /** Listen for changes. Returns an unsubscribe function. */
  onChange(fn: () => void) {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private changed() {
    this.version++
    for (const fn of this.listeners) fn()
  }
}
