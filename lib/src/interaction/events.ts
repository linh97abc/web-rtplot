import type { Axis } from '../axes/Axis.js'
import type { Plot } from '../Plot.js'
import type { Plottable, Range } from '../Plottable.js'
import { nearestPoint, type NearestOptions, type PlotHit } from './nearest.js'

/** A mouse, pen or touch event on a plot. Positions are CSS pixels within the canvas. */
export class PlotMouseEvent {
  readonly plot: Plot
  readonly px: number
  readonly py: number
  /** What is there: the plot area, an axis, or nothing (title, margins) */
  readonly region: 'plot' | Axis | null
  /** 0 = left / touch, 1 = middle, 2 = right; -1 for 'move' and 'leave' */
  readonly button: number
  /** 'click': the item that was clicked, if it offers something to grab */
  readonly item: Plottable | null
  readonly original: MouseEvent
  defaultPrevented = false

  constructor(plot: Plot, px: number, py: number, region: 'plot' | Axis | null, button: number, item: Plottable | null, original: MouseEvent) {
    this.plot = plot
    this.px = px
    this.py = py
    this.region = region
    this.button = button
    this.item = item
    this.original = original
  }

  /** Data coordinates on the primary axes */
  get x() {
    return this.value(this.plot.xAxis)
  }
  get y() {
    return this.value(this.plot.yAxis)
  }

  /** Data coordinate on any axis */
  value(axis: Axis): number {
    return this.plot.valueAt(axis, this.px, this.py)
  }

  /** The data point under the mouse */
  nearest(opts?: NearestOptions): PlotHit | null {
    return nearestPoint(this.plot, this.px, this.py, opts)
  }

  /** 'down', 'wheel' and 'dblclick': the plot does not pan, zoom... in response */
  preventDefault() {
    this.defaultPrevented = true
  }
}

/** Result of dragging a rectangle with the action 'select' */
export interface SelectEvent {
  plot: Plot
  /** The rectangle on the primary axes */
  x: Range
  y: Range
  /** Indices of the points inside, for every visible item that has any */
  items: { item: Plottable; indices: number[] }[]
  original: MouseEvent
}

export interface PlotEvents {
  move: PlotMouseEvent
  leave: PlotMouseEvent
  down: PlotMouseEvent
  /** Any button, pressed and released without moving */
  click: PlotMouseEvent
  dblclick: PlotMouseEvent
  wheel: PlotMouseEvent
  /** A context menu was asked for: right click, long press, or the menu key */
  menu: PlotMouseEvent
  select: SelectEvent
}

export type PlotEventType = keyof PlotEvents
