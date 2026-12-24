import { BasePlottable, type LegendItem, type NearestHit, type PlottableStyle, type Range } from '../../Plottable.js'
import { cutter } from '../../plottables/style.js'
import { FloatBuffer, parseColor, type Renderer } from '../../render/Renderer.js'
import type { View } from '../../View.js'
import { resolveColormap, type ColorSource, type Colormap, type ColormapName } from './colormaps.js'

/** Which part of an arrow is at its position */
export type ArrowAnchor = 'tail' | 'center' | 'tip'

export interface VectorFieldData {
  /** Position of each column and each row of a grid; or, with as many xs as ys as vectors, the position of each arrow */
  xs: ArrayLike<number>
  ys: ArrayLike<number>
  /** Components of the vectors, for a grid row by row (row 0 at ys[0]). NaN = no arrow. */
  u: ArrayLike<number>
  v: ArrayLike<number>
}

export interface VectorFieldOptions extends PlottableStyle, VectorFieldData {
  /** One color for all arrows. Default: colored by length with `colormap` */
  color?: string
  /** Default 'viridis' */
  colormap?: Colormap | ColormapName
  /** Lengths shown with the first and the last color; the second one also gets the longest arrow. Default: from the data */
  range?: Range | null
  /** Size of the longest arrow in CSS pixels. Default: the distance between the arrows, within 8..40 */
  maxLength?: number
  /** Arrows shorter than this are drawn this long; the same as maxLength = all alike (default 0) */
  minLength?: number
  /**
   * Draw the vectors in data units instead, from (x, y) to (x + u × scale, y + v × scale); maxLength and minLength
   * are not used then. Default: the direction on screen is that of (u, v), whatever the scales of the axes are
   */
  scale?: number
  /** Default 'center' */
  anchor?: ArrowAnchor
  /** CSS pixels (default 1.5) */
  lineWidth?: number
  /** Size of the heads in CSS pixels (default: from the line width). They get smaller on short arrows. */
  headLength?: number
  headWidth?: number
}

/** The colormap is reduced to this many colors, as each one takes 2 draw calls */
const COLORS = 64
/** Heads per call on a 2D canvas, which gets much slower with more shapes in one path */
const CANVAS_HEADS = 100
/** nearest() looks this far around the mouse, CSS pixels */
const REACH = 50

// Work arrays for one draw, shared by all fields: renderers copy what they get
let arrows = new Float32Array(0) // tail and tip of each arrow in view
let bucketOf = new Uint8Array(0)
let shafts = new Float32Array(0) // the same arrows, sorted by color
let heads = new Float32Array(0)
let colPx = new Float64Array(0)
let rowPx = new Float64Array(0)
const sizes = new Uint32Array(COLORS), starts = new Uint32Array(COLORS), headCounts = new Uint32Array(COLORS)
const cut = new FloatBuffer(16)

/** Room for more arrows in view, keeping those already there */
function growArrows() {
  const n = Math.max(1024, bucketOf.length * 2)
  const a = new Float32Array(n * 4), b = new Uint8Array(n)
  a.set(arrows)
  b.set(bucketOf)
  arrows = a
  bucketOf = b
}

/**
 * Arrows on a grid or at any points, colored by length (like ScottPlot VectorField). The arrays are not copied:
 * for live data change them in place and call update(), or pass other ones to setData().
 */
export class VectorField extends BasePlottable implements ColorSource {
  xs!: ArrayLike<number>
  ys!: ArrayLike<number>
  u!: ArrayLike<number>
  v!: ArrayLike<number>
  maxLength: number | null
  minLength: number
  scale: number | null
  anchor: ArrowAnchor
  lineWidth: number
  headLength: number | null
  headWidth: number | null
  paddingX = 0.05
  paddingY = 0.05
  private grid = false
  private _colormap: Colormap
  private _range: Range | null
  /** CSS colors of the buckets; null = out of date */
  private colors: string[] | null = null
  /** Length of each vector, and their range */
  private lengths = new Float64Array(0)
  private shortest = 0
  private longest = 0
  private measured = false
  /** [smallest, smallest above 0, largest] coordinate in each direction; null = out of date */
  private bounds: [number, number, number][] | null = null

  constructor(opts: VectorFieldOptions) {
    super(opts)
    this._colormap = resolveColormap(opts.colormap ?? 'viridis')
    this._range = opts.range ?? null
    this.maxLength = opts.maxLength ?? null
    this.minLength = opts.minLength ?? 0
    this.scale = opts.scale ?? null
    this.anchor = opts.anchor ?? 'center'
    this.lineWidth = opts.lineWidth ?? 1.5
    this.headLength = opts.headLength ?? null
    this.headWidth = opts.headWidth ?? null
    this.setData(opts)
  }

  /** '' = colored by length */
  protected defaultColor() { return '' }

  get count() { return this.u.length }

  get colormap(): Colormap { return this._colormap }
  set colormap(c: Colormap | ColormapName) {
    this._colormap = resolveColormap(c)
    this.colors = null
    this.notify()
  }

  /** Lengths of the first and the last color, or null to use the shortest and the longest vector */
  get range(): Range | null { return this._range }
  set range(r: Range | null) {
    this._range = r
    this.notify()
  }

  getColorRange(): Range {
    this.measure()
    const lo = this._range ? this._range[0] : this.shortest, hi = this._range ? this._range[1] : this.longest
    return [lo, hi > lo ? hi : lo + 1]
  }

  /** Replace some or all of the arrays */
  setData(data: Partial<VectorFieldData>) {
    const { xs = this.xs, ys = this.ys, u = this.u, v = this.v } = data
    this.checkSizes(xs, ys, u, v)
    this.xs = xs
    this.ys = ys
    this.u = u
    this.v = v
    this.update()
  }

  /** Call after changing the arrays in place, or any setting */
  update() {
    this.checkSizes(this.xs, this.ys, this.u, this.v)
    this.measured = false
    this.bounds = null
    this.notify()
  }

  private checkSizes(xs: ArrayLike<number>, ys: ArrayLike<number>, u: ArrayLike<number>, v: ArrayLike<number>) {
    const n = u.length, grid = n === xs.length * ys.length
    if (v.length !== n) throw new Error('u and v must have the same length')
    if (!grid && (n !== xs.length || n !== ys.length)) throw new Error('u and v must have one value per grid point (xs × ys) or per position')
    this.grid = grid
  }

  private measure() {
    if (this.measured) return
    this.measured = true
    const { u, v } = this, n = u.length
    if (this.lengths.length !== n) this.lengths = new Float64Array(n)
    const out = this.lengths
    let lo = Infinity, hi = -Infinity
    for (let i = 0; i < n; i++) {
      const a = u[i], b = v[i], m = Math.sqrt(a * a + b * b)
      out[i] = m
      if (m < lo) lo = m
      if (m > hi && m < Infinity) hi = m
    }
    this.shortest = lo <= hi ? lo : 0
    this.longest = lo <= hi ? hi : 0
  }

  // ---- ranges ----

  private extent(axis: 0 | 1, positive = false): Range | null {
    if (!this.bounds) {
      const x: [number, number, number] = [Infinity, Infinity, -Infinity], y: typeof x = [Infinity, Infinity, -Infinity]
      const add = (b: typeof x, p: number) => {
        if (p < b[0] && p > -Infinity) b[0] = p
        if (p < b[1] && p > 0) b[1] = p
        if (p > b[2] && p < Infinity) b[2] = p
      }
      const { xs, ys, u, v, scale } = this
      for (let i = 0; i < xs.length; i++) add(x, xs[i])
      for (let i = 0; i < ys.length; i++) add(y, ys[i])
      // in data units both ends are known as well
      if (scale !== null) {
        const back = this.back, columns = xs.length
        for (let i = 0; i < u.length; i++) {
          const px = xs[this.grid ? i % columns : i], py = ys[this.grid ? Math.floor(i / columns) : i]
          add(x, px - u[i] * scale * back)
          add(x, px + u[i] * scale * (1 - back))
          add(y, py - v[i] * scale * back)
          add(y, py + v[i] * scale * (1 - back))
        }
      }
      this.bounds = [x, y]
    }
    if (this.u.length === 0) return null
    const b = this.bounds[axis], lo = positive ? b[1] : b[0]
    return lo <= b[2] ? [lo, b[2]] : null
  }
  getXRange(_within?: Range, positive?: boolean): Range | null { return this.extent(0, positive) }
  getYRange(_within?: Range, positive?: boolean): Range | null { return this.extent(1, positive) }

  nearest(px: number, py: number, v: View): NearestHit | null {
    const { xs, ys } = this
    let index = -1, best = (REACH * v.dpr) ** 2
    if (this.grid) {
      // the closest column and row can be looked for one after the other
      const closest = (at: ArrayLike<number>, toPx: (n: number) => number, p: number) => {
        let k = -1, d = Infinity
        for (let i = 0; i < at.length; i++) {
          const e = Math.abs(toPx(at[i]) - p)
          if (e < d) {
            d = e
            k = i
          }
        }
        return k
      }
      const c = closest(xs, v.xToPx, px), r = closest(ys, v.yToPx, py)
      if (c >= 0 && r >= 0) index = r * xs.length + c
    } else {
      for (let i = 0; i < xs.length; i++) {
        const dx = v.xToPx(xs[i]) - px, dy = v.yToPx(ys[i]) - py, d = dx * dx + dy * dy
        if (d < best) {
          best = d
          index = i
        }
      }
    }
    if (index < 0) return null
    const x = xs[this.grid ? index % xs.length : index], y = ys[this.grid ? Math.floor(index / xs.length) : index]
    const sx = v.xToPx(x), sy = v.yToPx(y), distance = Math.hypot(sx - px, sy - py)
    const m = this.u[index] + this.v[index]
    return m === m && distance <= REACH * v.dpr ? { index, x, y, px: sx, py: sy, distance } : null
  }

  // ---- drawing ----

  /** Part of the arrow that is before its position */
  private get back() { return this.anchor === 'tail' ? 0 : this.anchor === 'tip' ? 1 : 0.5 }

  /** Typical distance between neighboring arrows on screen, CSS pixels */
  private spacing(v: View): number {
    const x = this.extent(0, !v.linearX), y = this.extent(1, !v.linearY)
    if (!x || !y) return 0
    const w = Math.abs(v.xToPx(x[1]) - v.xToPx(x[0])) / v.dpr, h = Math.abs(v.yToPx(y[1]) - v.yToPx(y[0])) / v.dpr
    if (!this.grid) return Math.sqrt((w * h) / this.count)
    const c = this.xs.length - 1, r = this.ys.length - 1
    return c > 0 && r > 0 ? Math.sqrt((w / c) * (h / r)) : c > 0 ? w / c : r > 0 ? h / r : Infinity
  }

  draw(r: Renderer, view: View) {
    this.lastDrawnPoints = 0
    this.measure()
    const n = this.u.length
    const top = this._range ? this._range[1] : this.longest
    if (n === 0 || !(this.longest > 0)) return
    const { xs, ys, u, v, lengths, grid, scale, back } = this
    const d = view.dpr, columns = xs.length, rows = grid ? ys.length : 1
    if (colPx.length < columns) colPx = new Float64Array(columns)
    if (rowPx.length < ys.length) rowPx = new Float64Array(ys.length)
    for (let i = 0; i < columns; i++) colPx[i] = view.xToPx(xs[i])
    for (let i = 0; i < ys.length; i++) rowPx[i] = view.yToPx(ys[i])

    const single = this.color !== '', buckets = single ? 1 : COLORS
    const [lo, hi] = this.getColorRange(), perBucket = buckets / (hi - lo)
    const maxPx = scale !== null ? 0 : (this.maxLength ?? Math.max(8, Math.min(40, this.spacing(view)))) * d
    const minPx = Math.min(maxPx, this.minLength * d)
    const perUnit = top > 0 ? maxPx / top : Infinity
    // (u, v) points to larger values also on inverted axes
    const signX = view.xToPx(view.xMax) >= view.xToPx(view.xMin) ? 1 : -1, signY = view.yToPx(view.yMax) >= view.yToPx(view.yMin) ? 1 : -1

    const lineWidth = this.lineWidth * d
    const headLength = (this.headLength ?? this.lineWidth * 3 + 3) * d, headWidth = (this.headWidth ?? this.lineWidth * 3 + 2) * d
    const pad = Math.max(lineWidth, headWidth) / 2 + 1
    const x0 = view.left - pad, x1 = view.left + view.width + pad, y0 = view.top - pad, y1 = view.top + view.height + pad

    // 1. the arrows in view, and how many there are of each color
    sizes.fill(0)
    cutter.begin(view)
    let drawn = 0
    for (let row = 0; row < rows; row++) {
      const gridY = rowPx[row]
      if (grid && scale === null && !(gridY >= y0 - maxPx && gridY <= y1 + maxPx)) continue
      for (let c = 0, i = row * columns; c < columns; c++, i++) {
        const m = lengths[i]
        if (!(m > 0 && m < Infinity)) continue
        let xa = colPx[c], ya = grid ? gridY : rowPx[c], xb: number, yb: number
        if (scale === null) {
          let k = m * perUnit
          k = (k < minPx ? minPx : k > maxPx ? maxPx : k) / m
          const dx = u[i] * k * signX, dy = v[i] * k * signY
          xa -= dx * back
          ya -= dy * back
          xb = xa + dx
          yb = ya + dy
        } else {
          const du = u[i] * scale, dv = v[i] * scale, x = xs[c] - du * back, y = ys[grid ? row : c] - dv * back
          xa = view.xToPx(x)
          ya = view.yToPx(y)
          xb = view.xToPx(x + du)
          yb = view.yToPx(y + dv)
        }
        // written so that NaN is left out as well
        if (!((xa < xb ? xb >= x0 && xa <= x1 : xa >= x0 && xb <= x1) && (ya < yb ? yb >= y0 && ya <= y1 : ya >= y0 && yb <= y1))) continue
        if (scale !== null && Math.abs(xa) + Math.abs(ya) + Math.abs(xb) + Math.abs(yb) > 1e5) {
          // too far away for 32-bit floats
          cut.reset()
          cutter.segment(cut, xa, ya, xb, yb)
          if (cut.length < 4) continue
          xa = cut.data[0]
          ya = cut.data[1]
          xb = cut.data[2]
          yb = cut.data[3]
        }
        let b = single ? 0 : ((m - lo) * perBucket) | 0
        b = b < 0 ? 0 : b >= buckets ? buckets - 1 : b
        if (drawn === bucketOf.length) growArrows()
        const o = drawn * 4
        arrows[o] = xa
        arrows[o + 1] = ya
        arrows[o + 2] = xb
        arrows[o + 3] = yb
        bucketOf[drawn++] = b
        sizes[b]++
      }
    }
    this.lastDrawnPoints = drawn
    if (drawn === 0) return

    // 2. sort them by color: each bucket gets its own part of the arrays
    for (let b = 0, at = 0; b < buckets; b++) {
      starts[b] = at
      at += sizes[b]
      sizes[b] = headCounts[b] = 0
    }
    if (shafts.length < drawn * 4) {
      shafts = new Float32Array(bucketOf.length * 4)
      heads = new Float32Array(bucketOf.length * 12)
    }
    for (let j = 0; j < drawn; j++) {
      const b = bucketOf[j], from = j * 4
      const xa = arrows[from], ya = arrows[from + 1], xb = arrows[from + 2], yb = arrows[from + 3]
      const dx = xb - xa, dy = yb - ya, len = Math.sqrt(dx * dx + dy * dy)
      if (!(len > 0)) continue
      const s = (starts[b] + sizes[b]++) * 4
      shafts[s] = xa
      shafts[s + 1] = ya
      // a head takes at most half of the arrow; once it would be no wider than the line, it is left out
      const k = Math.min(1, len / 2 / headLength), w = headWidth * k
      if (!(w > lineWidth)) {
        shafts[s + 2] = xb
        shafts[s + 3] = yb
        continue
      }
      const ux = dx / len, uy = dy / len, l = headLength * k
      const nx = xb - ux * l, ny = yb - uy * l
      shafts[s + 2] = nx
      shafts[s + 3] = ny
      // a triangle as a strip: the tip twice, the other two corners, and a gap
      const h = (starts[b] + headCounts[b]++) * 12
      heads[h] = heads[h + 2] = xb
      heads[h + 1] = heads[h + 3] = yb
      heads[h + 4] = nx - (uy * w) / 2
      heads[h + 5] = ny + (ux * w) / 2
      heads[h + 6] = nx + (uy * w) / 2
      heads[h + 7] = ny - (ux * w) / 2
      heads[h + 8] = heads[h + 9] = heads[h + 10] = heads[h + 11] = NaN
    }

    // 3. the longest arrows last, so they are on top
    this.colors ??= Array.from({ length: COLORS }, (_, b) => this._colormap.color((b + 0.5) / COLORS))
    for (let b = 0; b < buckets; b++) {
      const color = single ? this.color : this.colors[b], at = starts[b]
      if (sizes[b] > 0) r.segments(shafts.subarray(at * 4, (at + sizes[b]) * 4), sizes[b], color, lineWidth)
      // several calls would make overlapping heads of a semi-transparent color darker
      const step = r.kind === 'canvas2d' && (!single || parseColor(color)[3] === 1) ? CANVAS_HEADS : headCounts[b]
      for (let i = 0; i < headCounts[b]; i += step) {
        const k = Math.min(step, headCounts[b] - i)
        r.strip(heads.subarray((at + i) * 12, (at + i + k) * 12), k * 3, color)
      }
    }
  }

  getLegendItems(): LegendItem[] {
    return this.name ? [{ label: this.name, line: { color: this.color || this._colormap.color(0.6), width: this.lineWidth } }] : []
  }
}
