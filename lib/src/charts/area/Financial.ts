import { niceTicks, type TickContext, type TickGenerator, type TickSet } from '../../axes/ticks.js'
import { BasePlottable, type LegendItem, type NearestHit, type PlottableStyle, type Range } from '../../Plottable.js'
import { FloatBuffer, type Renderer } from '../../render/Renderer.js'
import type { View } from '../../View.js'

/** Prices of one time span */
export interface PriceBar {
  /** Position on the X axis; a Date becomes milliseconds since 1970 */
  time: number | Date
  open: number
  high: number
  low: number
  close: number
}

export interface FinancialOptions extends PlottableStyle {
  /** In order of time */
  bars: readonly PriceBar[]
  /** Place the bars at 0, 1, 2... so times without trading leave no gap. Use indexTicks() to label them. */
  gapless?: boolean
  /** Width in X units; default: 80% of the smallest distance between two bars */
  barWidth?: number
  upColor?: string
  downColor?: string
  /** Width of the thin lines in CSS pixels (default 1) */
  lineWidth?: number
}

const upLines = new FloatBuffer(4096), downLines = new FloatBuffer(4096)
const upRects = new FloatBuffer(4096), downRects = new FloatBuffer(4096)

const timeOf = (b: PriceBar) => +b.time

/** Base of the price charts */
export abstract class Financial extends BasePlottable {
  /** Call update() after changing the bars in place, or use append() / updateLast() */
  readonly bars: PriceBar[]
  readonly gapless: boolean
  barWidth: number | null
  upColor: string
  downColor: string
  lineWidth: number
  /** Smallest distance between two bars; 0 = not known (yet) */
  private spacing = 0

  constructor(opts: FinancialOptions) {
    super(opts)
    this.bars = [...opts.bars]
    this.gapless = opts.gapless ?? false
    this.barWidth = opts.barWidth ?? null
    this.upColor = opts.upColor ?? '#26a69a'
    this.downColor = opts.downColor ?? '#ef5350'
    this.lineWidth = opts.lineWidth ?? 1
  }

  protected defaultColor() { return '#26a69a' }

  get count() { return this.bars.length }

  update() {
    this.spacing = 0
    this.notify()
  }

  append(bar: PriceBar) {
    this.bars.push(bar)
    const n = this.bars.length
    if (this.spacing > 0) {
      const d = timeOf(bar) - timeOf(this.bars[n - 2])
      if (d > 0) this.spacing = Math.min(this.spacing, d)
    }
    this.notify()
  }

  /** Change the newest bar. With only a price, it becomes the close and extends high / low as needed. */
  updateLast(change: number | Partial<PriceBar>) {
    const n = this.bars.length
    if (n === 0) return
    const last = this.bars[n - 1]
    this.bars[n - 1] = typeof change === 'number'
      ? { ...last, close: change, high: Math.max(last.high, change), low: Math.min(last.low, change) }
      : { ...last, ...change }
    this.notify()
  }

  /** X position of each bar, e.g. for lines drawn over the bars */
  get xs(): Float64Array<ArrayBuffer> { return Float64Array.from(this.bars, (b, i) => (this.gapless ? i : timeOf(b))) }
  get closes(): Float64Array<ArrayBuffer> { return Float64Array.from(this.bars, (b) => b.close) }

  protected xAt(i: number) { return this.gapless ? i : timeOf(this.bars[i]) }

  private indexCeil(x: number): number {
    let lo = 0, hi = this.bars.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (this.xAt(mid) < x) lo = mid + 1
      else hi = mid
    }
    return lo
  }

  /** Width of a bar in X units */
  get width(): number {
    if (this.barWidth !== null) return this.barWidth
    if (this.gapless) return 0.8
    if (!(this.spacing > 0)) {
      let s = Infinity
      for (let i = 1; i < this.bars.length; i++) {
        const d = timeOf(this.bars[i]) - timeOf(this.bars[i - 1])
        if (d > 0 && d < s) s = d
      }
      // with fewer than 2 bars this is a guess: do not keep it
      if (!isFinite(s)) return 0.8
      this.spacing = s
    }
    return this.spacing * 0.8
  }

  /** Bars that are at least partly inside a range */
  private span(x0: number, x1: number): [number, number] {
    const half = this.width / 2
    return [this.indexCeil(x0 - half), Math.min(this.bars.length, this.indexCeil(x1 + half))]
  }

  getXRange(): Range | null {
    const n = this.bars.length, half = this.width / 2
    return n > 0 ? [this.xAt(0) - half, this.xAt(n - 1) + half] : null
  }

  getYRange(within?: Range): Range | null {
    const [a, b] = within ? this.span(...within) : [0, this.bars.length]
    let lo = Infinity, hi = -Infinity
    for (let i = a; i < b; i++) {
      const q = this.bars[i]
      if (q.low < lo) lo = q.low
      if (q.high > hi) hi = q.high
    }
    return lo <= hi ? [lo, hi] : null
  }

  nearest(px: number, py: number, v: View): NearestHit | null {
    const i = Math.min(this.bars.length - 1, Math.max(0, this.indexCeil(v.pxToX(px))))
    let best: NearestHit | null = null
    for (let k = Math.max(0, i - 1); k <= i; k++) {
      const b = this.bars[k]
      if (!b) continue
      const cx = v.xToPx(this.xAt(k)), top = v.yToPx(b.high), bot = v.yToPx(b.low)
      const cy = v.yToPx(b.close)
      // anywhere on the bar counts as on the bar
      const dy = Math.max(0, Math.min(top, bot) - py, py - Math.max(top, bot))
      const distance = Math.hypot(cx - px, dy)
      if (!best || distance < best.distance) best = { index: k, x: this.xAt(k), y: b.close, px: cx, py: cy, distance }
    }
    return best
  }

  draw(r: Renderer, v: View) {
    const [i0, i1] = this.span(v.xMin, v.xMax)
    this.lastDrawnPoints = 0
    if (i1 <= i0) return
    for (const b of [upLines, downLines, upRects, downRects]) b.reset()
    // more bars than pixels: merge neighbors into longer time spans (always the same ones, so nothing flickers)
    const px = Math.abs(v.xToPx(this.xAt(i1 - 1)) - v.xToPx(this.xAt(i0))) || 1
    const perPx = (i1 - i0 - 1) / px
    const size = perPx > 0.5 ? 2 ** Math.ceil(Math.log2(perPx * 2)) : 1
    const lw = Math.max(1, Math.round(this.lineWidth * v.dpr))
    const half = this.width / 2
    let n = 0
    for (let k = Math.floor(i0 / size) * size; k < i1; k += size) {
      const a = Math.max(0, k), e = Math.min(this.bars.length, k + size) - 1
      const { open } = this.bars[a], { close } = this.bars[e]
      let { high, low } = this.bars[a]
      for (let i = a + 1; i <= e; i++) {
        high = Math.max(high, this.bars[i].high)
        low = Math.min(low, this.bars[i].low)
      }
      const x = (this.xAt(a) + this.xAt(e)) / 2
      const up = close >= open
      const c = v.xToPx(x)
      const w = size > 1 ? 1 : Math.abs(v.xToPx(x + half) - v.xToPx(x - half))
      this.bar(up ? upLines : downLines, up ? upRects : downRects, c, w, v.yToPx(open), v.yToPx(high), v.yToPx(low), v.yToPx(close), lw)
      n++
    }
    r.rects(upLines.data, upLines.length / 4, this.upColor)
    r.rects(downLines.data, downLines.length / 4, this.downColor)
    r.rects(upRects.data, upRects.length / 4, this.upColor)
    r.rects(downRects.data, downRects.length / 4, this.downColor)
    this.lastDrawnPoints = n
  }

  /** Add the rectangles of one bar; all positions are device pixels, `x` is the center */
  protected abstract bar(lines: FloatBuffer, rects: FloatBuffer, x: number, w: number, open: number, high: number, low: number, close: number, lw: number): void

  getLegendItems(): LegendItem[] {
    return this.name ? [{ label: this.name, fill: { color: this.upColor } }] : []
  }

  /** Tick labels for gapless bars: shows the time of the bar at each tick */
  indexTicks(format?: (time: number, previous: number | null) => string): TickGenerator {
    return new IndexTicks(this.bars, format)
  }
}

/** Rectangle covering a vertical line, on whole pixels */
function vertical(to: FloatBuffer, x: number, y0: number, y1: number, lw: number) {
  const top = Math.round(Math.min(y0, y1))
  to.push4(Math.round(x - lw / 2), top, lw, Math.max(1, Math.round(Math.max(y0, y1)) - top))
}

/** Candlestick chart: a box from open to close, a line from low to high */
export class CandlestickSeries extends Financial {
  protected bar(lines: FloatBuffer, rects: FloatBuffer, x: number, w: number, open: number, high: number, low: number, close: number, lw: number) {
    vertical(lines, x, high, low, lw)
    if (w < lw + 2) return
    // same number of pixels on both sides of the line
    const side = Math.max(1, Math.round((w - lw) / 2)), top = Math.round(Math.min(open, close))
    rects.push4(Math.round(x - lw / 2) - side, top, lw + 2 * side, Math.max(lw, Math.round(Math.max(open, close)) - top))
  }
}

/** OHLC chart: a line from low to high with a tick on the left for open and on the right for close */
export class OhlcSeries extends Financial {
  protected bar(lines: FloatBuffer, rects: FloatBuffer, x: number, w: number, open: number, high: number, low: number, close: number, lw: number) {
    vertical(lines, x, high, low, lw)
    if (w < lw + 2) return
    const left = Math.round(x - lw / 2), side = Math.max(1, Math.round((w - lw) / 2))
    rects.push4(left - side, Math.round(open - lw / 2), side, lw)
    rects.push4(left + lw, Math.round(close - lw / 2), side, lw)
  }
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Date, plus the time of day when it is not midnight; the year only when it changes */
function defaultTimeLabel(time: number, previous: number | null): string {
  const d = new Date(time), p = previous === null ? null : new Date(previous)
  const date = `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  const day = !p || p.getFullYear() !== d.getFullYear() ? `${d.getFullYear()}-${date}` : date
  if (d.getHours() === 0 && d.getMinutes() === 0) return day
  const clock = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  return p && p.toDateString() === d.toDateString() ? clock : `${clock}\n${day}`
}

class IndexTicks implements TickGenerator {
  private bars: readonly PriceBar[]
  private label: (time: number, previous: number | null) => string

  constructor(bars: readonly PriceBar[], label = defaultTimeLabel) {
    this.bars = bars
    this.label = label
  }

  generate(ctx: TickContext): TickSet {
    const { bars } = this
    const { ticks } = niceTicks(ctx.min, ctx.max, Math.max(2, Math.floor(ctx.length / 90)))
    let previous: number | null = null
    const out = []
    for (const value of ticks) {
      const b = Number.isInteger(value) ? bars[value] : undefined
      if (!b) continue
      out.push({ value, label: this.label(timeOf(b), previous), major: true })
      previous = timeOf(b)
    }
    return {
      ticks: out,
      format: (v) => {
        const b = bars[Math.round(v)]
        return b ? this.label(timeOf(b), null).replace('\n', ' ') : ''
      },
    }
  }
}
