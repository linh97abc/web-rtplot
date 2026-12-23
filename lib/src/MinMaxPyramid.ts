/**
 * Multi-level min/max tree (like the decimation in ScottPlot SignalPlot).
 * Level 0 is the original data; level k groups FANOUT^k samples into 1 (min, max) pair.
 * A min/max query over [a, b) costs O(FANOUT · log(n)) instead of O(b - a),
 * so even with 10 million points each frame visits only tens of thousands of elements.
 * Extra memory ≈ 2n / (FANOUT - 1) floats.
 */
const FANOUT = 8

export class MinMaxPyramid {
  readonly data: ArrayLike<number>
  readonly length: number
  private mins: Float32Array[] = []
  private maxs: Float32Array[] = []

  constructor(data: ArrayLike<number>) {
    this.data = data
    this.length = data.length
    this.build()
  }

  private build() {
    let n = this.length
    if (n <= FANOUT) return
    // level 1 is built directly from the original data
    let len = Math.ceil(n / FANOUT)
    let mn = new Float32Array(len)
    let mx = new Float32Array(len)
    const d = this.data
    for (let i = 0; i < len; i++) {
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
    this.mins.push(mn)
    this.maxs.push(mx)
    n = len
    while (n > FANOUT) {
      len = Math.ceil(n / FANOUT)
      const pmn = mn, pmx = mx
      mn = new Float32Array(len)
      mx = new Float32Array(len)
      for (let i = 0; i < len; i++) {
        let lo = Infinity, hi = -Infinity
        const end = Math.min(n, (i + 1) * FANOUT)
        for (let j = i * FANOUT; j < end; j++) {
          if (pmn[j] < lo) lo = pmn[j]
          if (pmx[j] > hi) hi = pmx[j]
        }
        mn[i] = lo
        mx[i] = hi
      }
      this.mins.push(mn)
      this.maxs.push(mx)
      n = len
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
