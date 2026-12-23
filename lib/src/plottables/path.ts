import type { FloatBuffer } from '../render/Renderer.js'

/**
 * How consecutive points are connected:
 *  - 'straight'
 *  - 'step-after': horizontal first, then vertical (the value holds until the next point)
 *  - 'step-before': vertical first, then horizontal
 *  - 'step-center': the vertical part is halfway between the points
 *  - 'smooth': curve through all points
 */
export type ConnectStyle = 'straight' | 'step-after' | 'step-before' | 'step-center' | 'smooth'

/** Points [x, y, ...] in pixels, double precision; NaN separates lines */
export class Path {
  data = new Float64Array(1024)
  /** Number of points */
  count = 0

  reset() {
    this.count = 0
  }

  reserve(points: number) {
    if (points * 2 <= this.data.length) return
    const d = new Float64Array(Math.max(points * 2, this.data.length * 2))
    d.set(this.data.subarray(0, this.count * 2))
    this.data = d
  }

  push(x: number, y: number) {
    if (this.count * 2 + 2 > this.data.length) this.reserve(this.count + 1)
    this.data[this.count * 2] = x
    this.data[this.count * 2 + 1] = y
    this.count++
  }
}

/** Write the line through `src` to `out`, following the connect style */
export function connect(src: Path, style: ConnectStyle, tension: number, overshoot: boolean, out: Path) {
  out.reset()
  const d = src.data, n = src.count
  if (style === 'smooth') {
    for (let a = 0; a < n; a++) {
      if (d[a * 2] !== d[a * 2]) {
        out.push(NaN, NaN)
        continue
      }
      let b = a
      while (b + 1 < n && d[b * 2 + 2] === d[b * 2 + 2]) b++
      smooth(d, a, b, tension, overshoot, out)
      a = b
    }
    return
  }
  let px = NaN, py = NaN
  for (let i = 0; i < n; i++) {
    const x = d[i * 2], y = d[i * 2 + 1]
    if (x === x && px === px) {
      if (style === 'step-after') out.push(x, py)
      else if (style === 'step-before') out.push(px, y)
      else if (style === 'step-center') {
        out.push((px + x) / 2, py)
        out.push((px + x) / 2, y)
      }
    }
    out.push(x, y)
    px = x
    py = y
  }
}

/**
 * Tangent at a point between the differences `a` (to the previous point) and `b` (to the next one).
 * Without overshoot it is limited (Fritsch–Carlson), so each coordinate stays between those of the two end points.
 */
export function tangent(a: number, b: number, tension: number, overshoot: boolean): number {
  const m = (a + b) * tension
  if (overshoot) return m
  if (a * b <= 0) return 0
  const limit = 3 * Math.min(Math.abs(a), Math.abs(b))
  return Math.max(-limit, Math.min(limit, m))
}

/** Cubic Hermite curve through points a..b (inclusive) */
function smooth(d: Float64Array, a: number, b: number, tension: number, overshoot: boolean, out: Path) {
  const at = (i: number, c: number) => d[Math.max(a, Math.min(b, i)) * 2 + c]
  out.push(d[a * 2], d[a * 2 + 1])
  for (let i = a; i < b; i++) {
    const x0 = at(i, 0), y0 = at(i, 1), x1 = at(i + 1, 0), y1 = at(i + 1, 1)
    const len = Math.hypot(x1 - x0, y1 - y0)
    // no need for a curve between points closer than a few pixels; far outside the screen it gets coarse
    const steps = Math.max(1, Math.min(48, Math.ceil(Math.sqrt(len) * 1.5)))
    if (steps > 1) {
      const t = (k: number, c: number) => tangent(at(k, c) - at(k - 1, c), at(k + 1, c) - at(k, c), tension, overshoot)
      const mx0 = t(i, 0), my0 = t(i, 1), mx1 = t(i + 1, 0), my1 = t(i + 1, 1)
      for (let k = 1; k < steps; k++) {
        const s = k / steps, s2 = s * s, s3 = s2 * s
        const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = 3 * s2 - 2 * s3, h11 = s3 - s2
        out.push(h00 * x0 + h10 * mx0 + h01 * x1 + h11 * mx1, h00 * y0 + h10 * my0 + h01 * y1 + h11 * my1)
      }
    }
    out.push(x1, y1)
  }
}

/**
 * Reduce runs of points within the same pixel column to the first, lowest, highest and last one, in place.
 * The line looks the same, but has at most 4 points per column it passes through.
 */
export function reduceColumns(p: Path) {
  const d = p.data, n = p.count
  let w = 0 // points written; never overtakes the reading position
  let i = 0
  while (i < n) {
    const x = d[i * 2]
    if (x !== x) {
      d[w * 2] = d[w * 2 + 1] = NaN
      w++
      i++
      continue
    }
    const col = Math.floor(x)
    let lo = i, hi = i, last = i
    while (last + 1 < n && Math.floor(d[last * 2 + 2]) === col) {
      last++
      if (d[last * 2 + 1] < d[lo * 2 + 1]) lo = last
      if (d[last * 2 + 1] > d[hi * 2 + 1]) hi = last
    }
    const a = Math.min(lo, hi), b = Math.max(lo, hi)
    // read before writing: the target may be one of the later points
    const xa = d[a * 2], ya = d[a * 2 + 1], xb = d[b * 2], yb = d[b * 2 + 1], xl = d[last * 2], yl = d[last * 2 + 1]
    d[w * 2] = x
    d[w * 2 + 1] = d[i * 2 + 1]
    w++
    if (a !== i) {
      d[w * 2] = xa
      d[w * 2 + 1] = ya
      w++
    }
    if (b !== a) {
      d[w * 2] = xb
      d[w * 2 + 1] = yb
      w++
    }
    if (last !== b) {
      d[w * 2] = xl
      d[w * 2 + 1] = yl
      w++
    }
    i = last + 1
  }
  p.count = w
}

/** Coordinates beyond this are cut off: 32-bit floats and GPUs are not exact enough for them */
const FAR = 30_000
const cut = (v: number) => (v < -FAR ? -FAR : v > FAR ? FAR : v)

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/**
 * Write a path to a vertex buffer. Lines that reach far outside get extra points where they cross the FAR limits,
 * so the visible part keeps its slope. With `cull`, segments that lie beyond one side of the box are left out.
 */
export function writePath(p: Path, out: FloatBuffer, cull: Box | null) {
  const d = p.data
  out.reset()
  let open = false
  const stop = () => {
    if (open) out.push2(NaN, NaN)
    open = false
  }
  for (let i = 1; i < p.count; i++) {
    const xa = d[i * 2 - 2], ya = d[i * 2 - 1], xb = d[i * 2], yb = d[i * 2 + 1]
    if (xa !== xa || xb !== xb || ya !== ya || yb !== yb) {
      stop()
      continue
    }
    if (cull && ((xa < cull.left && xb < cull.left) || (xa > cull.right && xb > cull.right) ||
      (ya < cull.top && yb < cull.top) || (ya > cull.bottom && yb > cull.bottom))) {
      stop()
      continue
    }
    if (!open) out.push2(cut(xa), cut(ya))
    open = true
    if (Math.abs(xa) > FAR || Math.abs(ya) > FAR || Math.abs(xb) > FAR || Math.abs(yb) > FAR) {
      const ts: number[] = []
      for (const [a, b] of [[xa, xb], [ya, yb]]) {
        for (const limit of [-FAR, FAR]) {
          const t = (limit - a) / (b - a)
          if (t > 0 && t < 1) ts.push(t)
        }
      }
      for (const t of ts.sort((a, b) => a - b)) out.push2(cut(xa + (xb - xa) * t), cut(ya + (yb - ya) * t))
    }
    out.push2(cut(xb), cut(yb))
  }
}

/**
 * Pairs of points for Renderer.strip: the area between a path (as written by writePath) and the horizontal
 * line at pixel `base`. `side` limits it to the part above (-1) or below (1) that line on screen, 0 = both.
 */
export function fillStrip(line: FloatBuffer, base: number, side: -1 | 0 | 1, out: FloatBuffer) {
  const d = line.data, n = line.length / 2
  base = cut(base)
  out.reset()
  let px = NaN, py = NaN
  for (let i = 0; i < n; i++) {
    const x = d[i * 2], y = d[i * 2 + 1]
    if (x !== x) {
      out.push4(NaN, NaN, NaN, NaN)
      px = NaN
      continue
    }
    if (side !== 0 && px === px && (py - base) * (y - base) < 0) {
      const xc = px + ((x - px) * (base - py)) / (y - py)
      out.push4(xc, base, xc, base)
    }
    out.push4(x, side < 0 ? Math.min(y, base) : side > 0 ? Math.max(y, base) : y, x, base)
    px = x
    py = y
  }
}

/**
 * The part of a polygon [x, y, ...] near the view, cut in double precision (Sutherland–Hodgman), so that corners
 * far outside do not become too large for Float32. Empty if nothing is left.
 */
export function clipPolygon(p: number[], v: { left: number; top: number; width: number; height: number }): number[] {
  const sides = [[0, 1, FAR + v.left + v.width], [0, -1, FAR - v.left], [1, 1, FAR + v.top + v.height], [1, -1, FAR - v.top]]
  for (const [axis, sign, limit] of sides) {
    const out: number[] = []
    for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length
      const a = limit - sign * p[i + axis], b = limit - sign * p[j + axis] // ≥ 0 = inside
      if (a >= 0) out.push(p[i], p[i + 1])
      if (a >= 0 !== b >= 0) {
        const t = a / (a - b)
        out.push(p[i] + (p[j] - p[i]) * t, p[i + 1] + (p[j + 1] - p[i + 1]) * t)
      }
    }
    p = out
  }
  return p
}
