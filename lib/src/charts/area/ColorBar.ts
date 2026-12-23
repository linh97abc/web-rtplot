import type { Edge } from '../../axes/Axis.js'
import { formatTick, niceTicks } from '../../axes/ticks.js'
import { BasePlottable, type LegendItem, type PanelRequest, type PanelSpace, type PlottableStyle } from '../../Plottable.js'
import { Raster } from '../../render/Raster.js'
import { FloatBuffer, type Renderer } from '../../render/Renderer.js'
import { measureText } from '../../text/text.js'
import type { View } from '../../View.js'
import { resolveColormap, type ColorSource, type Colormap, type ColormapName } from './colormaps.js'

export interface ColorBarOptions extends PlottableStyle {
  /** The heatmap, contour lines... whose colors are explained; or a colormap with a range */
  source: ColorSource | { colormap: Colormap | ColormapName; range: [number, number] }
  /** Side of the plot (default 'right') */
  edge?: Edge
  title?: string
  /** Thickness of the bar in CSS pixels (default 16) */
  thickness?: number
  /** Tick positions; default: chosen from the range */
  ticks?: readonly number[]
  format?: (value: number) => string
}

const TICK = 4
const TITLE = 16
const seg = new FloatBuffer(128)

/** Color scale next to the plot (like ScottPlot ColorBar) */
export class ColorBar extends BasePlottable {
  source: ColorBarOptions['source']
  edge: Edge
  title: string
  thickness: number
  ticks: readonly number[] | null
  format: ((value: number) => string) | null
  private img = new Raster(256, 1)
  private imgV = new Raster(1, 256)
  private shown: Colormap | null = null

  constructor(opts: ColorBarOptions) {
    super(opts)
    this.source = opts.source
    this.edge = opts.edge ?? 'right'
    this.title = opts.title ?? ''
    this.thickness = opts.thickness ?? 16
    this.ticks = opts.ticks ?? null
    this.format = opts.format ?? null
    this.clip = false
    // does not take part in auto-scaling
    this.paddingX = 0
    this.paddingY = 0
  }

  protected defaultColor() { return '#888888' }

  private get horizontal() { return this.edge === 'top' || this.edge === 'bottom' }

  private get range(): [number, number] {
    return 'getColorRange' in this.source ? this.source.getColorRange() : this.source.range
  }

  /** `length` in CSS pixels */
  private labels(length: number): { value: number; label: string }[] {
    const [lo, hi] = this.range
    const auto = niceTicks(lo, hi, Math.max(2, Math.floor(length / (this.horizontal ? 70 : 32))))
    const list = this.ticks?.filter((t) => t >= lo && t <= hi) ?? auto.ticks
    const step = auto.step || 1
    return list.map((value) => ({ value, label: this.format ? this.format(value) : this.ticks ? String(value) : formatTick(value, step) }))
  }

  panel(space: PanelSpace): PanelRequest {
    let text = 12
    if (!this.horizontal) {
      for (const t of this.labels(space.height)) text = Math.max(text, measureText(t.label, space.theme.font).width)
      // in steps, so that the plot does not move with every small change of live data
      text = Math.ceil(text / 8) * 8
    }
    return { edge: this.edge, size: this.thickness + TICK + 3 + text + (this.title ? TITLE : 0) }
  }

  draw(r: Renderer, v: View) {
    const p = v.panel
    if (!p) return
    const d = v.dpr, horizontal = this.horizontal
    const map = resolveColormap(this.source.colormap)
    if (map !== this.shown) {
      this.shown = map
      for (let i = 0; i < 256; i++) {
        const j = i * 3, k = (255 - i) * 4
        this.img.data.set([map.table[j], map.table[j + 1], map.table[j + 2], 255], i * 4)
        this.imgV.data.set([map.table[j], map.table[j + 1], map.table[j + 2], 255], k)
      }
      this.img.update()
      this.imgV.update()
    }
    // the bar is on the side of the plot, the labels point away from it
    const dir = this.edge === 'right' || this.edge === 'bottom' ? 1 : -1
    const size = this.thickness * d
    const near = horizontal ? (dir > 0 ? p.y : p.y + p.h) : dir > 0 ? p.x : p.x + p.w
    const end = near + dir * size
    const x = horizontal ? p.x : Math.min(near, end), y = horizontal ? Math.min(near, end) : p.y
    const w = horizontal ? p.w : size, h = horizontal ? size : p.h
    r.image(horizontal ? this.img : this.imgV, x, y, w, h, false)

    seg.reset()
    const o = 0.5 * d
    seg.push4(x + o, y + o, x + w - o, y + o)
    seg.push4(x + w - o, y + o, x + w - o, y + h - o)
    seg.push4(x + w - o, y + h - o, x + o, y + h - o)
    seg.push4(x + o, y + h - o, x + o, y + o)
    const [lo, hi] = this.range
    for (const { value, label } of this.labels((horizontal ? w : h) / d)) {
      const t = (value - lo) / (hi - lo)
      const at = Math.round(horizontal ? x + t * w : y + (1 - t) * h) + 0.5
      const from = end + dir * TICK * d, pos = from + dir * 3 * d
      if (horizontal) {
        seg.push4(at, end, at, from)
        v.text(label, at, pos, { h: 'center', v: dir > 0 ? 'top' : 'bottom', clip: false })
      } else {
        seg.push4(end, at, from, at)
        v.text(label, pos, at, { h: dir > 0 ? 'left' : 'right', v: 'middle', clip: false })
      }
    }
    r.segments(seg.data, seg.length / 4, v.theme.axis, d)
    if (!this.title) return
    if (horizontal) v.text(this.title, x + w / 2, dir > 0 ? p.y + p.h : p.y, { h: 'center', v: dir > 0 ? 'bottom' : 'top', clip: false })
    else {
      const half = v.measureText(this.title).height / 2 + d
      v.text(this.title, dir > 0 ? p.x + p.w - half : p.x + half, y + h / 2, { h: 'center', v: 'middle', rotation: dir > 0 ? 90 : -90, clip: false })
    }
  }

  getLegendItems(): LegendItem[] { return [] }
}
