/**
 * Multi-level min/max tree (like the decimation in ScottPlot SignalPlot).
 * Level 0 is the original data; level k groups FANOUT^k samples into 1 (min, max) pair.
 * A min/max query over [a, b) costs O(FANOUT · log(n)) instead of O(b - a),
 * so even with 10 million points each frame visits only tens of thousands of elements.
 * Extra memory ≈ 2n / (FANOUT - 1) numbers.
 */
const FANOUT = 8

type Floats = Float32Array | Float64Array

/** Types whose values a Float32Array holds exactly; anything else needs Float64 so that peaks are not rounded */
const fitsFloat32 = (d: ArrayLike<number>) =>
  d instanceof Float32Array || d instanceof Int16Array || d instanceof Uint16Array ||
  d instanceof Int8Array || d instanceof Uint8Array || d instanceof Uint8ClampedArray

export class MinMaxPyramid {
  readonly data: ArrayLike<number>
  readonly length: number
  private mins: Floats[] = []
  private maxs: Floats[] = []

  /** @param build false → the levels start empty; call update() for the parts that hold data */
  constructor(data: ArrayLike<number>, build = true) {
    this.data = data
    this.length = data.length
    const Store = fitsFloat32(data) ? Float32Array : Float64Array
    for (let n = this.length; n > FANOUT;) {
      n = Math.ceil(n / FANOUT)
      this.mins.push(new Store(n).fill(Infinity))
      this.maxs.push(new Store(n).fill(-Infinity))
    }
    if (build) this.update()
  }

  /** Recompute what depends on data[from..to) after it was changed. The cost is proportional to the range. */
  update(from = 0, to = this.length) {
    let a = Math.max(0, Math.floor(from)), b = Math.min(this.length, Math.ceil(to))
    if (!(b > a)) return
    let srcMin: ArrayLike<number> = this.data, srcMax: ArrayLike<number> = this.data
    let n = this.length
    for (let level = 0; level < this.mins.length; level++) {
      const mn = this.mins[level], mx = this.maxs[level]
      a = Math.floor(a / FANOUT)
      b = Math.ceil(b / FANOUT)
      if (level === 0) summarizeData(this.data, n, mn, mx, a, b)
      else summarize(srcMin, srcMax, n, mn, mx, a, b)
      srcMin = mn
      srcMax = mx
      n = mn.length
    }
  }

  /** min/max of data[a..b), written to out[0], out[1]. Returns false if the range is empty. */
  query(a: number, b: number, out: [number, number]): boolean {
    a = Math.max(0, a | 0)
    b = Math.min(this.length, b | 0)
    if (b <= a) return false
    this.lo = Infinity
    this.hi = -Infinity
    let level = 0 // 0 = original data, k = mins[k-1]
    const top = this.mins.length
    for (;;) {
      const scanAll = level === top || b - a < 2 * FANOUT
      const na = scanAll ? b : Math.ceil(a / FANOUT) * FANOUT
      const nb = scanAll ? b : Math.floor(b / FANOUT) * FANOUT
      if (!scanAll && na >= nb) {
        // no block lies fully inside the range: scan the rest at the current level
        this.scan(level, a, b)
        break
      }
      this.scan(level, a, na)
      if (scanAll) break
      this.scan(level, nb, b)
      a = na / FANOUT
      b = nb / FANOUT
      level++
    }
    out[0] = this.lo
    out[1] = this.hi
    return this.lo <= this.hi
  }

  // temporaries, to avoid allocating arrays in a hot loop
  private lo = Infinity
  private hi = -Infinity

  private scan(level: number, a: number, b: number) {
    let lo = this.lo, hi = this.hi
    if (level === 0) {
      const d = this.data
      for (let i = a; i < b; i++) {
        const v = d[i]
        if (v < lo) lo = v
        if (v > hi) hi = v
      }
    } else {
      const mn = this.mins[level - 1], mx = this.maxs[level - 1]
      for (let i = a; i < b; i++) {
        if (mn[i] < lo) lo = mn[i]
        if (mx[i] > hi) hi = mx[i]
      }
    }
    this.lo = lo
    this.hi = hi
  }
}

/** Blocks [a, b) of level 1. NaN compares false, so it is skipped; a block of only NaN stays empty (Infinity, -Infinity). */
function summarizeData(d: ArrayLike<number>, n: number, mn: Floats, mx: Floats, a: number, b: number) {
  for (let i = a; i < b; i++) {
    let lo = Infinity, hi = -Infinity
    const end = Math.min(n, (i + 1) * FANOUT)
    for (let j = i * FANOUT; j < end; j++) {
      const v = d[j]
      if (v < lo) lo = v
      if (v > hi) hi = v
    }
    mn[i] = lo
    mx[i] = hi
  }
}

/** Blocks [a, b) of a higher level, from the level below */
function summarize(pmn: ArrayLike<number>, pmx: ArrayLike<number>, n: number, mn: Floats, mx: Floats, a: number, b: number) {
  for (let i = a; i < b; i++) {
    let lo = Infinity, hi = -Infinity
    const end = Math.min(n, (i + 1) * FANOUT)
    for (let j = i * FANOUT; j < end; j++) {
      if (pmn[j] < lo) lo = pmn[j]
      if (pmx[j] > hi) hi = pmx[j]
    }
    mn[i] = lo
    mx[i] = hi
  }
}
