import type { Axis } from './axes/Axis.js'
import type { TextSize, TextStyle } from './text/text.js'
import type { PlotTheme } from './theme.js'

/** Rectangle in device pixels */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/**
 * What a plottable needs to draw itself: the drawing area plus the mapping of its own pair of axes.
 * All pixel coordinates are device pixels (already multiplied by devicePixelRatio); multiply sizes given
 * in CSS pixels (line widths, marker sizes...) by `dpr`.
 */
export interface View {
  readonly xAxis: Axis
  readonly yAxis: Axis
  /** Axis limits in data units; min < max always holds, also on inverted axes */
  xMin: number
  xMax: number
  yMin: number
  yMax: number
  /** The plot area */
  left: number
  top: number
  width: number
  height: number
  dpr: number
  /** true → xToPx is linear, so equal steps of x are equal steps in pixels */
  linearX: boolean
  linearY: boolean
  /**
   * Distance from the edge of the plot area to the axis line in device pixels. Greater than 0 if other axes are
   * between them, on an edge with several axes.
   */
  xAxisOffset: number
  yAxisOffset: number
  /** Area reserved for this plottable outside the axes (see Plottable.panel), otherwise null */
  panel: Rect | null
  theme: PlotTheme
  /**
   * Data → device pixels. Do not assume that pixels grow with x or shrink with y (inverted axes).
   * On non-linear axes the result is always finite: values that cannot be shown (≤ 0 on a log axis)
   * land far outside the plot area. NaN stays NaN.
   */
  xToPx(x: number): number
  yToPx(y: number): number
  pxToX(px: number): number
  pxToY(py: number): number
  /** Draw text at (x, y) in device pixels. Text always ends up above all graphics. */
  text(str: string, x: number, y: number, style?: TextStyle): void
  /** Size of a text in device pixels, without padding */
  measureText(str: string, font?: string): TextSize
}
