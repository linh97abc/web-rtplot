import { linearScale, type Scale } from '../../axes/scale.js'
import type { Plot } from '../../Plot.js'
import type { Plottable } from '../../Plottable.js'

/** steps + 1 values from x0 to x1, evenly spaced on screen for the given scale */
export function* sampleRange(x0: number, x1: number, steps: number, scale: Scale): Generator<number> {
  let u0 = scale.forward(x0), u1 = scale.forward(x1), s = scale
  if (!isFinite(u0) || !isFinite(u1)) {
    // the range reaches out of the domain of the scale (≤ 0 on a log axis)
    s = linearScale
    u0 = x0
    u1 = x1
  }
  for (let i = 0; i <= steps; i++) yield i === 0 ? x0 : i === steps ? x1 : s.inverse(u0 + ((u1 - u0) * i) / steps)
}

/** Scale of the X axis an item is drawn on */
export function scaleOf(p: Plottable, plot: Plot | null): Scale {
  return (p.xAxis ?? plot?.xAxis)?.scale ?? linearScale
}
