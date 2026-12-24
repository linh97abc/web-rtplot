import type { Plot } from '../Plot.js'
import type { Plottable } from '../Plottable.js'
import { SquareUnits } from './SquareUnits.js'

/** Same scale on both axes of an item, for items that must be round. Call in onAdd; the result undoes it, for onRemove. */
export function keepSquare(plot: Plot, item: Plottable): () => void {
  const rule = new SquareUnits({ xAxis: item.xAxis ?? plot.xAxis, yAxis: item.yAxis ?? plot.yAxis })
  plot.rules.push(rule)
  return () => {
    const i = plot.rules.indexOf(rule)
    if (i >= 0) plot.rules.splice(i, 1)
  }
}
