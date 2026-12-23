/** Polylines as flat arrays [x0, y0, x1, y1, ...]; closed ones repeat the first point at the end */
export type Lines = number[][]

/**
 * Joins line pieces into long polylines. Each end of a piece lies on an edge of the grid, identified by a number;
 * pieces that end on the same edge belong together. An edge has at most two neighbors, so there are no branches.
 */
class Joiner {
  private ax: number[] = []
  private keys: number[] = []
  private byKey = new Map<number, number[]>()

  add(k0: number, x0: number, y0: number, k1: number, x1: number, y1: number) {
    const i = this.keys.length / 2
    this.keys.push(k0, k1)
    this.ax.push(x0, y0, x1, y1)
    for (const k of [k0, k1]) {
      const l = this.byKey.get(k)
      if (l) l.push(i)
      else this.byKey.set(k, [i])
    }
  }

  lines(): Lines {
    const n = this.keys.length / 2
    const used = new Uint8Array(n)
    const out: Lines = []
    /** Follow the line from piece i, leaving it at its end `side` (0 or 1) */
    const walk = (i: number, side: number, pts: number[]) => {
      for (;;) {
        pts.push(this.ax[i * 4 + side * 2], this.ax[i * 4 + side * 2 + 1])
        const key = this.keys[i * 2 + side]
        const next = this.byKey.get(key)!.find((j) => !used[j])
        if (next === undefined) return
        used[next] = 1
        side = this.keys[next * 2] === key ? 1 : 0
        i = next
      }
    }
    for (let i = 0; i < n; i++) {
      if (used[i]) continue
      used[i] = 1
      const fwd: number[] = [], back: number[] = []
      walk(i, 1, fwd)
      walk(i, 0, back)
      const line: number[] = []
      for (let k = back.length - 2; k >= 0; k -= 2) line.push(back[k], back[k + 1])
      line.push(...fwd)
      out.push(line)
    }
    return out
  }
}

/**
 * Contour line of one level through a grid (marching squares). `d` holds rows × columns values, row by row;
 * xs / ys are the positions of the columns / rows. Cells with a corner that is not finite are skipped.
 */
export function gridContour(d: ArrayLike<number>, columns: number, xs: ArrayLike<number>, ys: ArrayLike<number>, level: number): Lines {
  const rows = columns > 0 ? d.length / columns : 0
  const j = new Joiner()
  for (let r = 0; r + 1 < rows; r++) {
    for (let c = 0; c + 1 < columns; c++) {
      const i = r * columns + c
      const a = d[i], b = d[i + 1], e = d[i + columns + 1], f = d[i + columns] // around the cell
      const sum = a + b + e + f
      if (!isFinite(sum)) continue
      const code = (a >= level ? 1 : 0) | (b >= level ? 2 : 0) | (e >= level ? 4 : 0) | (f >= level ? 8 : 0)
      if (code === 0 || code === 15) continue
      const x0 = xs[c], x1 = xs[c + 1], y0 = ys[r], y1 = ys[r + 1]
      // sides: 0 = row r, 1 = column c + 1, 2 = row r + 1, 3 = column c
      const key = [i * 2, (i + 1) * 2 + 1, (i + columns) * 2, i * 2 + 1]
      const point = (side: number): [number, number] => {
        switch (side) {
          case 0: return [x0 + ((level - a) / (b - a)) * (x1 - x0), y0]
          case 1: return [x1, y0 + ((level - b) / (e - b)) * (y1 - y0)]
          case 2: return [x0 + ((level - f) / (e - f)) * (x1 - x0), y1]
          default: return [x0, y0 + ((level - a) / (f - a)) * (y1 - y0)]
        }
      }
      const connect = (s: number, t: number) => {
        const p = point(s), q = point(t)
        j.add(key[s], p[0], p[1], key[t], q[0], q[1])
      }
      if (code === 5 || code === 10) {
        // saddle: two lines, the average of the corners decides which corners are connected
        const joined = sum / 4 >= level === (code === 5)
        if (joined) {
          connect(0, 1)
          connect(2, 3)
        } else {
          connect(3, 0)
          connect(1, 2)
        }
        continue
      }
      const sides: number[] = []
      if ((code & 1) !== 0 !== ((code & 2) !== 0)) sides.push(0)
      if ((code & 2) !== 0 !== ((code & 4) !== 0)) sides.push(1)
      if ((code & 8) !== 0 !== ((code & 4) !== 0)) sides.push(2)
      if ((code & 1) !== 0 !== ((code & 8) !== 0)) sides.push(3)
      connect(sides[0], sides[1])
    }
  }
  return j.lines()
}

/** Contour line of one level through a triangle mesh (point indices, 3 per triangle) */
export function meshContour(xs: ArrayLike<number>, ys: ArrayLike<number>, zs: ArrayLike<number>, triangles: ArrayLike<number>, level: number): Lines {
  const n = zs.length
  const j = new Joiner()
  for (let t = 0; t < triangles.length; t += 3) {
    const p = [triangles[t], triangles[t + 1], triangles[t + 2]]
    if (!isFinite(zs[p[0]] + zs[p[1]] + zs[p[2]])) continue
    const ends: number[] = []
    for (let k = 0; k < 3; k++) {
      const a = p[k], b = p[(k + 1) % 3]
      if (zs[a] >= level === zs[b] >= level) continue
      const u = (level - zs[a]) / (zs[b] - zs[a])
      ends.push(Math.min(a, b) * n + Math.max(a, b), xs[a] + (xs[b] - xs[a]) * u, ys[a] + (ys[b] - ys[a]) * u)
    }
    if (ends.length === 6) j.add(ends[0], ends[1], ends[2], ends[3], ends[4], ends[5])
  }
  return j.lines()
}

/**
 * Delaunay triangulation (Bowyer-Watson, sweeping from left to right). Returns point indices, 3 per triangle.
 * Fine for a few thousand points. x and y are scaled to the same range first, so their units do not matter.
 */
export function delaunay(xs: ArrayLike<number>, ys: ArrayLike<number>): number[] {
  const n = xs.length
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (let i = 0; i < n; i++) {
    x0 = Math.min(x0, xs[i]); x1 = Math.max(x1, xs[i])
    y0 = Math.min(y0, ys[i]); y1 = Math.max(y1, ys[i])
  }
  if (n < 3 || !(x1 > x0) || !(y1 > y0)) return []
  const X = new Float64Array(n + 3), Y = new Float64Array(n + 3)
  for (let i = 0; i < n; i++) {
    // a tiny fixed shift per point: points on a regular grid would otherwise lie on common circles
    X[i] = (xs[i] - x0) / (x1 - x0) + Math.sin(i * 12.9898) * 1e-7
    Y[i] = (ys[i] - y0) / (y1 - y0) + Math.sin(i * 78.233) * 1e-7
  }
  // a triangle around everything
  X[n] = -50; Y[n] = -50
  X[n + 1] = 51; Y[n + 1] = -50
  X[n + 2] = 0.5; Y[n + 2] = 100

  interface Tri { a: number; b: number; c: number; x: number; y: number; r2: number }
  const circle = (a: number, b: number, c: number): Tri => {
    const bx = X[b] - X[a], by = Y[b] - Y[a], cx = X[c] - X[a], cy = Y[c] - Y[a]
    const d = 2 * (bx * cy - by * cx)
    const ux = (cy * (bx * bx + by * by) - by * (cx * cx + cy * cy)) / d
    const uy = (bx * (cx * cx + cy * cy) - cx * (bx * bx + by * by)) / d
    return { a, b, c, x: X[a] + ux, y: Y[a] + uy, r2: ux * ux + uy * uy }
  }
  const unique = new Set<string>() // repeated points add nothing
  const order = Array.from({ length: n }, (_, i) => i).filter((i) => {
    const key = `${xs[i]} ${ys[i]}`
    if (X[i] !== X[i] || Y[i] !== Y[i] || unique.has(key)) return false
    unique.add(key)
    return true
  }).sort((i, k) => X[i] - X[k])
  let open: Tri[] = [circle(n, n + 1, n + 2)]
  const done: Tri[] = []
  for (const i of order) {
    const edges = new Map<number, [number, number] | null>()
    const keep: Tri[] = []
    for (const t of open) {
      const dx = X[i] - t.x
      if (dx > 0 && dx * dx > t.r2) {
        done.push(t) // completely left of all remaining points
        continue
      }
      const dy = Y[i] - t.y
      if (dx * dx + dy * dy >= t.r2) {
        keep.push(t)
        continue
      }
      // the point is inside the circle: remove the triangle, its outer edges get new triangles
      for (const [a, b] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]]) {
        const k = Math.min(a, b) * (n + 3) + Math.max(a, b)
        edges.set(k, edges.has(k) ? null : [a, b])
      }
    }
    for (const e of edges.values()) if (e) keep.push(circle(e[0], e[1], i))
    open = keep
  }
  const out: number[] = []
  for (const t of done.concat(open)) if (t.a < n && t.b < n && t.c < n) out.push(t.a, t.b, t.c)
  return out
}
