import { BasePlottable, type LegendItem, type NearestHit, type PlottableStyle, type Range } from '../../Plottable.js'
import { Raster } from '../../render/Raster.js'
import type { Renderer } from '../../render/Renderer.js'
import type { View } from '../../View.js'
import { contrastColor, toRgb } from './color.js'
import { resolveColormap, type ColorSource, type Colormap, type ColormapName } from './colormaps.js'
import { finiteRange, toMatrix, type MatrixInput } from './matrix.js'

export interface HeatmapOptions extends PlottableStyle, MatrixInput {
  /**
   * Outer edges of the whole heatmap in data coordinates. Default: cells of size 1 centered on the
   * column number, with row 0 at the top.
   */
  x?: Range
  y?: Range
  /** Row 0 at the bottom instead of at the top */
  flipVertically?: boolean
  /** Column 0 on the right instead of on the left */
  flipHorizontally?: boolean
  colormap?: Colormap | ColormapName
  /** Values shown with the first and the last color. Default: the smallest and the largest value */
  range?: Range | null
  /** Interpolate between cells */
  smooth?: boolean
  /** 0..1, for the whole heatmap */
  opacity?: number
  /** 0..1 per cell, same order as the values */
  alphas?: ArrayLike<number>
  /** Write the value into each cell, as long as it fits. Pass a function to format it. */
  cellLabels?: boolean | ((value: number, row: number, column: number) => string)
}

/** Textures larger than this are not supported everywhere */
const MAX_TEXTURE = 4096
const MAX_LABELS = 3000

/**
 * Matrix of values shown as colored cells (like ScottPlot Heatmap). NaN cells are transparent.
 * For live data change the values in place and call update(), or use setRow() / scrollColumn().
 */
export class Heatmap extends BasePlottable implements ColorSource {
  readonly rows: number
  readonly columns: number
  /** All values, row by row. Call update() after changing them. */
  readonly values: ArrayLike<number>
  alphas: ArrayLike<number> | null
  flipVertically: boolean
  flipHorizontally: boolean
  cellLabels: HeatmapOptions['cellLabels']
  private _x: Range
  private _y: Range
  private _colormap: Colormap
  private _range: Range | null
  private _smooth: boolean
  private _opacity: number
  private autoRange: Range | null = null
  /** One pixel per cell, row 0 first */
  private raster: Raster | null = null
  /** The color range used in `raster`; null = all colors are out of date */
  private painted: Range | null = null
  /** Bitmap in screen pixels, for log axes and very large matrices */
  private screen: Raster | null = null

  constructor(opts: HeatmapOptions) {
    super(opts)
    const m = toMatrix(opts)
    this.values = m.data
    this.rows = m.rows
    this.columns = m.columns
    this._x = opts.x ?? [-0.5, m.columns - 0.5]
    this._y = opts.y ?? [-0.5, m.rows - 0.5]
    this.flipVertically = opts.flipVertically ?? false
    this.flipHorizontally = opts.flipHorizontally ?? false
    this._colormap = resolveColormap(opts.colormap ?? 'viridis')
    this._range = opts.range ?? null
    this._smooth = opts.smooth ?? false
    this._opacity = opts.opacity ?? 1
    this.alphas = opts.alphas ?? null
    if (this.alphas && this.alphas.length !== this.values.length) throw new Error('alphas and values must have the same length')
    this.cellLabels = opts.cellLabels ?? false
    this.paddingX = 0
    this.paddingY = 0
  }

  protected defaultColor() { return '#888888' }

  get count() { return this.values.length }

  /** Outer edges in data coordinates */
  get x(): Range { return this._x }
  set x(v: Range) { this._x = v; this.notify() }
  get y(): Range { return this._y }
  set y(v: Range) { this._y = v; this.notify() }
  get smooth() { return this._smooth }
  set smooth(v: boolean) { this._smooth = v; this.notify() }
  get opacity() { return this._opacity }
  set opacity(v: number) { this._opacity = v; this.notify() }

  get colormap(): Colormap { return this._colormap }
  set colormap(c: Colormap | ColormapName) {
    this._colormap = resolveColormap(c)
    this.painted = null
    this.notify()
  }

  /** Fixed color range, or null to use the smallest and the largest value */
  get range(): Range | null { return this._range }
  set range(r: Range | null) {
    this._range = r
    this.notify()
  }

  getColorRange(): Range {
    const r = this._range ?? (this.autoRange ??= finiteRange(this.values) ?? [0, 1])
    return r[1] > r[0] ? r : [r[0], r[0] + 1]
  }

  /** Centers of the columns / rows, e.g. to draw contour lines of the same values */
  get xs(): number[] { return this.centers(this._x, this.columns, this.flipHorizontally) }
  get ys(): number[] { return this.centers(this._y, this.rows, !this.flipVertically) }

  private centers([a, b]: Range, n: number, reverse: boolean): number[] {
    const lo = Math.min(a, b), step = Math.abs(b - a) / n
    return Array.from({ length: n }, (_, i) => lo + ((reverse ? n - 1 - i : i) + 0.5) * step)
  }

  // ---- changing the values ----

  /** Call after changing `values` or `alphas` in place */
  update() {
    this.autoRange = null
    this.painted = null
    this.notify()
  }

  /** Replace one row; only its colors are computed again unless the automatic color range changes */
  setRow(row: number, values: ArrayLike<number>) {
    const d = this.writable()
    if (!(row >= 0 && row < this.rows)) throw new Error('row is out of range')
    for (let c = 0; c < this.columns; c++) d[row * this.columns + c] = values[c]
    this.autoRange = null
    if (this.painted) this.paint(this.painted, row, row + 1, 0, this.columns)
    this.notify()
  }

  /** Move everything one column towards column 0 and put new values into the last one (spectrogram) */
  scrollColumn(values: ArrayLike<number>) {
    const d = this.writable(), n = this.columns, px = this.raster?.data
    for (let r = 0; r < this.rows; r++) {
      const a = r * n
      d.copyWithin(a, a + 1, a + n)
      d[a + n - 1] = values[r]
      px?.copyWithin(a * 4, (a + 1) * 4, (a + n) * 4)
    }
    this.autoRange = null
    // alphas belong to a place, not to a value, so they do not move along
    if (this.alphas) this.painted = null
    else if (this.painted) this.paint(this.painted, 0, this.rows, n - 1, n)
    this.notify()
  }

  private writable(): Float32Array {
    if (!('copyWithin' in this.values)) throw new Error('values must be an array or a typed array to be changed')
    return this.values as Float32Array
  }

  /** Color the cells of the given rows and columns in `raster` */
  private paint([lo, hi]: Range, r0: number, r1: number, c0: number, c1: number) {
    const img = this.raster!
    const px = img.data, d = this.values, table = this._colormap.table, alphas = this.alphas
    const k = 256 / (hi - lo)
    for (let r = r0; r < r1; r++) {
      for (let i = r * this.columns + c0, e = r * this.columns + c1; i < e; i++) {
        const v = d[i], o = i * 4
        if (v !== v) {
          px[o] = px[o + 1] = px[o + 2] = px[o + 3] = 0
          continue
        }
        const t = (v - lo) * k
        const j = (t <= 0 ? 0 : t >= 255 ? 255 : t | 0) * 3
        px[o] = table[j]
        px[o + 1] = table[j + 1]
        px[o + 2] = table[j + 2]
        px[o + 3] = alphas ? alphas[i] * 255 : 255
      }
    }
    img.update()
  }

  // ---- ranges ----

  private extent(e: Range, n: number, positive?: boolean): Range {
    let lo = Math.min(e[0], e[1])
    const hi = Math.max(e[0], e[1])
    if (positive && lo <= 0 && hi > 0) {
      // log axis: start at the first cell edge above 0
      const step = (hi - lo) / n
      lo += (Math.floor(-lo / step + 1e-9) + 1) * step
      if (lo >= hi) lo = hi / 10
    }
    return [lo, hi]
  }
  getXRange(_within?: Range, positive?: boolean): Range { return this.extent(this._x, this.columns, positive) }
  getYRange(_within?: Range, positive?: boolean): Range { return this.extent(this._y, this.rows, positive) }

  /** The cell at a position in data coordinates, or null */
  cellAt(x: number, y: number): { row: number; column: number; value: number } | null {
    const u = this.columnAt(x), w = this.rowAt(y)
    if (!(u >= 0 && u < this.columns && w >= 0 && w < this.rows)) return null
    const row = Math.floor(w), column = Math.floor(u)
    return { row, column, value: this.values[row * this.columns + column] }
  }

  /** Position in columns / rows, counted from the edge of column 0 / row 0 */
  private columnAt(x: number): number {
    const lo = Math.min(...this._x), hi = Math.max(...this._x)
    const t = (x - lo) / (hi - lo)
    return (this.flipHorizontally ? 1 - t : t) * this.columns
  }
  private rowAt(y: number): number {
    const lo = Math.min(...this._y), hi = Math.max(...this._y)
    const t = (y - lo) / (hi - lo)
    return (this.flipVertically ? t : 1 - t) * this.rows
  }

  nearest(px: number, py: number, v: View): NearestHit | null {
    const cell = this.cellAt(v.pxToX(px), v.pxToY(py))
    if (!cell) return null
    const x = this.xs[cell.column], y = this.ys[cell.row]
    // anywhere in the cell counts as on it; a center outside the plot area is moved to its edge
    const cx = Math.max(v.left, Math.min(v.left + v.width, v.xToPx(x))), cy = Math.max(v.top, Math.min(v.top + v.height, v.yToPx(y)))
    return { index: cell.row * this.columns + cell.column, x, y, px: cx, py: cy, distance: 0 }
  }

  // ---- drawing ----

  draw(r: Renderer, v: View) {
    this.lastDrawnPoints = 0
    if (this.values.length === 0) return
    const range = this.getColorRange()
    const [xa, xb] = this.flipHorizontally ? [Math.max(...this._x), Math.min(...this._x)] : [Math.min(...this._x), Math.max(...this._x)]
    const [ya, yb] = this.flipVertically ? [Math.min(...this._y), Math.max(...this._y)] : [Math.max(...this._y), Math.min(...this._y)]
    if (v.linearX && v.linearY && this.columns <= MAX_TEXTURE && this.rows <= MAX_TEXTURE) {
      this.raster ??= new Raster(this.columns, this.rows)
      if (!this.painted || this.painted[0] !== range[0] || this.painted[1] !== range[1]) {
        this.paint(range, 0, this.rows, 0, this.columns)
        this.painted = [range[0], range[1]]
      }
      // the bitmap is mirrored by itself when the pixels run the other way (inverted axes)
      const x = v.xToPx(xa), y = v.yToPx(ya)
      r.image(this.raster, x, y, v.xToPx(xb) - x, v.yToPx(yb) - y, this._smooth, this._opacity)
    } else this.drawByPixel(r, v, range)
    this.lastDrawnPoints = this.values.length
    if (this.cellLabels) this.drawLabels(v, range)
  }

  /** Look up the cell of every pixel on screen: works for any scale and any size */
  private drawByPixel(r: Renderer, v: View, [lo, hi]: Range) {
    const w = Math.max(1, Math.ceil(v.width)), h = Math.max(1, Math.ceil(v.height))
    if (this.screen?.width !== w || this.screen.height !== h) this.screen = new Raster(w, h)
    const px = this.screen.data, d = this.values, n = this.columns, table = this._colormap.table
    const smooth = this._smooth, alphas = this.alphas
    const k = 256 / (hi - lo)
    const cols = Float64Array.from({ length: w }, (_, i) => this.columnAt(v.pxToX(v.left + i + 0.5)))
    const clampTo = (i: number, max: number) => (i < 0 ? 0 : i > max ? max : i)
    for (let j = 0, o = 0; j < h; j++) {
      const row = this.rowAt(v.pxToY(v.top + j + 0.5))
      const inside = row >= 0 && row < this.rows
      const a = Math.floor(row) * n
      // for smooth: the 2 rows whose centers surround this pixel
      const r0 = clampTo(Math.floor(row - 0.5), this.rows - 1) * n, r1 = clampTo(Math.floor(row + 0.5), this.rows - 1) * n
      const fy = row - 0.5 - Math.floor(row - 0.5)
      for (let i = 0; i < w; i++, o += 4) {
        const c = cols[i]
        if (!inside || !(c >= 0 && c < n)) {
          px[o + 3] = 0
          continue
        }
        const at = a + Math.floor(c)
        let val = d[at]
        if (smooth && val === val) {
          const c0 = clampTo(Math.floor(c - 0.5), n - 1), c1 = clampTo(Math.floor(c + 0.5), n - 1)
          const fx = c - 0.5 - Math.floor(c - 0.5)
          const s = (d[r0 + c0] * (1 - fx) + d[r0 + c1] * fx) * (1 - fy) + (d[r1 + c0] * (1 - fx) + d[r1 + c1] * fx) * fy
          if (s === s) val = s
        }
        if (val !== val) {
          px[o + 3] = 0
          continue
        }
        const t = (val - lo) * k
        const m = (t <= 0 ? 0 : t >= 255 ? 255 : t | 0) * 3
        px[o] = table[m]
        px[o + 1] = table[m + 1]
        px[o + 2] = table[m + 2]
        px[o + 3] = alphas ? alphas[at] * 255 : 255
      }
    }
    this.screen.update()
    r.image(this.screen, v.left, v.top, w, h, false, this._opacity)
  }

  private drawLabels(v: View, [lo, hi]: Range) {
    const fmt = typeof this.cellLabels === 'function' ? this.cellLabels : (x: number) => String(+x.toPrecision(3))
    const xs = this.xs, ys = this.ys
    const halfX = Math.abs(this._x[1] - this._x[0]) / this.columns / 2, halfY = Math.abs(this._y[1] - this._y[0]) / this.rows / 2
    const spans = (cs: number[], half: number, toPx: (n: number) => number, from: number, to: number) => {
      const out: { i: number; px: number; size: number }[] = []
      for (let i = 0; i < cs.length && out.length <= MAX_LABELS; i++) {
        const px = toPx(cs[i])
        if (px >= from && px <= to) out.push({ i, px, size: Math.abs(toPx(cs[i] + half) - toPx(cs[i] - half)) })
      }
      return out
    }
    const cols = spans(xs, halfX, v.xToPx, v.left, v.left + v.width)
    const rows = spans(ys, halfY, v.yToPx, v.top, v.top + v.height)
    if (cols.length * rows.length > MAX_LABELS) return
    const table = this._colormap.table, o = this._opacity
    const back = toRgb(v.theme.plotBackground)
    /** Cell color as seen through the opacity */
    const mix = (j: number, c: number) => table[j + c] * o + back[c] * (1 - o)
    for (const row of rows) for (const col of cols) {
      const val = this.values[row.i * this.columns + col.i]
      if (val !== val) continue
      const label = fmt(val, row.i, col.i)
      const s = v.measureText(label)
      if (s.width > col.size - 4 * v.dpr || s.height > row.size) continue
      const j = this._colormap.index((val - lo) / (hi - lo)) * 3
      v.text(label, col.px, row.px, { h: 'center', v: 'middle', color: contrastColor(mix(j, 0), mix(j, 1), mix(j, 2)) })
    }
  }

  getLegendItems(): LegendItem[] {
    return this.name ? [{ label: this.name, fill: { color: this._colormap.color(0.6) } }] : []
  }
}
