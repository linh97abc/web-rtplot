import type { Axis } from '../../axes/Axis.js'
import type { Plot } from '../../Plot.js'
import { BasePlottable, type LegendItem, type Padding, type Range } from '../../Plottable.js'

/** true once a plot has been destroyed: it no longer takes part in anything */
export const isGone = (p: Plot) => !p.canvas.parentNode

/** The data ranges on the primary X (or Y) axis of the given plots, with the padding each item asks for */
function* ranges(plots: readonly Plot[], horizontal: boolean, positive?: boolean): Generator<{ range: Range; padding: Padding }> {
  for (const plot of plots) {
    if (isGone(plot)) continue
    const main = horizontal ? plot.xAxis : plot.yAxis
    for (const p of plot.series) {
      if (p instanceof SharedRange || !p.visible || ((horizontal ? p.xAxis : p.yAxis) ?? main) !== main) continue
      // like in the auto-scaling of a single plot: the dependent direction covers only what is in view
      const dependent = p.independent !== (horizontal ? 'x' : 'y')
      const other: Axis = horizontal ? p.yAxis ?? plot.yAxis : p.xAxis ?? plot.xAxis
      const within: Range | undefined = dependent ? [other.min, other.max] : undefined
      const range = horizontal ? p.getXRange(within, positive) : p.getYRange(within, positive)
      // items without a range (legend, crosshair...) do not count for the padding either
      if (!range || !(range[0] <= range[1]) || !isFinite(range[0]) || !isFinite(range[1])) continue
      yield { range, padding: (horizontal ? p.paddingX : p.paddingY) ?? (dependent ? plot.yPadding : 0) }
    }
  }
}

/** Range of all data on the primary X (or Y) axis of the given plots */
export function dataRange(plots: readonly Plot[], horizontal: boolean, positive?: boolean): Range | null {
  let lo = Infinity, hi = -Infinity
  for (const { range } of ranges(plots, horizontal, positive)) {
    lo = Math.min(lo, range[0])
    hi = Math.max(hi, range[1])
  }
  return lo <= hi ? [lo, hi] : null
}

/** Invisible item that makes a plot auto-scale to the data of the plots it shares an axis with */
export class SharedRange extends BasePlottable {
  private plot: Plot
  private horizontal: boolean
  private others: () => Plot[]
  private onGone: () => void
  private active = true

  /** `onGone` is called when `plot` is destroyed */
  constructor(plot: Plot, horizontal: boolean, others: () => Plot[], onGone: () => void = () => {}) {
    super()
    this.plot = plot
    this.horizontal = horizontal
    this.others = others
    this.onGone = onGone
    // the padding of the other plots counts too, otherwise the limits would differ
    this.paddingX = 0
    this.paddingY = 0
    Object.defineProperty(this, horizontal ? 'paddingX' : 'paddingY', { get: () => this.padding() })
  }

  protected defaultColor() { return '#888888' }

  /** End the sharing for this plot */
  detach() {
    this.active = false
    this.plot.remove(this)
  }

  onRemove() {
    if (!this.active) return
    if (this.plot.series.includes(this)) {
      // not taken out of the list first: the plot is being destroyed
      this.active = false
      this.onGone()
    } else this.plot.add(this) // plot.clear() must not end the sharing
  }

  private padding(): [number, number] {
    let lo = 0, hi = 0
    for (const { padding: p } of ranges(this.others(), this.horizontal, (this.horizontal ? this.plot.xAxis : this.plot.yAxis).isLog)) {
      lo = Math.max(lo, typeof p === 'number' ? p : p[0])
      hi = Math.max(hi, typeof p === 'number' ? p : p[1])
    }
    return [lo, hi]
  }

  getXRange(_within?: Range, positive?: boolean) { return this.horizontal ? dataRange(this.others(), true, positive) : null }
  getYRange(_within?: Range, positive?: boolean) { return this.horizontal ? null : dataRange(this.others(), false, positive) }
  draw() {}
  getLegendItems(): LegendItem[] { return [] }
}
