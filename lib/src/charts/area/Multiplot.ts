import { computeLayout, type Margins } from '../../axes/layout.js'
import { download, toCanvas, toSvg, type ExportOptions, type ImageOptions } from '../../export/export.js'
import { LinkGroup } from '../../LinkGroup.js'
import { Plot, type PlotOptions } from '../../Plot.js'
import { dataRange, isGone, SharedRange } from './sharing.js'
import { resizeTracks } from './tracks.js'

/** Place of one plot: a cell of the grid (may span several), or a free rectangle */
export type MultiplotCell =
  | { row: number; column: number; rowSpan?: number; columnSpan?: number }
  /** Fractions 0..1 of the container */
  | { x: number; y: number; width: number; height: number }

export interface MultiplotOptions {
  rows?: number
  columns?: number
  /** Relative heights / widths (default: all the same) */
  rowHeights?: readonly number[]
  columnWidths?: readonly number[]
  /** One entry per plot. Default: one plot in every cell of the grid, row by row */
  cells?: readonly MultiplotCell[]
  /** Space between the plots in CSS pixels (default 0) */
  gap?: number
  /**
   * Plots that share an axis pan and zoom together and are auto-scaled to the data of all of them.
   * true: plots above each other (x) / next to each other (y); 'all': every plot
   */
  shareX?: boolean | 'all'
  shareY?: boolean | 'all'
  /**
   * Hide the X axis of plots that share it with a plot directly below, and the Y axis of those that share it
   * with a plot to the left, and put them close together (default false)
   */
  collapse?: boolean
  /** Line up the plot areas of neighboring plots (default true) */
  align?: boolean
  /** Rows and columns can be resized with the mouse (default true) */
  resizable?: boolean
  /** Options of every plot, or a function of its position */
  plot?: PlotOptions | ((index: number) => PlotOptions)
  /** Creates the plots (default: new Plot). Plots made this way are not destroyed by Multiplot.destroy(). */
  createPlot?: (el: HTMLElement, opts: PlotOptions) => Plot
}

const SIDES = ['left', 'right', 'top', 'bottom'] as const
type Side = (typeof SIDES)[number]
const MAX_WEBGL = 8

/** Position in fractions of the container */
interface Box {
  left: number
  right: number
  top: number
  bottom: number
}

/** Plots that share one axis */
interface Share {
  horizontal: boolean
  plots: Plot[]
  link: LinkGroup
  items: SharedRange[]
  /** Data range of each plot in its last frame */
  seen: Map<Plot, string>
}

/**
 * Several plots in one element: rows and columns, cells that span several of them, or free rectangles
 * (like ScottPlot Multiplot). Each one is a normal Plot, see `plots`.
 */
export class Multiplot {
  readonly container: HTMLElement
  readonly plots: Plot[] = []
  readonly rows: number
  readonly columns: number
  private cells: MultiplotCell[]
  private heights: number[]
  private widths: number[]
  private opts: MultiplotOptions
  private root: HTMLDivElement
  private hosts: HTMLDivElement[] = []
  private boxes: Box[] = []
  /** Margins asked for by the user / needed by the axes / in use */
  private fixed: Partial<Margins>[] = []
  private natural: (Margins | null)[] = []
  private shares: Share[] = []
  /** Puts back what was changed in plots that outlive the Multiplot */
  private undo: (() => void)[] = []
  private dividers: { el: HTMLDivElement; horizontal: boolean; index: number }[] = []
  private offs: (() => void)[] = []
  private aligning = false
  private destroyed = false

  constructor(container: HTMLElement, opts: MultiplotOptions = {}) {
    this.container = container
    this.opts = opts
    const grid = opts.cells?.filter((c) => 'row' in c) ?? []
    this.rows = opts.rows ?? Math.max(1, ...grid.map((c) => c.row + (c.rowSpan ?? 1)))
    this.columns = opts.columns ?? Math.max(1, ...grid.map((c) => c.column + (c.columnSpan ?? 1)))
    this.heights = tracks(opts.rowHeights, this.rows, 'rowHeights')
    this.widths = tracks(opts.columnWidths, this.columns, 'columnWidths')
    this.cells = opts.cells ? [...opts.cells]
      : Array.from({ length: this.rows * this.columns }, (_, i) => ({ row: Math.floor(i / this.columns), column: i % this.columns }))
    this.boxes = this.cells.map((c) => this.boxOf(c))

    this.root = document.createElement('div')
    Object.assign(this.root.style, { position: 'absolute', inset: '0' })
    if (getComputedStyle(container).position === 'static') container.style.position = 'relative'
    container.appendChild(this.root)
    this.hosts = this.cells.map(() => {
      const el = document.createElement('div')
      Object.assign(el.style, { position: 'absolute', overflow: 'hidden' })
      return this.root.appendChild(el)
    })
    this.place()

    const create = opts.createPlot ?? ((el: HTMLElement, o: PlotOptions) => new Plot(el, o))
    this.hosts.forEach((el, i) => {
      const o = { ...(typeof opts.plot === 'function' ? opts.plot(i) : opts.plot) }
      // browsers only keep about 16 WebGL contexts per page
      if (this.hosts.length > MAX_WEBGL) o.renderer ??= 'canvas2d'
      this.plots.push(create(el, o))
      this.fixed.push({ ...o.margins })
      const p = this.plots[i], { margins } = p
      this.undo.push(() => (p.margins = margins))
      this.natural.push(null)
    })
    this.share(true, opts.shareX)
    this.share(false, opts.shareY)
    this.plots.forEach((p, i) => this.offs.push(p.onRender(() => this.rendered(i))))
    if (opts.resizable ?? true) this.addDividers()
    this.plots.forEach((_, i) => this.rendered(i))
  }

  /** The plot in a cell of the grid */
  at(row: number, column: number): Plot | undefined {
    return this.plots[this.cells.findIndex((c) => 'row' in c &&
      row >= c.row && row < c.row + (c.rowSpan ?? 1) && column >= c.column && column < c.column + (c.columnSpan ?? 1))]
  }

  /** Position of each plot in CSS pixels within the container, e.g. to draw all of them into one image */
  get rects(): { x: number; y: number; width: number; height: number }[] {
    return this.hosts.map((h) => ({ x: h.offsetLeft, y: h.offsetTop, width: h.offsetWidth, height: h.offsetHeight }))
  }

  /** Relative sizes; assign to change them */
  get rowHeights(): readonly number[] { return this.heights }
  set rowHeights(v: readonly number[]) {
    this.heights = tracks(v, this.rows, 'rowHeights')
    this.place()
  }
  get columnWidths(): readonly number[] { return this.widths }
  set columnWidths(v: readonly number[]) {
    this.widths = tracks(v, this.columns, 'columnWidths')
    this.place()
  }

  /** Auto-scale all plots */
  autoScale() {
    for (const p of this.plots) if (!isGone(p)) p.autoScale()
  }

  invalidate() {
    for (const p of this.plots) p.invalidate()
  }

  // ---- export ----

  /** All plots as they are now on one new canvas, at the size on screen. See toCanvas() for single plots. */
  toCanvas(opts: Omit<ExportOptions, 'width' | 'height'> = {}): HTMLCanvasElement {
    const scale = opts.scale ?? (window.devicePixelRatio || 1)
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(this.root.clientWidth * scale)
    canvas.height = Math.round(this.root.clientHeight * scale)
    const g = canvas.getContext('2d')
    if (!g) throw new Error('Canvas 2D is not available')
    if (!opts.transparent) {
      g.fillStyle = (opts.theme ?? this.plots[0].theme).background
      g.fillRect(0, 0, canvas.width, canvas.height)
    }
    this.rects.forEach(({ x, y, width, height }, i) => {
      if (width > 0 && height > 0 && !isGone(this.plots[i])) g.drawImage(toCanvas(this.plots[i], { ...opts, scale, width, height }), Math.round(x * scale), Math.round(y * scale))
    })
    return canvas
  }

  toSvg(opts: Omit<ExportOptions, 'width' | 'height'> = {}): string {
    const w = this.root.clientWidth, h = this.root.clientHeight
    const parts = this.rects.map(({ x, y, width, height }, i) => isGone(this.plots[i]) ? '' : toSvg(this.plots[i], { ...opts, width, height })
      .replace('<svg ', `<svg x="${x}" y="${y}" `)
      .replace(/( id="|url\(#)/g, `$1p${i}-`)) // ids must be unique within the file
    const background = opts.transparent ? '' : `<rect width="${w}" height="${h}" fill="${(opts.theme ?? this.plots[0].theme).background}"/>`
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${background}${parts.join('')}</svg>`
  }

  /** Download as an image, or as SVG if the name ends with .svg */
  async saveImage(filename = 'plots.png', opts: Omit<ImageOptions, 'width' | 'height'> = {}): Promise<void> {
    if (/\.svg$/i.test(filename)) return download(this.toSvg(opts), filename, 'image/svg+xml')
    const type = opts.type ?? (/\.jpe?g$/i.test(filename) ? 'image/jpeg' : /\.webp$/i.test(filename) ? 'image/webp' : 'image/png')
    const blob = await new Promise<Blob | null>((done) => this.toCanvas(opts).toBlob(done, type, opts.quality))
    if (!blob) throw new Error('The browser could not create the image (too large?)')
    download(blob, filename)
  }

  destroy() {
    if (this.destroyed) return
    this.destroyed = true
    for (const off of this.offs) off()
    for (const s of this.shares) {
      s.link.clear()
      for (const item of s.items) item.detach()
    }
    for (const fn of this.undo) fn()
    if (!this.opts.createPlot) for (const p of this.plots) if (!isGone(p)) p.destroy()
    this.root.remove()
  }

  // ---- positions ----

  private boxOf(c: MultiplotCell): Box {
    if (!('row' in c)) return { left: c.x, right: c.x + c.width, top: c.y, bottom: c.y + c.height }
    const edge = (sizes: number[], i: number) => sizes.slice(0, i).reduce((a, b) => a + b, 0)
    return {
      left: edge(this.widths, c.column), right: edge(this.widths, c.column + (c.columnSpan ?? 1)),
      top: edge(this.heights, c.row), bottom: edge(this.heights, c.row + (c.rowSpan ?? 1)),
    }
  }

  private place() {
    this.boxes = this.cells.map((c) => this.boxOf(c))
    const half = (this.opts.gap ?? 0) / 2
    const pct = (f: number, px: number) => `calc(${(f * 100).toFixed(4)}% + ${px}px)`
    this.boxes.forEach((b, i) => {
      const l = near(b.left, 0) ? 0 : half, r = near(b.right, 1) ? 0 : half
      const t = near(b.top, 0) ? 0 : half, m = near(b.bottom, 1) ? 0 : half
      Object.assign(this.hosts[i].style, {
        left: pct(b.left, l), top: pct(b.top, t),
        width: pct(b.right - b.left, -l - r), height: pct(b.bottom - b.top, -t - m),
      })
    })
    for (const d of this.dividers) {
      const at = (d.horizontal ? this.heights : this.widths).slice(0, d.index).reduce((a, b) => a + b, 0)
      d.el.style[d.horizontal ? 'top' : 'left'] = pct(at, -4)
    }
  }

  private addDividers() {
    // only where the edge runs through the whole container without crossing a plot
    const free = (horizontal: boolean, i: number) => this.cells.every((c) => 'row' in c && (horizontal
      ? c.row >= i || c.row + (c.rowSpan ?? 1) <= i
      : c.column >= i || c.column + (c.columnSpan ?? 1) <= i))
    for (const horizontal of [true, false]) {
      for (let index = 1; index < (horizontal ? this.rows : this.columns); index++) {
        if (!free(horizontal, index)) continue
        const el = document.createElement('div')
        Object.assign(el.style, {
          position: 'absolute', zIndex: '1', touchAction: 'none', cursor: horizontal ? 'row-resize' : 'col-resize',
          ...(horizontal ? { left: '0', right: '0', height: '8px' } : { top: '0', bottom: '0', width: '8px' }),
        })
        this.root.appendChild(el)
        this.dividers.push({ el, horizontal, index })
        el.addEventListener('pointerdown', (e) => this.dragDivider(e, el, horizontal, index))
      }
    }
    this.place()
  }

  private dragDivider(e: PointerEvent, el: HTMLDivElement, horizontal: boolean, index: number) {
    if (e.button !== 0) return
    e.preventDefault()
    el.setPointerCapture(e.pointerId)
    const start = horizontal ? e.clientY : e.clientX
    const sizes = horizontal ? this.heights : this.widths
    const total = horizontal ? this.root.clientHeight : this.root.clientWidth
    const move = (m: PointerEvent) => {
      const by = ((horizontal ? m.clientY : m.clientX) - start) / total
      const next = resizeTracks(sizes, index, by, 60 / total)
      if (horizontal) this.heights = next
      else this.widths = next
      this.place()
    }
    const stop = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', stop)
      el.removeEventListener('pointercancel', stop)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', stop)
    el.addEventListener('pointercancel', stop)
  }

  // ---- shared axes ----

  private share(horizontal: boolean, mode: boolean | 'all' | undefined) {
    if (!mode) return
    const groups = new Map<string, number[]>()
    this.boxes.forEach((b, i) => {
      const key = mode === 'all' ? '' : horizontal ? `${b.left.toFixed(4)} ${b.right.toFixed(4)}` : `${b.top.toFixed(4)} ${b.bottom.toFixed(4)}`
      groups.set(key, [...(groups.get(key) ?? []), i])
    })
    for (const members of groups.values()) {
      if (members.length < 2) continue
      const plots = members.map((i) => this.plots[i])
      const s: Share = { horizontal, plots, link: new LinkGroup(), items: [], seen: new Map() }
      for (const p of plots) {
        const others = () => plots.filter((q) => q !== p)
        s.items.push(p.add(new SharedRange(p, horizontal, others, () => {
          s.link.remove(p)
          for (const q of others()) q.invalidate()
        })))
        s.link.add(p, { x: horizontal, y: !horizontal })
      }
      this.shares.push(s)
      if (this.opts.collapse) this.collapse(members, horizontal)
    }
  }

  /** Hide the axes between plots of a group */
  private collapse(members: number[], horizontal: boolean) {
    for (const i of members) {
      const { xAxis, yAxis } = this.plots[i], x = xAxis.visible, y = yAxis.visible
      this.undo.push(() => {
        if (horizontal) xAxis.visible = x
        else yAxis.visible = y
      })
    }
    for (const i of members) for (const k of members) {
      const a = this.boxes[i], b = this.boxes[k]
      if (horizontal && near(a.bottom, b.top) && near(a.left, b.left) && near(a.right, b.right)) {
        this.plots[i].xAxis.visible = false
        this.fixed[i].bottom ??= 4
        if (!this.plots[k].title) this.fixed[k].top ??= 4
      }
      if (!horizontal && near(b.right, a.left) && near(a.top, b.top) && near(a.bottom, b.bottom)) {
        this.plots[i].yAxis.visible = false
        this.fixed[i].left ??= 4
        this.fixed[k].right ??= 4
      }
    }
  }

  /** New data in one plot can change the limits of the others */
  private syncShares(plot: Plot) {
    for (const { horizontal, plots, seen } of this.shares) {
      if (!plots.includes(plot)) continue
      const axis = (p: Plot) => (horizontal ? p.xAxis : p.yAxis)
      const range = String(dataRange([plot], horizontal, axis(plot).isLog))
      if (seen.get(plot) === range) continue
      seen.set(plot, range)
      for (const p of plots) if (p !== plot && axis(p).auto) p.invalidate()
    }
  }

  // ---- aligned plot areas ----

  private rendered(i: number) {
    if (this.destroyed) return
    const plot = this.plots[i]
    this.syncShares(plot)
    if (this.opts.align === false) {
      if (Object.keys(this.fixed[i]).length > 0 && !plot.margins) {
        plot.margins = this.fixed[i]
        plot.invalidate()
      }
      return
    }
    if (this.aligning) return
    this.aligning = true
    try {
      // the space this plot would use on its own
      const inUse = plot.margins
      plot.margins = this.fixed[i]
      const l = computeLayout(plot, plot.layout.width, plot.layout.height, plot.layout.dpr, plot.theme)
      plot.margins = inUse
      this.natural[i] = {
        left: l.plot.x / l.dpr, right: (l.width - l.plot.x - l.plot.w) / l.dpr,
        top: l.plot.y / l.dpr, bottom: (l.height - l.plot.y - l.plot.h) / l.dpr,
      }
      this.plots.forEach((p, k) => {
        if (isGone(p)) return
        const m = this.margins(k)
        if (!m || (p.margins && SIDES.every((s) => Math.abs((p.margins![s] ?? -1) - m[s]) < 0.01))) return
        p.margins = m
        p.render()
      })
    } finally {
      this.aligning = false
    }
  }

  /** The largest margin of all plots that start / end at the same line */
  private margins(k: number): Margins | null {
    if (!this.natural[k]) return null
    const side = (s: Side) => {
      let m = 0
      this.boxes.forEach((b, i) => {
        const n = this.natural[i]
        if (n && !isGone(this.plots[i]) && near(b[s], this.boxes[k][s])) m = Math.max(m, n[s])
      })
      return m
    }
    return { left: side('left'), right: side('right'), top: side('top'), bottom: side('bottom') }
  }
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-4

/** Relative sizes → fractions that add up to 1 */
function tracks(sizes: readonly number[] | undefined, count: number, name: string): number[] {
  if (!sizes) return new Array(count).fill(1 / count)
  if (sizes.length !== count || !sizes.every((s) => s > 0)) throw new Error(`${name} must have ${count} numbers > 0`)
  const sum = sizes.reduce((a, b) => a + b, 0)
  return sizes.map((s) => s / sum)
}
