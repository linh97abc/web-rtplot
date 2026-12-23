import { log10Scale, type Scale } from './scale.js'

export interface Tick {
  value: number
  /** '' = no label; may contain \n */
  label: string
  major: boolean
  /** Position in the endless sequence of major ticks; keeps the colors of grid bands in place while panning */
  index?: number
}

export interface TickSet {
  ticks: Tick[]
  /** What has to be applied to all labels, e.g. "×10⁶" or "+1766230000"; shown at the end of the axis */
  note?: string
  /** Format any value on the axis with more digits than the labels have (cursor coordinates) */
  format(v: number): string
}

export interface TickContext {
  /** Axis limits, min < max */
  min: number
  max: number
  scale: Scale
  /** Length of the axis in CSS pixels */
  length: number
  horizontal: boolean
  /** Space a label needs along a horizontal axis (width) or a vertical one (height) in CSS pixels, including rotation */
  measure(text: string): { width: number; height: number }
}

/** Decides where the ticks are and what they say. Assign one to Axis.ticks to replace the default. */
export interface TickGenerator {
  generate(ctx: TickContext): TickSet
}

/** Computes "nice" tick positions (1, 2, 5 × 10^n) for a range of values. */
export function niceTicks(min: number, max: number, maxCount: number): { ticks: number[]; step: number } {
  const span = max - min
  if (!(span > 0) || !isFinite(span) || maxCount < 1) return { ticks: [], step: 0 }
  const step = niceStep(span / maxCount)
  return { ticks: multiples(min, max, step), step }
}

/** Smallest 1, 2 or 5 × 10^n that is not below `rough` */
function niceStep(rough: number): number {
  const mag = Math.pow(10, Math.floor(Math.log10(rough)))
  const norm = rough / mag
  return (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag
}

/** Multiples of `step` in a range */
function multiples(min: number, max: number, step: number): number[] {
  const start = Math.ceil(min / step) * step
  const ticks: number[] = []
  for (let v = start, i = 0; v <= max + step * 1e-9 && i < 1000; i++, v = start + i * step) {
    // steps below the resolution of the numbers give the same value again
    if (v !== ticks[ticks.length - 1]) ticks.push(Math.abs(v) < step * 1e-9 ? 0 : v)
  }
  return ticks
}

const exponent = (v: number) => Math.floor(Math.log10(Math.abs(v)) + 1e-9)

/** Decimals needed to write multiples of `step` (0 for whole numbers) */
function decimalsOf(step: number): number {
  if (!(step > 0) || !isFinite(step)) return 0
  const first = Math.max(0, -exponent(step))
  for (let d = first; d < first + 3; d++) {
    const s = step * 10 ** d
    if (Math.abs(s - Math.round(s)) < 1e-6 * s) return Math.min(d, 20)
  }
  return Math.min(first + 3, 20)
}

function fixed(v: number, decimals: number): string {
  const s = v.toFixed(decimals)
  return s[0] === '-' && !/[1-9]/.test(s) ? s.slice(1) : s // no "-0.00"
}

function scientific(v: number, step: number): string {
  if (v === 0) return '0'
  const digits = step > 0 ? exponent(v) + decimalsOf(step / 10 ** exponent(step)) - exponent(step) : 2
  return v.toExponential(Math.max(0, Math.min(15, digits))).replace('e+', 'e')
}

/**
 * Text of a value with as many digits as multiples of `step` need, so neighboring ticks always differ.
 * Very large and very small values use the shorter one of 1234000 and 1.234e6.
 */
export function formatTick(v: number, step: number): string {
  if (v === 0) return '0'
  if (!isFinite(v)) return String(v)
  const abs = Math.abs(v), decimals = decimalsOf(step)
  if (abs < 1e6 && (abs >= 1e-4 || decimals <= 5)) return fixed(v, Math.min(10, decimals))
  const sci = scientific(v, step)
  if (abs >= 1e21) return sci
  const plain = fixed(v, decimals)
  return sci.length < plain.length ? sci : plain
}

const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹'

/** 6 → "⁶", -12 → "⁻¹²" */
export function superscript(n: number): string {
  return String(n).replace(/\d/g, (c) => SUPERSCRIPT[+c]).replace('-', '⁻')
}

/**
 * How large, tiny or very close numbers are written:
 *  - 'auto': plain while short; otherwise a multiplier (1.2 1.4 ×10⁶) or an offset (20 40 +1766230100) at the end of the axis
 *  - 'plain': complete numbers, with an exponent if that is shorter
 *  - 'scientific': always with an exponent (1.2e6)
 *  - 'multiplier': always with a power of 10 at the end of the axis
 */
export type TickNotation = 'auto' | 'plain' | 'scientific' | 'multiplier'

/** Significant digits up to which 'auto' writes complete numbers */
const MAX_DIGITS = 7

function labelTicks(values: number[], step: number, notation: TickNotation): { labels: string[]; note?: string } {
  const largest = values.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
  if (notation === 'scientific') return { labels: values.map((v) => scientific(v, step)) }
  if (notation === 'plain' || largest === 0 || !(step > 0)) return { labels: values.map((v) => formatTick(v, step)) }

  let offset = 0, k = 0
  if (notation === 'auto' && exponent(largest) - exponent(step) >= MAX_DIGITS) {
    // the values have most of their digits in common: move those to the note
    k = exponent(step) + 2
    const unit = 10 ** k, a = values[0], b = values[values.length - 1]
    offset = (a > 0 ? Math.floor(a / unit) : b < 0 ? Math.ceil(b / unit) : 0) * unit
  }
  const rest = values.map((v) => v - offset)
  const restMax = rest.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
  let e = 0
  if (restMax > 0 && (notation === 'multiplier' || restMax >= 1e6 || restMax < 1e-3)) e = Math.floor(exponent(restMax) / 3) * 3
  const m = 10 ** e, decimals = decimalsOf(step / m)
  const note = [
    e !== 0 ? `×10${superscript(e)}` : '',
    offset !== 0 ? (offset > 0 ? '+' : '') + (Math.abs(offset) < 1e21 ? String(+offset.toPrecision(15)) : scientific(offset, 10 ** k)) : '',
  ].filter(Boolean).join(' ')
  return { labels: rest.map((v) => (v === 0 ? '0' : fixed(v / m, decimals))), note: note || undefined }
}

export interface LinearTicksOptions {
  /** Smallest distance between major ticks in CSS pixels (default 90 on horizontal, 32 on vertical axes) */
  spacing?: number
  /** Largest number of major ticks */
  maxCount?: number
  /** Fixed distance between major ticks in data units. A multiple of it is used when the labels would overlap. */
  interval?: number
  /** Parts each major interval is divided into by minor ticks; true = 4 or 5, depending on the step (default: none) */
  minor?: number | boolean
  /** Text of the labels, replaces `notation`. Return '' for no label. */
  format?: (value: number, step: number) => string
  notation?: TickNotation
}

const clampDigits = (n: number) => (n > 4 ? Math.min(15, Math.ceil(n)) : 4) // NaN → 4

/** Free space between neighboring labels, CSS pixels */
const LABEL_GAP = 10

/** Default for linear axes */
export class LinearTicks implements TickGenerator {
  options: LinearTicksOptions

  constructor(options: LinearTicksOptions = {}) {
    this.options = options
  }

  generate(ctx: TickContext): TickSet {
    const o = this.options
    const { min, max, length } = ctx, span = max - min
    let count = o.spacing ? Math.max(1, Math.floor(length / o.spacing)) : Math.max(3, Math.floor(length / (ctx.horizontal ? 90 : 32)))
    if (o.maxCount) count = Math.min(count, Math.max(1, o.maxCount))
    const pxOf = (step: number) => (step / span) * length

    let step = o.interval ?? 0
    if (o.interval) {
      while (span / step > 500) step *= 10
    } else step = niceTicks(min, max, count).step
    if (!(step > 0)) return { ticks: [], format: (v) => formatTick(v, 0) }
    for (let i = 0; ; i++) {
      const values = multiples(min, max, step)
      const { labels, note } = o.format
        ? { labels: values.map((v) => o.format!(v, step)), note: undefined }
        : labelTicks(values, step, o.notation ?? 'auto')
      const longest = labels.reduce((m, t) => {
        const s = ctx.measure(t)
        return Math.max(m, ctx.horizontal ? s.width + LABEL_GAP : s.height + 1)
      }, 0)
      // labels too long for this spacing → larger step
      if (values.length > 1 && longest > pxOf(step) && i < 8) {
        const k = longest / pxOf(step)
        step = o.interval ? o.interval * niceStep((step / o.interval) * k) : niceStep(step * k * 0.999)
        continue
      }
      const ticks: Tick[] = values.map((value, j) => ({ value, label: labels[j], major: true, index: Math.round(value / step) }))
      const parts = o.minor === true ? (Math.round(step / 10 ** exponent(step)) === 2 ? 4 : 5) : Math.floor(+(o.minor ?? 0))
      if (parts > 1 && pxOf(step) / parts >= 3) {
        // from each major tick on, as counting from 0 is not exact for large values
        const sub = step / parts, eps = sub * 1e-9
        for (const from of values.length > 0 ? [values[0] - step, ...values] : [Math.floor(min / step) * step]) {
          for (let j = 1; j < parts; j++) {
            const value = from + j * sub
            if (value >= min - eps && value <= max + eps) ticks.push({ value, label: '', major: false })
          }
        }
      }
      return { ticks, note, format: (v) => formatTick(v, step / 100) }
    }
  }
}

export interface LogTicksOptions {
  /** Major ticks are at the powers of this number (default 10) */
  base?: number
  /** Minor ticks at the multiples of each power (default true) */
  minor?: boolean
  /** Also label the minor ticks, where there is room for it */
  minorLabels?: boolean
  /** Write labels as 10⁶ instead of 1e6 */
  powers?: boolean
  /** Smallest distance between labels in CSS pixels (default 45 on horizontal, 18 on vertical axes) */
  spacing?: number
  /** Text of the labels, replaces `powers`. Return '' for no label. */
  format?: (value: number) => string
}

/**
 * Default for log10 axes: major ticks at powers of 10, minor ticks at 2..9 × 10^n.
 * With less than 2 powers in view, values between them are labeled as well.
 */
export class LogTicks implements TickGenerator {
  options: LogTicksOptions

  constructor(options: LogTicksOptions = {}) {
    this.options = options
  }

  generate(ctx: TickContext): TickSet {
    const o = this.options, base = o.base !== undefined && o.base > 1 ? o.base : 10
    const lo = log10Scale.forward(ctx.min), hi = log10Scale.forward(ctx.max)
    // as many digits as neighboring pixels need to differ
    const digits = clampDigits(1 - Math.log10((Math.LN10 * (hi - lo)) / Math.max(1, ctx.length)))
    const format = (v: number) => String(+v.toPrecision(digits)).replace('e+', 'e')
    if (!isFinite(lo) || !isFinite(hi) || !(hi > lo)) return { ticks: [], format }
    const perPower = Math.log10(base)
    const e0 = Math.ceil(lo / perPower - 1e-9), e1 = Math.floor(hi / perPower + 1e-9)
    const spacing = o.spacing ?? (ctx.horizontal ? 45 : 18)
    const pxPerPower = (ctx.length / (hi - lo)) * perPower
    const px = (v: number) => ((Math.log10(v) - lo) / (hi - lo)) * ctx.length
    const text = o.format ?? ((v: number) => (Number.isInteger(base) && base > 10 ? format(v) : formatTick(v, 10 ** exponent(v))))

    const powerText = (e: number) => {
      const v = base ** e
      if (o.format) return o.format(v)
      if (o.powers) return `${base}${superscript(e)}`
      if (base !== 10) return v >= 1e-3 && v < 1e6 ? String(+v.toPrecision(6)) : `${base}${superscript(e)}`
      return e >= -3 && e <= 5 ? String(+v.toPrecision(1)) : `1e${e}`
    }

    if (e1 - e0 < 1) {
      // less than 2 powers in view: powers alone say too little
      if (hi - lo > 0.6 && base === 10) return { ticks: this.between(ctx, px, text, spacing, powerText), format }
      const set = new LinearTicks({ notation: 'plain', format: o.format && ((v) => o.format!(v)), spacing: o.spacing }).generate({ ...ctx, min: ctx.min, max: ctx.max })
      // evenly spaced values get closer to each other towards the end of the axis
      let last = Infinity
      for (const t of [...set.ticks].reverse()) {
        const s = ctx.measure(t.label), p = px(t.value)
        const need = ctx.horizontal ? s.width + LABEL_GAP : s.height + 2
        if (last - p < need) t.label = ''
        else last = p
      }
      return { ticks: set.ticks, format }
    }

    const widest = Math.max(...[e0, e1].map((e) => {
      const s = ctx.measure(powerText(e))
      return ctx.horizontal ? s.width + LABEL_GAP : s.height + 2
    }))
    const step = Math.max(1, Math.ceil(Math.max(spacing, widest) / pxPerPower))
    const ticks: Tick[] = []
    const minors = (o.minor ?? true) && step === 1 && pxPerPower >= 20 && Number.isInteger(base) && base <= 10
    // small steps also get a mark at the powers between the labels
    const every = step > 10 ? step : 1
    for (let e = Math.floor(lo / perPower / every) * every; e <= e1; e += every) {
      const major = e % step === 0
      if (e >= e0) ticks.push({ value: base ** e, label: major ? powerText(e) : '', major, index: e / step })
      if (!minors) continue
      for (let m = 2; m < base; m++) {
        const value = m * base ** e
        if (value >= ctx.min && value <= ctx.max) ticks.push({ value, label: '', major: false })
      }
    }
    // only 2 powers in view: label some of the values between them
    if (o.minorLabels || e1 - e0 < 2) this.labelMinors(ticks, ctx, px, text, o.minorLabels ? 0 : spacing, !o.minorLabels)
    return { ticks, format }
  }

  /** Ticks at 1..9 × 10^n; all are major, and those with the roundest numbers are labeled first */
  private between(ctx: TickContext, px: (v: number) => number, text: (v: number) => string, spacing: number, powerText: (e: number) => string): Tick[] {
    const ticks: Tick[] = []
    for (let e = Math.floor(Math.log10(ctx.min) + 1e-9); e <= Math.log10(ctx.max) + 1e-9; e++) {
      for (let m = 1; m < 10; m++) {
        const value = m * 10 ** e
        if (value < ctx.min * (1 - 1e-12) || value > ctx.max * (1 + 1e-12)) continue
        ticks.push({ value, label: m === 1 ? powerText(e) : '', major: m === 1 || m === 2 || m === 5, index: e * 3 + (m === 1 ? 0 : m === 2 ? 1 : 2) })
      }
    }
    this.labelMinors(ticks, ctx, px, text, spacing * 0.6)
    return (this.options.minor ?? true) ? ticks : ticks.filter((t) => t.major)
  }

  /** Label unlabeled ticks where there is room: 2 and 5 first, then the others */
  private labelMinors(ticks: Tick[], ctx: TickContext, px: (v: number) => number, text: (v: number) => string, spacing = 0, roundOnly = false) {
    const size = (s: string) => {
      const m = ctx.measure(s)
      return ctx.horizontal ? m.width + LABEL_GAP : m.height + 2
    }
    const taken = ticks.filter((t) => t.label).map((t) => ({ p: px(t.value), s: size(t.label) }))
    const lead = (v: number) => Math.round(v / 10 ** exponent(v))
    for (const group of roundOnly ? [[2, 5]] : [[2, 5], [3], [4, 6, 7, 8, 9]]) {
      for (const t of ticks) {
        if (t.label || !group.includes(lead(t.value))) continue
        const label = text(t.value), p = px(t.value), s = size(label)
        if (!label || taken.some((k) => Math.abs(k.p - p) < Math.max(spacing, (k.s + s) / 2))) continue
        t.label = label
        taken.push({ p, s })
      }
    }
  }
}

export interface FixedTicksOptions {
  /** Positions of the major ticks */
  values: ArrayLike<number>
  /** One label per value; default: the value itself */
  labels?: ArrayLike<string>
  /** Positions of minor ticks */
  minor?: ArrayLike<number>
}

/** Ticks at given positions, e.g. named categories */
export class FixedTicks implements TickGenerator {
  options: FixedTicksOptions

  constructor(options: FixedTicksOptions) {
    this.options = options
  }

  generate(ctx: TickContext): TickSet {
    const { values, labels, minor } = this.options
    const auto = defaultTicks(ctx.scale).generate(ctx)
    const eps = (ctx.max - ctx.min) * 1e-9
    const inView = (v: number) => v >= ctx.min - eps && v <= ctx.max + eps
    const ticks: Tick[] = []
    for (let i = 0; i < values.length; i++) {
      const value = values[i]
      if (inView(value)) ticks.push({ value, label: labels ? labels[i] ?? '' : String(+value.toPrecision(12)), major: true, index: i })
    }
    if (minor) for (let i = 0; i < minor.length; i++) if (inView(minor[i])) ticks.push({ value: minor[i], label: '', major: false })
    return { ticks, format: auto.format }
  }
}

const linearTicks = new LinearTicks()
const logTicks = new LogTicks()

export function defaultTicks(scale: Scale): TickGenerator {
  return scale.kind === 'log10' ? logTicks : linearTicks
}
