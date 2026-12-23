import type { Plot } from '../Plot.js'
import type { Layer, Plottable } from '../Plottable.js'

/** A data point near a position on the plot. px, py and distance are CSS pixels. */
export interface PlotHit {
  item: Plottable
  index: number
  /** Data coordinates, on the axes of the item */
  x: number
  y: number
  px: number
  py: number
  distance: number
}

export interface NearestOptions {
  /** Largest distance in CSS pixels (default 15) */
  radius?: number
  /** Only consider these items */
  filter?: (item: Plottable) => boolean
}

const LAYER_ORDER: Record<Layer, number> = { background: 0, data: 1, foreground: 2 }

/** The visible items, topmost first */
export function topmostFirst(plot: Plot): Plottable[] {
  return plot.series
    .filter((p) => p.visible)
    .sort((a, b) => LAYER_ORDER[a.layer] - LAYER_ORDER[b.layer] || a.zIndex - b.zIndex)
    .reverse()
}

/** The data point closest to (x, y) in CSS pixels, among all items that can report one. The topmost item wins a tie. */
export function nearestPoint(plot: Plot, x: number, y: number, opts: NearestOptions = {}): PlotHit | null {
  const d = plot.layout.dpr
  const { x: left, y: top, w, h } = plot.layout.plot
  let limit = (opts.radius ?? 15) * d
  let best: PlotHit | null = null
  for (const item of topmostFirst(plot)) {
    if (!item.nearest || (opts.filter && !opts.filter(item))) continue
    const n = item.nearest(x * d, y * d, plot.viewOf(item))
    if (!n || !(best ? n.distance < limit : n.distance <= limit)) continue
    // a point outside the plot area is not on screen
    if (item.clip && (n.px < left - 1 || n.px > left + w + 1 || n.py < top - 1 || n.py > top + h + 1)) continue
    limit = n.distance
    best = { item, index: n.index, x: n.x, y: n.y, px: n.px / d, py: n.py / d, distance: n.distance / d }
  }
  return best
}
