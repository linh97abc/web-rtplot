import type { Axis } from './axes/Axis.js'
import type { Edge } from './axes/Axis.js'
import type { Plot } from './Plot.js'
import type { Renderer } from './render/Renderer.js'
import type { PlotTheme } from './theme.js'
import type { View } from './View.js'
import { nextColor } from './palette.js'

export type Range = [number, number]

/** Fraction of the data range, the same on both sides or [low, high] */
export type Padding = number | [number, number]

/** Drawing order: below the grid, between the grid and the foreground (default), or on top of all data */
export type Layer = 'background' | 'data' | 'foreground'

/** One entry in a legend. The symbol is drawn from the fields that are set. */
export interface LegendItem {
  label: string
  /** Line sample */
  line?: { color: string; width: number; dash?: readonly number[] }
  /** Marker sample; `shape` is a marker shape name */
  marker?: { color: string; shape?: string; size?: number }
  /** Filled box sample */
  fill?: { color: string; border?: string }
}

/** A data point close to the mouse. (px, py) are device pixels. */
export interface NearestHit {
  index: number
  x: number
  y: number
  px: number
  py: number
  /** Distance to the mouse in device pixels */
  distance: number
}

/** Mouse state passed to a DragHandle. x/y are data coordinates on the axes of the plottable. */
export interface DragInfo {
  x: number
  y: number
  startX: number
  startY: number
  /** Device pixels */
  px: number
  py: number
  view: View
  event: PointerEvent
}

/** Something under the mouse that can be dragged and/or clicked */
export interface DragHandle {
  /** CSS cursor while hovering and dragging */
  cursor?: string
  /** Called for every mouse move while dragging. The plot redraws by itself afterwards. */
  drag?(info: DragInfo): void
  /** Called when the button is released after a drag */
  end?(info: DragInfo): void
  /** Called when the button is released without having moved */
  click?(info: DragInfo): void
  /**
   * Called when the drag is given up (Escape): put things back as they were. `info` is the position where it started.
   * Without it, drag() is called with that position, followed by end().
   */
  cancel?(info: DragInfo): void
}

/** What a panel can go by when it chooses its size */
export interface PanelSpace {
  /** Size of the plot area in CSS pixels, as far as it is known yet: panel() is called again if it changes */
  width: number
  height: number
  /** Theme of the drawing, which may be an export */
  theme: PlotTheme
}

/** Request for space outside the axes, e.g. for a colorbar or a legend next to the plot */
export interface PanelRequest {
  edge: Edge
  /** Width (left/right) or height (top/bottom) in CSS pixels */
  size: number
}

/** Anything that can be added to a Plot. Extend BasePlottable instead of implementing this from scratch. */
export interface Plottable {
  /** Shown in the legend; '' = not in the legend */
  name: string
  /** Main color */
  color: string
  visible: boolean
  /** Axes this item belongs to; null = the primary axes of the plot */
  xAxis: Axis | null
  yAxis: Axis | null
  layer: Layer
  /** Order within the layer (higher = on top); equal values keep the order they were added in */
  zIndex: number
  /** Clip graphics to the plot area. Must be false to draw in a panel. */
  clip: boolean
  /** Set by Plot: call it when a redraw is needed */
  onChange: (() => void) | null
  /**
   * The direction auto-scaled first, from all data ('x' for a normal signal, 'y' for a vertical one).
   * The other direction is then fitted to the part of the data that is in view.
   */
  readonly independent: 'x' | 'y'
  /**
   * Space to leave around the data when auto-scaling. Default: 0 in the independent direction and
   * plot.yPadding in the other. The largest padding of all items on an axis wins.
   */
  paddingX?: Padding
  paddingY?: Padding
  /** Number of data points held / drawn in the last frame (for stats) */
  readonly count: number
  readonly lastDrawnPoints: number

  /**
   * Range covered by the data, or null to be ignored by auto-scale.
   * @param within only consider data whose coordinate on the OTHER axis lies in this range (undefined = all data)
   * @param positive the axis is logarithmic: prefer the smallest value > 0 as the lower limit.
   *   It may be ignored; the axis then picks a limit of its own.
   */
  getXRange(within?: Range, positive?: boolean): Range | null
  getYRange(within?: Range, positive?: boolean): Range | null
  draw(r: Renderer, v: View): void
  getLegendItems(): LegendItem[]

  /**
   * Space needed outside the axes, or null. The plot may be drawn at another size or with another theme than on
   * screen, so go by `space` and not by plot.layout or plot.theme.
   */
  panel?(space: PanelSpace): PanelRequest | null
  /** Data point closest to (px, py) in device pixels, or null if there is none nearby worth reporting */
  nearest?(px: number, py: number, v: View): NearestHit | null
  /** What can be grabbed at (px, py) in device pixels, or null to let the plot handle the mouse (pan, zoom...) */
  hit?(px: number, py: number, v: View): DragHandle | null
  /** Indices of the data points inside a rectangle in data coordinates (for selecting points with the mouse) */
  pointsIn?(x: Range, y: Range): number[]
  onAdd?(plot: Plot): void
  onRemove?(plot: Plot): void
}

export interface PlottableStyle {
  name?: string
  color?: string
  visible?: boolean
  xAxis?: Axis | null
  yAxis?: Axis | null
  layer?: Layer
  zIndex?: number
}

export abstract class BasePlottable implements Plottable {
  name: string
  color: string
  xAxis: Axis | null
  yAxis: Axis | null
  layer: Layer
  zIndex: number
  clip = true
  paddingX?: Padding
  paddingY?: Padding
  onChange: (() => void) | null = null
  lastDrawnPoints = 0
  private _visible: boolean

  constructor(style: PlottableStyle = {}) {
    this.name = style.name ?? this.defaultName()
    this.color = style.color ?? this.defaultColor()
    this._visible = style.visible ?? true
    this.xAxis = style.xAxis ?? null
    this.yAxis = style.yAxis ?? null
    this.layer = style.layer ?? 'data'
    this.zIndex = style.zIndex ?? 0
  }

  // called from the constructor: must not use fields of the subclass
  protected defaultName(): string {
    return ''
  }
  /** Takes the next palette color; override for items that should not use one up */
  protected defaultColor(): string {
    return nextColor()
  }

  get visible() {
    return this._visible
  }
  set visible(v: boolean) {
    if (v === this._visible) return
    this._visible = v
    this.notify()
  }

  get independent(): 'x' | 'y' {
    return 'x'
  }

  get count() {
    return 0
  }

  /** Ask for a redraw */
  protected notify() {
    this.onChange?.()
  }

  getXRange(_within?: Range, _positive?: boolean): Range | null {
    return null
  }
  getYRange(_within?: Range, _positive?: boolean): Range | null {
    return null
  }

  abstract draw(r: Renderer, v: View): void

  getLegendItems(): LegendItem[] {
    return this.name ? [{ label: this.name, line: { color: this.color, width: 2 } }] : []
  }
}
