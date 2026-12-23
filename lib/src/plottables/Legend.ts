import type { Edge } from '../axes/Axis.js'
import type { Plot } from '../Plot.js'
import { BasePlottable, type DragHandle, type LegendItem, type PanelRequest, type PanelSpace, type Plottable, type PlottableStyle } from '../Plottable.js'
import { drawMarkers } from '../render/markers.js'
import { FloatBuffer, type Renderer } from '../render/Renderer.js'
import { fontSize, measureText } from '../text/text.js'
import type { View } from '../View.js'
import { alignmentFractions, withAlpha, type Alignment } from './style.js'

export interface LegendOptions extends PlottableStyle {
  title?: string
  /** Place within the plot area, or within the panel if `edge` is set (default 'upper-right') */
  alignment?: Alignment
  /** Next to the plot instead of on top of it */
  edge?: Edge | null
  /** Default: horizontal for a panel at the top or bottom, otherwise vertical */
  orientation?: 'vertical' | 'horizontal'
  /** Further entries, after those of the plotted items */
  items?: LegendItem[]
  /** Which plotted items are listed (default: all with a name); () => false leaves only `items` */
  filter?: (p: Plottable) => boolean
  /** Click an entry to show or hide the item (default true) */
  toggle?: boolean
  font?: string
  textColor?: string
  /** '' = none; default: colors of the theme, and none in a panel */
  background?: string
  border?: string
  /** Space inside the box, CSS pixels (default 6) */
  padding?: number
  /** Distance from the edges of the plot area, CSS pixels (default 8) */
  margin?: number
  /** Largest size in CSS pixels before entries continue in a further column / row (default: the space there is) */
  maxWidth?: number
  maxHeight?: number
}

export interface LegendLayout {
  width: number
  height: number
  /** Top left corner of each entry */
  positions: [number, number][]
}

/**
 * Arrange entries of the given widths and one height: vertical fills columns, horizontal fills rows,
 * and a new one starts when the maximum is reached. A maximum too small for even one entry is exceeded.
 */
export function arrangeLegend(widths: number[], height: number, vertical: boolean, max: number, gap: number): LegendLayout {
  const positions: [number, number][] = []
  let w = 0, h = 0
  if (vertical) {
    const rows = Math.max(1, Math.floor(max / height))
    let x = 0
    for (let i = 0; i < widths.length; i += rows) {
      if (i > 0) x += gap
      const col = widths.slice(i, i + rows)
      col.forEach((_, k) => positions.push([x, k * height]))
      x += Math.max(...col)
      h = Math.max(h, col.length * height)
    }
    w = x
  } else {
    let x = 0, y = 0
    for (const width of widths) {
      if (x > 0 && x + width > max) {
        x = 0
        y += height
      }
      positions.push([x, y])
      w = Math.max(w, x + width)
      x += width + gap
      h = y + height
    }
  }
  return { width: w, height: h, positions }
}

const SYMBOL = 22, SYMBOL_GAP = 6, COLUMN_GAP = 14
/** Opacity of entries whose item is hidden */
const HIDDEN_ALPHA = 0.3
const buf = new FloatBuffer(16)

interface Entry extends LegendItem {
  owner: Plottable | null
}

/**
 * Legend drawn as part of the plot, so it is also in exported images. It lists every plottable with a name.
 */
export class Legend extends BasePlottable {
  title: string
  alignment: Alignment
  edge: Edge | null
  orientation: 'vertical' | 'horizontal' | null
  items: LegendItem[]
  filter: ((p: Plottable) => boolean) | null
  toggle: boolean
  font: string | null
  textColor: string | null
  background: string | null
  border: string | null
  padding: number
  margin: number
  maxWidth: number | null
  maxHeight: number | null
  private plot: Plot | null = null

  constructor(opts: LegendOptions = {}) {
    super({ layer: 'foreground', zIndex: 1000, ...opts })
    this.title = opts.title ?? ''
    this.alignment = opts.alignment ?? (opts.edge ? 'upper-left' : 'upper-right')
    this.edge = opts.edge ?? null
    this.orientation = opts.orientation ?? null
    this.items = opts.items ?? []
    this.filter = opts.filter ?? null
    this.toggle = opts.toggle ?? true
    this.font = opts.font ?? null
    this.textColor = opts.textColor ?? null
    this.background = opts.background ?? null
    this.border = opts.border ?? null
    this.padding = opts.padding ?? 6
    this.margin = opts.margin ?? 8
    this.maxWidth = opts.maxWidth ?? null
    this.maxHeight = opts.maxHeight ?? null
    this.clip = false
  }

  protected defaultColor() {
    return ''
  }

  /** A web font that finishes loading changes the size of the texts */
  private onFonts = () => this.notify()

  onAdd(plot: Plot) {
    this.plot = plot
    document.fonts?.addEventListener('loadingdone', this.onFonts)
  }
  onRemove() {
    this.plot = null
    document.fonts?.removeEventListener('loadingdone', this.onFonts)
  }

  private entries(): Entry[] {
    const list: Entry[] = []
    for (const p of this.plot?.series ?? []) {
      if (p === this || (this.filter && !this.filter(p))) continue
      for (const i of p.getLegendItems()) list.push({ ...i, owner: p })
    }
    for (const i of this.items) list.push({ ...i, owner: null })
    return list
  }

  /** Everything in CSS pixels, relative to the top left corner of the box; null = nothing to show */
  private arrange(font: string, availW: number, availH: number) {
    const entries = this.entries()
    if (entries.length === 0) return null
    const vertical = (this.orientation ?? (this.edge === 'top' || this.edge === 'bottom' ? 'horizontal' : 'vertical')) === 'vertical'
    const size = fontSize(font), row = Math.round(size * 1.5)
    const titleFont = `600 ${font.replace(/^(normal|bold|\d{3})\s+/, '')}`
    const titleH = this.title ? row + 2 : 0
    const p = this.padding
    const max = vertical ? (this.maxHeight ?? availH) - titleH - 2 * p : (this.maxWidth ?? availW) - 2 * p
    const widths = entries.map((e) => SYMBOL + SYMBOL_GAP + measureText(e.label, font).width)
    const l = arrangeLegend(widths, row, vertical, max, COLUMN_GAP)
    const width = Math.max(l.width, this.title ? measureText(this.title, titleFont).width : 0)
    return { entries, widths, row, titleH, titleFont, positions: l.positions, width: Math.ceil(width + 2 * p), height: l.height + titleH + 2 * p }
  }

  panel(space: PanelSpace): PanelRequest | null {
    if (!this.edge) return null
    const a = this.arrange(this.font ?? space.theme.font, space.width, space.height)
    if (!a) return null
    return { edge: this.edge, size: this.edge === 'left' || this.edge === 'right' ? a.width : a.height }
  }

  /** Arrangement plus position of the box in device pixels */
  private place(v: View) {
    const d = v.dpr
    if (this.edge && !v.panel) return null
    const m = this.edge ? 0 : this.margin * d
    const area = v.panel ?? { x: v.left, y: v.top, w: v.width, h: v.height }
    const a = this.arrange(this.font ?? v.theme.font, (area.w - 2 * m) / d, (area.h - 2 * m) / d)
    if (!a) return null
    const [fx, fy] = alignmentFractions(this.alignment)
    const x = Math.round(area.x + m + Math.max(0, area.w - 2 * m - a.width * d) * fx)
    const y = Math.round(area.y + m + Math.max(0, area.h - 2 * m - a.height * d) * fy)
    return { ...a, x, y }
  }

  draw(r: Renderer, v: View) {
    const a = this.place(v)
    if (!a) return
    const d = v.dpr, th = v.theme
    const font = this.font ?? th.font, color = this.textColor ?? th.text
    const background = this.background ?? (this.edge ? '' : withAlpha(th.plotBackground, 0.85))
    const border = this.border ?? (this.edge ? '' : th.grid)
    const w = a.width * d, h = a.height * d
    if (background) r.fillRect(a.x, a.y, w, h, background)
    if (border) {
      const x0 = a.x + d / 2, y0 = a.y + d / 2, x1 = a.x + w - d / 2, y1 = a.y + h - d / 2
      buf.reset()
      for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0], [x1, y0]]) buf.push2(x, y)
      r.polyline(buf.data, 6, border, d)
    }
    const left = a.x + this.padding * d, top = a.y + this.padding * d
    if (this.title) v.text(this.title, left, top + (a.row / 2) * d, { color, font: a.titleFont, v: 'middle', clip: false })
    a.entries.forEach((e, i) => {
      const [ex, ey] = a.positions[i]
      const x = left + ex * d, y = top + (a.titleH + ey + a.row / 2) * d
      const dim = (c: string) => (e.owner && !e.owner.visible ? withAlpha(c || color, HIDDEN_ALPHA) : c || color)
      const x1 = x + SYMBOL * d
      if (e.fill) {
        const fh = a.row * 0.6 * d
        r.fillRect(x, y - fh / 2, x1 - x, fh, dim(e.fill.color))
        if (e.fill.border) {
          buf.reset()
          for (const [px, py] of [[x, y - fh / 2], [x1, y - fh / 2], [x1, y + fh / 2], [x, y + fh / 2], [x, y - fh / 2]]) buf.push2(px, py)
          r.polyline(buf.data, 5, dim(e.fill.border), d)
        }
      }
      if (e.line) {
        buf.reset()
        buf.push4(x, y, x1, y)
        // thin lines are hard to recognize by their color
        r.segments(buf.data, 1, dim(e.line.color), Math.max(2, Math.min(6, e.line.width)) * d, e.line.dash?.map((k) => k * d))
      }
      if (e.marker) {
        buf.reset()
        buf.push2((x + x1) / 2, y)
        drawMarkers(r, e.marker.shape ?? 'circle', buf.data, 1, dim(e.marker.color), Math.max(5, Math.min(a.row * 0.8, e.marker.size ?? 6)) * d, 1.5 * d)
      }
      v.text(e.label, x1 + SYMBOL_GAP * d, y, { color: dim(color), font, v: 'middle', clip: false })
    })
  }

  hit(px: number, py: number, v: View): DragHandle | null {
    if (!this.toggle) return null
    const a = this.place(v)
    if (!a || px < a.x || px > a.x + a.width * v.dpr || py < a.y || py > a.y + a.height * v.dpr) return null
    const x = (px - a.x) / v.dpr - this.padding, y = (py - a.y) / v.dpr - this.padding - a.titleH
    const i = a.positions.findIndex(([ex, ey], k) => x >= ex && x <= ex + a.widths[k] && y >= ey && y < ey + a.row)
    const owner = i >= 0 ? a.entries[i].owner : null
    if (!owner) return null
    return { cursor: 'pointer', click: () => (owner.visible = !owner.visible) }
  }
}
