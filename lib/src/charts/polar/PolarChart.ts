import { niceTicks } from '../../axes/ticks.js'
import type { Plot } from '../../Plot.js'
import { BasePlottable, type PlottableStyle, type Range } from '../../Plottable.js'
import type { Renderer } from '../../render/Renderer.js'
import type { View } from '../../View.js'
import { PolarAxis, type PolarAxisOptions } from './PolarAxis.js'

export interface PolarChartOptions extends Omit<PlottableStyle, 'color' | 'name'> {
  /** Value at the outermost circle. Default: a round number that all values fit in. For live data set it, so the scale is steady. */
  radius?: number | null
  /** Settings of the circles and spokes. Angle 0 is at the top and angles grow clockwise, unless set otherwise here. */
  axis?: Omit<PolarAxisOptions, 'radius' | 'spokes' | keyof PlottableStyle> & { color?: string }
  /** Draw circles and spokes above the data (default false) */
  axisOnTop?: boolean
}

/** Base of charts that bring their own polar axis, with one spoke per value */
export abstract class PolarChart extends BasePlottable {
  /** For styling; call update() afterwards. Its radius, and angles and labels of its spokes are set by the chart. */
  readonly axis: PolarAxis
  radius: number | null
  axisOnTop: boolean

  constructor(opts: PolarChartOptions, axis: PolarAxisOptions) {
    super(opts)
    this.radius = opts.radius ?? null
    this.axisOnTop = opts.axisOnTop ?? false
    this.axis = new PolarAxis({ rotation: 90, clockwise: true, ...axis, ...opts.axis, spokes: 0 })
    this.axis.onChange = () => this.notify()
    this.paddingX = this.paddingY = 0.02
  }

  protected defaultColor() { return '#888888' }

  /** Call after changing values or settings */
  update() { this.notify() }

  onAdd(plot: Plot) {
    this.axis.xAxis = this.xAxis
    this.axis.yAxis = this.yAxis
    this.axis.onAdd(plot)
  }
  onRemove() { this.axis.onRemove() }

  /** Largest value, or 0 */
  protected abstract largest(): number
  /** Bring the spokes in line with the data, with setSpoke() */
  protected abstract placeSpokes(): void
  protected abstract drawData(r: Renderer, v: View): void

  /** Reuses the spokes, so their styles stay and nothing is allocated for live data */
  protected setSpoke(i: number, angle: number, label: string) {
    const s = (this.axis.spokes[i] ??= { angle })
    s.angle = angle
    s.label = label
    return s
  }

  /** Update the axis from the data; returns the largest value */
  private sync(): number {
    const max = this.largest()
    this.placeSpokes()
    if (this.radius !== null) this.axis.radius = this.radius
    else if (max > 0) {
      const { step } = niceTicks(0, max, 5)
      this.axis.radius = Math.ceil(max / step - 1e-9) * step
    } else this.axis.radius = 1
    return max
  }

  private range(horizontal: boolean): Range | null {
    const max = this.sync(), { axis } = this
    const r = horizontal ? axis.getXRange() : axis.getYRange()
    const c = horizontal ? axis.x : axis.y
    if (!r) return max > 0 ? [c - max, c + max] : null
    // values above a fixed radius stay visible
    return [Math.min(r[0], c - max), Math.max(r[1], c + max)]
  }
  getXRange() { return this.range(true) }
  getYRange() { return this.range(false) }

  draw(r: Renderer, v: View) {
    this.sync()
    if (!this.axisOnTop) this.axis.draw(r, v)
    this.drawData(r, v)
    if (this.axisOnTop) this.axis.draw(r, v)
  }
}
