import { LinearTicks, type Tick, type TickContext, type TickGenerator, type TickSet } from './ticks.js'

export type DateUnit = 'ms' | 'second' | 'minute' | 'hour' | 'day' | 'month' | 'year'

/**
 * Distance between two date ticks. Days: 1, 2 (odd days), 7 (Mondays), 14 (the 1st and 15th) or other numbers.
 * Hours and smaller units may have any count (90 minutes, 48 hours...); days, months and years need a whole number.
 */
export interface DateInterval {
  unit: DateUnit
  count: number
}

export interface DateTimeTicksOptions {
  /** What the axis values are: Unix time in milliseconds (default, like Date.now()) or seconds */
  unit?: 'ms' | 's'
  /** Show UTC instead of the local time zone */
  utc?: boolean
  /** Language of month names, e.g. 'en'; default: the language of the browser */
  locale?: string
  /** Text of the labels. `date` is in local time; use the getUTC... methods with `utc`. */
  format?: (date: Date, interval: DateInterval) => string
  /** Second line with the date (or year), at the first tick and wherever it changes (default true) */
  context?: boolean
  /** Fixed distance between ticks. A larger one is used when the labels would overlap. */
  interval?: DateInterval
  /** Smallest distance between major ticks in CSS pixels (default 70 on horizontal, 32 on vertical axes) */
  spacing?: number
  /** Minor ticks at the next smaller calendar step (default false) */
  minor?: boolean
}

const S = 1000, MIN = 60 * S, H = 60 * MIN, D = 24 * H
const LENGTH: Record<DateUnit, number> = { ms: 1, second: S, minute: MIN, hour: H, day: D, month: 30.4375 * D, year: 365.25 * D }

const STEPS: DateInterval[] = []
for (const count of [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500]) STEPS.push({ unit: 'ms', count })
for (const unit of ['second', 'minute'] as const) for (const count of [1, 2, 5, 10, 15, 30]) STEPS.push({ unit, count })
for (const count of [1, 2, 3, 6, 12]) STEPS.push({ unit: 'hour', count })
for (const count of [1, 2, 7, 14]) STEPS.push({ unit: 'day', count })
for (const count of [1, 2, 3, 6]) STEPS.push({ unit: 'month', count })
for (let p = 1; p <= 1e5; p *= 10) for (const k of [1, 2, 5]) STEPS.push({ unit: 'year', count: k * p })

const lengthOf = (s: DateInterval) => LENGTH[s.unit] * s.count
/** Dates beyond this are invalid */
const MAX_DATE = 8.64e15
/** More would never be drawn */
const MAX_TICKS = 10_000

/** Hours and smaller units may have fractions, calendar units not */
const isValid = ({ unit, count }: DateInterval) =>
  count > 0 && isFinite(count) && LENGTH[unit] > 0 && (LENGTH[unit] <= H || Number.isInteger(count))
const pad = (n: number, w = 2) => String(n).padStart(w, '0')

interface Fields {
  y: number
  mo: number
  d: number
  h: number
  mi: number
  s: number
  ms: number
}

/** Calendar arithmetic in UTC or local time. All times are Unix ms. */
class Calendar {
  utc: boolean

  constructor(utc: boolean) {
    this.utc = utc
  }

  fields(t: number): Fields {
    const d = new Date(Math.floor(t))
    return this.utc
      ? { y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds(), ms: d.getUTCMilliseconds() }
      : { y: d.getFullYear(), mo: d.getMonth(), d: d.getDate(), h: d.getHours(), mi: d.getMinutes(), s: d.getSeconds(), ms: d.getMilliseconds() }
  }

  time(y: number, mo: number, d = 1, h = 0, mi = 0, s = 0, ms = 0): number {
    const t = new Date(0)
    // not the Date constructor: it takes the years 0-99 as 1900-1999
    if (this.utc) {
      t.setUTCFullYear(y, mo, d)
      return t.setUTCHours(h, mi, s, ms)
    }
    t.setFullYear(y, mo, d)
    return t.setHours(h, mi, s, ms)
  }

  /** Local time - UTC, in ms */
  private offset(t: number): number {
    return this.utc ? 0 : -new Date(t).getTimezoneOffset() * MIN
  }

  /** All ticks in [min, max], increasing */
  ticks(min: number, max: number, { unit, count }: DateInterval): number[] {
    const out: number[] = []
    const add = (t: number) => {
      if (t >= min && t <= max && !(out.length > 0 && t <= out[out.length - 1])) out.push(t)
    }
    const len = LENGTH[unit] * count
    if (len < H || (unit === 'hour' && count === 1)) {
      // evenly spaced in real time; aligned to the local clock, whose offset may change by less than an hour
      for (let t = min, i = 0; i < MAX_TICKS; i++) {
        const o = this.offset(t)
        t = Math.ceil((t + o) / len - 1e-9) * len - o
        if (t > max) break
        add(t)
        t += len * 0.5
      }
      return out
    }
    const a = this.fields(min), b = this.fields(max)
    if (unit === 'hour' || unit === 'minute' || unit === 'second' || unit === 'ms') {
      // Evenly spaced on the clock on the wall, counted from midnight if a day is a multiple of the step.
      // `w` is that clock, written as if it were UTC.
      const first = Math.floor((min + this.offset(min)) / len) - 1
      for (let i = 0; i < MAX_TICKS; i++) {
        const w = Math.round((first + i) * len), c = new Date(w)
        if (w > max + D || !(Math.abs(w) <= MAX_DATE)) break
        const t = this.time(c.getUTCFullYear(), c.getUTCMonth(), c.getUTCDate(), c.getUTCHours(), c.getUTCMinutes(), c.getUTCSeconds(), c.getUTCMilliseconds())
        if (Math.abs(t + this.offset(t) - w) < 1) add(t) // otherwise skipped by the switch to daylight saving time
      }
    } else if (unit === 'day') {
      for (let i = 0; i < 4000; i++) {
        const t = this.time(a.y, a.mo, a.d + i)
        if (t > max) break
        const f = this.fields(t), day = f.d
        const number = Math.round(Date.UTC(f.y, f.mo, f.d) / D) // 0 = 1970-01-01, a Thursday
        const hit = count === 1 || (count === 2 ? day % 2 === 1 && day < 31
          : count === 7 ? (number + 3) % 7 === 0
          : count === 14 ? day === 1 || day === 15
          : number % count === 0)
        if (hit) add(t)
      }
    } else if (unit === 'month') {
      const end = b.y * 12 + b.mo
      for (let m = Math.floor((a.y * 12 + a.mo) / count) * count; m <= end && out.length < 2000; m += count) {
        const y = Math.floor(m / 12)
        add(this.time(y, m - y * 12))
      }
    } else {
      for (let y = Math.floor(a.y / count) * count; y <= b.y && out.length < 2000; y += count) add(this.time(y, 0))
    }
    return out
  }

  /** Number of a tick in the sequence of all ticks */
  index(t: number, { unit, count }: DateInterval): number {
    const f = this.fields(t)
    if (unit === 'year') return Math.round(f.y / count)
    if (unit === 'month') return Math.round((f.y * 12 + f.mo) / count)
    if (unit === 'day' && count === 14) return (f.y * 12 + f.mo) * 2 + (f.d > 1 ? 1 : 0)
    return Math.floor((t + this.offset(t)) / lengthOf({ unit, count }) + 1e-6)
  }
}

/**
 * Ticks at round dates and times, from microseconds to millennia, for axes whose values are Unix times:
 * `new Plot(div, { xAxis: { ticks: new DateTimeTicks() } })`
 */
export class DateTimeTicks implements TickGenerator {
  options: DateTimeTicksOptions
  private linear = new LinearTicks()
  private names: { locale?: string; utc: boolean; month: Intl.DateTimeFormat; day: Intl.DateTimeFormat } | null = null

  constructor(options: DateTimeTicksOptions = {}) {
    this.options = options
    const { interval } = options
    if (interval && !isValid(interval)) throw new Error(`Invalid tick interval: ${interval.count} ${interval.unit}`)
  }

  generate(ctx: TickContext): TickSet {
    const o = this.options
    const k = o.unit === 's' ? S : 1 // axis unit → ms
    const min = ctx.min * k, max = ctx.max * k
    if (!(max > min) || min < -MAX_DATE || max > MAX_DATE) return this.linear.generate(ctx)
    const cal = new Calendar(o.utc ?? false)
    const pxPerMs = ctx.length / (max - min)
    const spacing = o.spacing ?? (ctx.horizontal ? 70 : 32)

    let i: number
    let step: DateInterval
    if (o.interval && isValid(o.interval) && lengthOf(o.interval) * pxPerMs >= 2) {
      step = o.interval
      i = STEPS.findIndex((s) => lengthOf(s) > lengthOf(step)) - 1
    } else {
      i = STEPS.findIndex((s) => lengthOf(s) * pxPerMs >= spacing)
      if (i < 0) i = STEPS.length - 1
      step = STEPS[i]
    }
    for (;;) {
      const times = cal.ticks(min, max, step)
      const labels = this.labels(times, step, cal)
      let fits = true
      for (let j = 1, prev = labels.length ? this.extent(labels[0], ctx) : 0; j < times.length && fits; j++) {
        const e = this.extent(labels[j], ctx)
        // 14 days: the 15th and the 1st are up to 17 days apart, so measure the real distances
        fits = (times[j] - times[j - 1]) * pxPerMs >= (prev + e) / 2
        prev = e
      }
      if (!fits && i >= -1 && i + 1 < STEPS.length) {
        step = STEPS[++i]
        continue
      }
      const ticks: Tick[] = times.map((t, j) => ({ value: t / k, label: labels[j], major: true, index: cal.index(t, step) }))
      if (o.minor) {
        const size = lengthOf(step)
        let m = STEPS.length - 1
        while (m > 0 && lengthOf(STEPS[m]) > size / 1.9) m--
        // prefer 4 to 6 parts where there is room
        while (m > 0 && size / lengthOf(STEPS[m]) < 4 && lengthOf(STEPS[m - 1]) * pxPerMs >= 8 && size / lengthOf(STEPS[m - 1]) <= 7) m--
        if (lengthOf(STEPS[m]) * pxPerMs >= 4) {
          const majors = new Set(times)
          for (const t of cal.ticks(min, max, STEPS[m])) if (!majors.has(t)) ticks.push({ value: t / k, label: '', major: false })
        }
      }
      return { ticks, format: (v) => this.full(v * k, lengthOf(step) / 100, cal) }
    }
  }

  private extent(label: string, ctx: TickContext): number {
    const s = ctx.measure(label)
    return ctx.horizontal ? s.width + 10 : s.height + 2
  }

  private labels(times: number[], step: DateInterval, cal: Calendar): string[] {
    const { format, context = true } = this.options
    if (format) return times.map((t) => format(new Date(t), step))
    let before = ''
    return times.map((t) => {
      const f = cal.fields(t)
      let main: string, second: string
      if (step.unit === 'year') {
        main = yearText(f.y)
        second = ''
      } else if (step.unit === 'month') {
        main = this.name('month', t)
        second = yearText(f.y)
      } else if (step.unit === 'day') {
        main = this.name('day', t)
        second = yearText(f.y)
      } else {
        const len = lengthOf(step)
        main = clock(t, f, len >= MIN && len % MIN === 0 ? 'minute' : len >= S && len % S === 0 ? 0 : decimals(len))
        second = `${yearText(f.y)}-${pad(f.mo + 1)}-${pad(f.d)}`
      }
      if (!context || !second || second === before) return main
      before = second
      return `${main}\n${second}`
    })
  }

  /** Date and time of any value, with the digits that matter at a resolution of `ms` */
  private full(t: number, ms: number, cal: Calendar): string {
    if (!(Math.abs(t) <= MAX_DATE)) return ''
    const f = cal.fields(t)
    const date = `${yearText(f.y)}-${pad(f.mo + 1)}-${pad(f.d)}`
    if (ms >= D / 2) return date
    return `${date} ${clock(t, f, ms >= MIN / 2 ? 'minute' : ms >= S / 2 ? 0 : decimals(ms))}`
  }

  private name(kind: 'month' | 'day', t: number): string {
    const { locale, utc = false } = this.options
    if (!this.names || this.names.locale !== locale || this.names.utc !== utc) {
      const timeZone = utc ? 'UTC' : undefined
      this.names = {
        locale, utc,
        month: new Intl.DateTimeFormat(locale, { month: 'short', timeZone }),
        day: new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone }),
      }
    }
    return this.names[kind].format(t)
  }
}

const yearText = (y: number) => (y < 0 ? '-' : '') + pad(Math.abs(y), 4)

/** Decimals of the seconds needed for steps of `ms` */
const decimals = (ms: number) => Math.max(1, Math.min(6, Math.ceil(3 - Math.log10(ms) - 1e-9)))

/** 14:05, 14:05:06 (precision 0) or 14:05:06.123 (precision = decimals) */
function clock(t: number, f: Fields, precision: 'minute' | number): string {
  const hm = `${pad(f.h)}:${pad(f.mi)}`
  if (precision === 'minute') return hm
  if (precision === 0) return `${hm}:${pad(f.s)}`
  // cut off, not rounded, as rounding up could need a carry into the minutes; the small number absorbs float errors
  const sub = Math.min(999999, Math.floor((f.ms + (t - Math.floor(t))) * 1000 + 0.3))
  return `${hm}:${pad(f.s)}.${pad(sub, 6).slice(0, precision)}`
}
