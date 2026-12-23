import type { Axis } from '../axes/Axis.js'
import type { Plot } from '../Plot.js'
import { IndexedSeries } from './IndexedSeries.js'
import type { ViewMode } from './viewModes.js'

/** Series that receives data while it is shown and can control how its axis follows the data */
export abstract class LiveSeries extends IndexedSeries {
  private plot: Plot | null = null
  private mode: ViewMode | null = null

  /** x of the newest sample */
  abstract readonly latestX: number

  /**
   * Set the view mode of the position axis of this series, now or as soon as it is added to a plot,
   * and turn auto-scaling of that axis on.
   */
  protected setViewMode(mode: ViewMode) {
    this.mode = mode
    const axis = this.positionAxis()
    if (axis) {
      axis.viewMode = mode
      axis.auto = true
    }
    this.notify()
  }

  private positionAxis(): Axis | null {
    if (!this.plot) return null
    return this.vertical ? this.yAxis ?? this.plot.yAxis : this.xAxis ?? this.plot.xAxis
  }

  onAdd(plot: Plot) {
    this.plot = plot
    if (this.mode) this.setViewMode(this.mode)
  }

  onRemove() {
    const axis = this.positionAxis()
    if (axis && this.mode && axis.viewMode === this.mode) axis.viewMode = null
    this.plot = null
  }
}
