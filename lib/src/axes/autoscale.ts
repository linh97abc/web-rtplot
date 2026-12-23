import type { Plot } from '../Plot.js'
import type { Padding, Plottable, Range } from '../Plottable.js'
import type { Axis } from './Axis.js'
import type { Layout } from './layout.js'

function union(a: Range | null, b: Range | null): Range | null {
  if (!a || !b) return a ?? b
  return [Math.min(a[0], b[0]), Math.max(a[1], b[1])]
}

const low = (p: Padding) => (typeof p === 'number' ? p : p[0])
const high = (p: Padding) => (typeof p === 'number' ? p : p[1])

/** Update the limits of every axis whose `auto` flag is on. Returns the axes that were set by their view mode. */
export function autoScale(plot: Plot, layout: Layout, now: number): Axis[] {
  const axes = plot.axes.filter((a) => a.auto)
  const followed: Axis[] = []
  if (axes.length === 0) return followed
  const streaming = plot.axes.some((a) => a.viewMode)

  const items = (axis: Axis, independent: boolean) => plot.series.filter((p) => p.visible &&
    (axis.horizontal ? p.xAxis ?? plot.xAxis : p.yAxis ?? plot.yAxis) === axis &&
    (p.independent === (axis.horizontal ? 'x' : 'y')) === independent)

  // only items that have a range count for the padding (a legend or a crosshair must not add any)
  const contributors = new Map<Axis, { item: Plottable; independent: boolean }[]>(axes.map((a) => [a, []]))

  const rangeOf = (axis: Axis, list: Plottable[], independent: boolean) => {
    let r: Range | null = null
    for (const p of list) {
      const other = axis.horizontal ? p.yAxis ?? plot.yAxis : p.xAxis ?? plot.xAxis
      const within: Range | undefined = independent ? undefined : [other.min, other.max]
      const q = axis.horizontal ? p.getXRange(within, axis.isLog) : p.getYRange(within, axis.isLog)
      if (q && q[0] <= q[1] && isFinite(q[0]) && isFinite(q[1])) {
        r = union(r, q)
        contributors.get(axis)!.push({ item: p, independent })
      }
    }
    return r
  }

  const apply = (axis: Axis, [lo, hi]: Range) => {
    if (axis.viewMode) {
      axis.viewMode.update(axis, { range: [lo, hi], now, length: axis.horizontal ? layout.plot.w : layout.plot.h })
      followed.push(axis)
      return
    }
    let padLow = 0, padHigh = 0
    const fixed = axis.horizontal ? plot.xPadding : null
    if (fixed !== null) {
      padLow = low(fixed)
      padHigh = high(fixed)
    } else {
      for (const { item, independent } of contributors.get(axis)!) {
        const pad = (axis.horizontal ? item.paddingX : item.paddingY) ?? (independent ? 0 : plot.yPadding)
        padLow = Math.max(padLow, low(pad))
        padHigh = Math.max(padHigh, high(pad))
      }
    }
    if (streaming && !axis.forceFit) {
      // Streaming: keep the axis as is while the data still fits in view and fills > 50% of the height.
      // Without this hysteresis, every noise peak entering or leaving the window rescales the whole plot → flicker.
      const f = axis.scale.forward
      const cur = f(axis.max) - f(axis.min)
      const span = f(hi) - f(lo) || Math.abs(f(hi)) || 1
      if (cur > 0 && lo >= axis.min && hi <= axis.max && span > cur * 0.5) return
      padLow += 0.1
      padHigh += 0.1
    }
    axis.fit(lo, hi, padLow, padHigh)
  }

  // 1. the independent direction, from all data
  const ranges = new Map<Axis, Range | null>()
  for (const axis of axes) {
    const r = rangeOf(axis, items(axis, true), true)
    ranges.set(axis, r)
    if (r) apply(axis, r)
  }
  // 2. the other direction, from the data in view
  for (const axis of axes) {
    const own = ranges.get(axis)!
    if (axis.viewMode && own) continue
    const r = rangeOf(axis, items(axis, false), false)
    if (r) apply(axis, union(own, r)!)
    if (own || r) axis.forceFit = false
  }
  return followed
}
