/** Finds the point nearest to a position quickly: points are sorted into the cells of a regular grid. */
export class PointGrid {
  private us: Float64Array
  private vs: Float64Array
  /** Point indices ordered by cell; cell c holds order[start[c]] ... order[start[c + 1] - 1] */
  private order: Int32Array
  private start: Int32Array
  private nx = 1
  private ny = 1
  private u0 = 0
  private v0 = 0
  /** Cells per unit */
  private ku = 0
  private kv = 0

  /** Points with a coordinate that is not finite are ignored */
  constructor(us: Float64Array, vs: Float64Array) {
    this.us = us
    this.vs = vs
    const n = us.length
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity, valid = 0
    for (let i = 0; i < n; i++) {
      const u = us[i], v = vs[i]
      if (!isFinite(u) || !isFinite(v)) continue
      valid++
      if (u < u0) u0 = u
      if (u > u1) u1 = u
      if (v < v0) v0 = v
      if (v > v1) v1 = v
    }
    if (valid > 0) {
      this.nx = this.ny = Math.max(1, Math.min(2048, Math.ceil(Math.sqrt(valid / 4))))
      this.u0 = u0
      this.v0 = v0
      this.ku = u1 > u0 ? this.nx / (u1 - u0) : 0
      this.kv = v1 > v0 ? this.ny / (v1 - v0) : 0
    }
    // counting sort
    const start = new Int32Array(this.nx * this.ny + 1)
    const cells = new Int32Array(n)
    for (let i = 0; i < n; i++) {
      if (!isFinite(us[i]) || !isFinite(vs[i])) {
        cells[i] = -1
        continue
      }
      const c = this.row(vs[i]) * this.nx + this.col(us[i])
      cells[i] = c
      start[c + 1]++
    }
    for (let c = 0; c < start.length - 1; c++) start[c + 1] += start[c]
    const next = start.slice()
    this.order = new Int32Array(valid)
    for (let i = 0; i < n; i++) if (cells[i] >= 0) this.order[next[cells[i]]++] = i
    this.start = start
  }

  private col(u: number) {
    return Math.max(0, Math.min(this.nx - 1, Math.floor((u - this.u0) * this.ku)))
  }
  private row(v: number) {
    return Math.max(0, Math.min(this.ny - 1, Math.floor((v - this.v0) * this.kv)))
  }

  /**
   * Index of the point nearest to (u, v), or -1 if there is none within `reach`. Distances are measured in
   * pixels: `pu` / `pv` = pixels per unit.
   */
  nearest(u: number, v: number, pu: number, pv: number, reach: number): number {
    const { us, vs, order, start, nx } = this
    if (order.length === 0) return -1
    let best = -1
    // look in a small square first: near the mouse there are usually plenty of points
    for (let size = Math.min(4, reach); ; size = Math.min(reach, size * 3)) {
      let bestD = size * size
      const c0 = this.col(u - size / pu), c1 = this.col(u + size / pu)
      const r1 = this.row(v + size / pv)
      for (let r = this.row(v - size / pv); r <= r1; r++) {
        for (let k = start[r * nx + c0], end = start[r * nx + c1 + 1]; k < end; k++) {
          const i = order[k]
          const du = (us[i] - u) * pu, dv = (vs[i] - v) * pv
          const d = du * du + dv * dv
          if (d <= bestD) {
            bestD = d
            best = i
          }
        }
      }
      if (best >= 0 || size >= reach) return best
    }
  }
}
