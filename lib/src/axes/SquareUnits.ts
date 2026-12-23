import type { AxisRule } from '../interaction/rules.js'
import type { Plot } from '../Plot.js'
import type { Axis } from './Axis.js'

/**
 * Keeps one unit on the x axis as long on screen as one unit on the y axis, so circles are round:
 * `plot.rules.push(new SquareUnits())`. When one axis is zoomed, the other one follows around its center.
 * Works on linear axes only.
 */
export class SquareUnits implements AxisRule {
  private xAxis: Axis | null
  private yAxis: Axis | null
  /** Spans and plot size set in the last frame */
  private last = { x: 0, y: 0, w: 0, h: 0 }

  /** Default: the primary axes */
  constructor(axes: { xAxis?: Axis; yAxis?: Axis } = {}) {
    this.xAxis = axes.xAxis ?? null
    this.yAxis = axes.yAxis ?? null
  }

  apply(plot: Plot, exporting = false) {
    const ax = this.xAxis ?? plot.xAxis, ay = this.yAxis ?? plot.yAxis
    const { w, h } = plot.layout.plot
    if (ax.scale.kind !== 'linear' || ay.scale.kind !== 'linear' || !(w > 0 && h > 0)) return
    const x = ax.max - ax.min, y = ay.max - ay.min
    const { last } = this
    const same = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.abs(b)
    // units per pixel
    let k = Math.max(x / w, y / h)
    // an image of another shape shows at least what is on screen
    if (exporting) { /* k as it is */ } else if (ax.auto !== ay.auto) k = ax.auto ? y / h : x / w
    else if (!ax.auto && last.w > 0) {
      const sameX = same(x, last.x), sameY = same(y, last.y)
      if (sameX && sameY) k = last.x / last.w // moved or resized: keep the zoom
      else if (sameX) k = y / h
      else if (sameY) k = x / w
    }
    const set = (a: Axis, span: number) => {
      if (same(a.max - a.min, span)) return
      const c = (a.min + a.max) / 2
      a.min = c - span / 2
      a.max = c + span / 2
    }
    set(ax, k * w)
    set(ay, k * h)
    if (!exporting) this.last = { x: k * w, y: k * h, w, h }
  }
}
