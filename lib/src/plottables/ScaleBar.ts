import type { Axis } from '../axes/Axis.js'
import { DateTimeTicks } from '../axes/DateTimeTicks.js'
import { formatTick, superscript } from '../axes/ticks.js'
import { FloatBuffer, type Renderer } from '../render/Renderer.js'
import type { View } from '../View.js'
import { alignmentFractions, Markup, withAlpha, type Alignment, type MarkupStyle } from './style.js'

export interface ScaleBarOptions extends Omit<MarkupStyle, 'autoscale'> {
  /**
   * Length in data units; true = a round length that suits the zoom level (default); false = no bar for this axis.
   * On a log axis it is a factor: 10 = the length of ×10.
   */
  x?: number | boolean
  y?: number | boolean
  /** Written after the length */
  xUnit?: string
  yUnit?: string
  /** Text for a length, instead of the number and the unit; see siFormat() */
  xFormat?: (length: number) => string
  yFormat?: (length: number) => string
  /** Default 'lower-right' */
  alignment?: Alignment
  /** Distance from the edges of the plot area in CSS pixels (default 10) */
  margin?: number
  /** Largest size of automatic bars in CSS pixels (default 120 and 80), and never more than 40% of the plot area */
  maxWidth?: number
  maxHeight?: number
  /** Thickness of the bars in CSS pixels (default 2) */
  lineWidth?: number
  font?: string
  /** Box behind the bars, '' = none; default: the background of the plot, slightly transparent */
  background?: string
  /** Space inside the box in CSS pixels (default 6, or 0 without a background) */
  padding?: number
}

/** Space between a bar and its label, CSS pixels */
const GAP = 4
const boxes = new FloatBuffer(8)

/** Largest 1, 2 or 5 × 10^n that is not above `max` */
function roundBelow(max: number): number {
  const e = Math.floor(Math.log10(max) + 1e-9), k = (max / 10 ** e) * (1 + 1e-9)
  // 1 / 10^n instead of 10^-n: powers with a negative exponent are not always rounded correctly
  return (k >= 5 ? 5 : k >= 2 ? 2 : 1) * (e < 0 ? 1 / 10 ** -e : 10 ** e)
}

/** Round factor for a log axis: 10, 100, 1000..., 5, 2, or 1.5, 1.2, 1.1, 1.05... */
function roundFactor(max: number): number {
  return max >= 10 ? 10 ** Math.floor(Math.log10(max) + 1e-9) : max >= 5 ? 5 : max >= 2 ? 2 : 1 + roundBelow(max - 1)
}

const S = 1000, MIN = 60 * S, HOUR = 60 * MIN, DAY = 24 * HOUR, YEAR = 365.25 * DAY
/** Units of time in ms and their round multiples. Longer than the last multiple → the next unit. */
const TIME: [unit: string, length: number, counts: number[]][] = [
  ['s', S, [1, 2, 5, 10, 15, 30]], ['min', MIN, [1, 2, 5, 10, 15, 30]], ['h', HOUR, [1, 2, 3, 6, 12]], ['d', DAY, [1, 2, 5, 10, 20, 50, 100, 200]],
]

/** Largest round length of time that is not above `max`, all in ms */
function roundTime(max: number): number {
  max *= 1 + 1e-9
  if (max < S) return roundBelow(max)
  if (max >= YEAR) return roundBelow(max / YEAR) * YEAR
  let best = S
  for (const [, length, counts] of TIME) for (const c of counts) if (c * length <= max) best = c * length
  return best
}

/** 90000 → "1.5 min" */
function timeText(ms: number): string {
  if (ms < S) return siFormat('s')(ms / S)
  let unit = 's', length = S
  for (const [u, l] of [...TIME.map(([u, l]) => [u, l] as const), ['y', YEAR] as const]) if (ms >= l * (1 - 1e-9)) [unit, length] = [u, l]
  return `${+(ms / length).toPrecision(4)} ${unit}`
}

const PREFIXES = ['q', 'r', 'y', 'z', 'a', 'f', 'p', 'n', 'µ', 'm', '', 'k', 'M', 'G', 'T', 'P', 'E', 'Z', 'Y', 'R', 'Q']

/** Format function that writes values with SI prefixes: siFormat('s')(0.0002) = "200 µs" */
export function siFormat(unit: string): (value: number) => string {
  return (value) => {
    const abs = Math.abs(value)
    const k = abs > 0 && abs < Infinity ? Math.max(-10, Math.min(10, Math.floor(Math.log10(abs) / 3 + 1e-9))) : 0
    return `${+(k < 0 ? value * 1000 ** -k : value / 1000 ** k).toPrecision(6)} ${PREFIXES[k + 10]}${unit}`.trim()
  }
}

/**
 * Bars in a corner showing the length of a round number of units (like ScottPlot ScaleBar), as a replacement for the axes:
 * hide those with `xAxis: { visible: false, grid: false }` and the same for `yAxis`. The bars follow every change of
 * the axis limits, and auto-scale ignores them. On an axis with DateTimeTicks they show a time, e.g. "15 min".
 */
export class ScaleBar extends Markup {
  x: number | boolean
  y: number | boolean
  xUnit: string
  yUnit: string
  xFormat: ((length: number) => string) | null
  yFormat: ((length: number) => string) | null
  alignment: Alignment
  margin: number
  maxWidth: number
  maxHeight: number
  lineWidth: number
  font: string | null
  background: string | null
  padding: number | null

  constructor(opts: ScaleBarOptions = {}) {
    super({ layer: 'foreground', zIndex: 900, ...opts, autoscale: false })
    this.x = opts.x ?? true
    this.y = opts.y ?? true
    this.xUnit = opts.xUnit ?? ''
    this.yUnit = opts.yUnit ?? ''
    this.xFormat = opts.xFormat ?? null
    this.yFormat = opts.yFormat ?? null
    this.alignment = opts.alignment ?? 'lower-right'
    this.margin = opts.margin ?? 10
    this.maxWidth = opts.maxWidth ?? 120
    this.maxHeight = opts.maxHeight ?? 80
    this.lineWidth = opts.lineWidth ?? 2
    this.font = opts.font ?? null
    this.background = opts.background ?? null
    this.padding = opts.padding ?? null
  }

  /** Call after changing settings */
  update() { this.notify() }

  getLegendItems() { return [] }

  /** Length in device pixels and text of one bar; null = none. `size` = length of the axis on screen, `most` = limit for automatic bars. */
  private bar(axis: Axis, min: number, max: number, size: number, most: number): { px: number; text: string } | null {
    const horizontal = axis.horizontal
    const want = horizontal ? this.x : this.y, format = horizontal ? this.xFormat : this.yFormat, unit = horizontal ? this.xUnit : this.yUnit
    if (want === false) return null
    let length: number, px: number, text: string
    if (axis.isLog) {
      const perPower = size / (Math.log10(max) - Math.log10(min))
      length = want === true ? roundFactor(10 ** Math.min(300, most / perPower)) : want
      px = Math.log10(length) * perPower
      const e = Math.log10(length)
      text = `×${e >= 5 && Number.isInteger(e) ? `10${superscript(e)}` : +length.toPrecision(12)}`
    } else {
      let perUnit = size / (max - min)
      if (axis.scale.kind !== 'linear') {
        // a scale of the application: what holds in the middle of the axis
        const f = axis.scale.forward, u0 = f(min), u1 = f(max), mid = axis.scale.inverse((u0 + u1) / 2), step = (max - min) * 1e-6
        perUnit = ((f(mid + step) - f(mid)) / step / (u1 - u0)) * size
      }
      const ticks = axis.ticks
      if (ticks instanceof DateTimeTicks && !unit) {
        const ms = ticks.options.unit === 's' ? S : 1
        length = want === true ? roundTime((most / perUnit) * ms) / ms : want
        text = timeText(length * ms)
      } else {
        length = want === true ? roundBelow(most / perUnit) : want
        text = formatTick(length, length) + (unit && ` ${unit}`)
      }
      px = length * perUnit
    }
    // a bar that is cut off or too small to see would be misleading
    if (!(px >= 1 && px <= size)) return null
    return { px, text: format ? format(length) : text }
  }

  draw(r: Renderer, v: View) {
    const d = v.dpr, m = this.margin * d
    const bx = this.bar(v.xAxis, v.xMin, v.xMax, v.width, Math.min(this.maxWidth * d, v.width * 0.4))
    const by = this.bar(v.yAxis, v.yMin, v.yMax, v.height, Math.min(this.maxHeight * d, v.height * 0.4))
    if (!bx && !by) return
    const font = this.font ?? v.theme.font, color = this.colorIn(v), gap = GAP * d
    const line = Math.max(1, Math.round(this.lineWidth * d))
    const background = this.background ?? withAlpha(v.theme.plotBackground, 0.8)
    const pad = (this.padding ?? (background ? 6 : 0)) * d

    // Both bars start at one corner, the one closest to the corner of the plot area; the labels are on the outer side.
    // First everything relative to that corner, with x and y growing along the bars.
    const xText = bx?.text ? v.measureText(bx.text, font) : null, yText = by?.text ? v.measureText(by.text, font) : null
    const w = bx?.px ?? line, h = by?.px ?? line
    let inX = w, outX = 0, inY = h, outY = 0
    if (xText) {
      inX = Math.max(inX, (w + xText.width) / 2)
      outX = Math.max(0, (xText.width - w) / 2)
      outY = gap + xText.height
    }
    if (yText) {
      inY = Math.max(inY, (h + yText.height) / 2)
      outY = Math.max(outY, (yText.height - h) / 2)
      outX = Math.max(outX, gap + yText.width)
    }
    const [fx, fy] = alignmentFractions(this.alignment)
    const sx = fx === 0 ? 1 : -1, sy = fy === 0 ? 1 : -1
    const boxW = inX + outX + 2 * pad, boxH = inY + outY + 2 * pad
    const left = v.left + m + (v.width - 2 * m - boxW) * fx, top = v.top + m + (v.height - 2 * m - boxH) * fy
    const cx = Math.round(sx > 0 ? left + pad + outX : left + boxW - pad - outX)
    const cy = Math.round(sy > 0 ? top + pad + outY : top + boxH - pad - outY)

    if (background) r.fillRect(left, top, boxW, boxH, background)
    boxes.reset()
    if (bx) boxes.push4(sx > 0 ? cx : cx - bx.px, sy > 0 ? cy : cy - line, bx.px, line)
    // starts next to the other bar, so a semi-transparent color is even
    const from = bx ? Math.min(line, h) : 0
    if (by) boxes.push4(sx > 0 ? cx : cx - line, sy > 0 ? cy + from : cy - h, line, h - from)
    r.rects(boxes.data, boxes.length / 4, color)
    if (xText) v.text(bx!.text, cx + (sx * w) / 2, cy - sy * gap, { color, font, h: 'center', v: sy > 0 ? 'bottom' : 'top' })
    if (yText) v.text(by!.text, cx - sx * gap, cy + (sy * h) / 2, { color, font, h: sx > 0 ? 'right' : 'left', v: 'middle' })
  }
}
