import assert from 'node:assert/strict'
import test from 'node:test'
import { linearScale, log10Scale } from '../dist/axes/scale.js'
import { FixedTicks, LinearTicks, LogTicks, formatTick } from '../dist/axes/ticks.js'
import { DateTimeTicks } from '../dist/axes/DateTimeTicks.js'
import { SquareUnits } from '../dist/axes/SquareUnits.js'
import { Axis } from '../dist/axes/Axis.js'
import { LinkGroup } from '../dist/LinkGroup.js'

// calendar tests use a zone with daylight saving time
process.env.TZ = 'America/New_York'

const ctx = (min, max, { scale = linearScale, length = 700, horizontal = true } = {}) => ({
  min, max, scale, length, horizontal,
  measure: (t) => ({ width: Math.max(...t.split('\n').map((l) => l.length)) * 6, height: t.includes('\n') ? 26 : 11 }),
})
const majors = (set) => set.ticks.filter((t) => t.major)
const labels = (set) => majors(set).map((t) => t.label)
const unique = (a) => assert.equal(new Set(a).size, a.length, a.join(' | '))

test('formatTick: neighbors differ, large numbers stay short', () => {
  assert.equal(formatTick(1766230120, 10), '1766230120')
  assert.equal(formatTick(1766230130.4, 0.1), '1766230130.4')
  assert.equal(formatTick(1.2e6, 2e5), '1.2e6')
  assert.equal(formatTick(1.25e12, 5e10), '1.25e12')
  assert.equal(formatTick(2.5, 2.5), '2.5')
  assert.equal(formatTick(-1e-9, 0.01), '0.00')
  assert.equal(formatTick(5e-5, 1e-5), '0.00005')
  assert.equal(formatTick(1.25e-7, 1e-9), '1.25e-7')
  assert.equal(formatTick(0.5, 0), '1')
})

test('linear labels differ from each other and are exact with their note, at any magnitude', () => {
  for (const [a, b] of [[1.7662e9, 1.7663e9], [1766230100, 1766230160], [-3e6, 5e6], [-1766230160, -1766230100], [2e-7, 9e-7], [0.5, 0.5000001], [0, 100], [1e15, 1.1e15], [-5e-4, 5e-4]]) {
    const set = new LinearTicks().generate(ctx(a, b))
    const l = labels(set)
    unique(l)
    assert.ok(l.length >= 3 && l.every((t) => t.length <= 9), l.join(' '))
    const m = set.note?.match(/×10([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)/)
    const power = m ? 10 ** +m[1].replace(/./g, (c) => (c === '⁻' ? '-' : '⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c))) : 1
    const offset = +(set.note?.match(/(?:^| )([+-].*)$/)?.[1] ?? 0)
    for (const t of majors(set)) {
      assert.ok(Math.abs(+t.label * power + offset - t.value) < (b - a) * 1e-6 + Math.abs(b) * 1e-15, `${t.label} ${set.note} = ${t.value}`)
    }
  }
})

test('linear options', () => {
  assert.deepEqual(labels(new LinearTicks({ interval: 2.5 }).generate(ctx(0, 10))), ['0', '2.5', '5.0', '7.5', '10.0'])
  assert.ok(majors(new LinearTicks({ interval: 1 }).generate(ctx(0, 1000))).length <= 30) // widened, no overlap
  assert.ok(majors(new LinearTicks({ maxCount: 3 }).generate(ctx(0, 97))).length <= 4)
  assert.ok(majors(new LinearTicks({ spacing: 30 }).generate(ctx(0, 97))).length > majors(new LinearTicks().generate(ctx(0, 97))).length)
  const minor = new LinearTicks({ minor: 5, interval: 10 }).generate(ctx(-3, 21)).ticks.filter((t) => !t.major).map((t) => t.value)
  assert.deepEqual(minor, [-2, 2, 4, 6, 8, 12, 14, 16, 18])
  assert.deepEqual(labels(new LinearTicks({ interval: 50, format: (v) => `${v} %` }).generate(ctx(0, 100))), ['0 %', '50 %', '100 %'])
  assert.equal(new LinearTicks({ notation: 'multiplier' }).generate(ctx(0, 5000)).note, '×10³')
  const long = new LinearTicks({ format: (v) => 'a very long label ' + v }).generate(ctx(0, 10, { length: 400 }))
  assert.ok(majors(long).length <= 4)
})

test('log: bases, powers, and less than one decade', () => {
  const log = (a, b, o, c = {}) => new LogTicks(o).generate(ctx(a, b, { scale: log10Scale, ...c }))
  assert.deepEqual(labels(log(1, 256, { base: 2 })), ['1', '2', '4', '8', '16', '32', '64', '128', '256'])
  assert.deepEqual(labels(log(1, 1e4, { powers: true })), ['10⁰', '10¹', '10²', '10³', '10⁴'])
  assert.deepEqual(log(2, 95).ticks.filter((t) => t.label).map((t) => t.label).slice(0, 4), ['2', '3', '4', '5'])
  for (const [a, b] of [[2, 9], [3, 4], [5, 5.01], [0.0011, 0.0095], [9.5, 10.5], [1e8, 5e8]]) {
    const l = log(a, b).ticks.filter((t) => t.label)
    assert.ok(l.length >= 3, `${a}..${b}: ${l.map((t) => t.label)}`)
    unique(l.map((t) => t.label))
    for (const t of l) assert.ok(t.value >= a * 0.999999 && t.value <= b * 1.000001)
  }
  assert.ok(log(1, 1000, { minorLabels: true }).ticks.some((t) => t.label === '20'))
  assert.equal(log(1, 1000, { minor: false }).ticks.length, 4)
})

test('fixed ticks', () => {
  const set = new FixedTicks({ values: [0, 1, 2, 9], labels: ['a', 'b', 'c', 'd'], minor: [0.5] }).generate(ctx(-0.5, 2.5))
  assert.deepEqual(labels(set), ['a', 'b', 'c'])
  assert.equal(set.ticks.length, 4)
})

test('no endless loops at the resolution of the numbers', () => {
  for (const [min, span] of [[1.766e12, 0.001], [1.766e9, 1e-6], [100, 1e-13], [-1.766e12, 0.001], [1e300, 1e285], [-1e300, 2e300]]) {
    for (const o of [{ minor: true }, { minor: 5 }, { interval: span / 5, minor: 2 }, { interval: 1e-9, minor: true }]) {
      assert.ok(new LinearTicks(o).generate(ctx(min, min + span)).ticks.length < 5000)
    }
    for (const interval of [undefined, { unit: 'ms', count: 1e-7 }, { unit: 'hour', count: 1 }]) {
      assert.ok(new DateTimeTicks({ interval, minor: true }).generate(ctx(min, min + span)).ticks.length < 5000)
    }
  }
  for (const [min, max] of [[1e-300, 1e300], [100, 100 + 1e-13], [1e299, 1e300]]) {
    for (const base of [2, 10, 1.0001]) assert.ok(new LogTicks({ base, minorLabels: true }).generate(ctx(min, max, { scale: log10Scale })).ticks.length < 5000)
  }
})

test('log: the value at the mouse is as precise as the zoom', () => {
  const format = (a, b) => new LogTicks().generate(ctx(a, b, { scale: log10Scale })).format
  assert.match(format(1000, 1001)(1000.7), /^1000\.7/)
  assert.notEqual(format(1e6, 1e6 + 1)(1e6 + 0.51), format(1e6, 1e6 + 1)(1e6 + 0.52))
  assert.equal(format(1, 1e6)(1234.567), '1235')
})

const at = (...a) => Date.UTC(...a)

test('dates: round steps from years to microseconds', () => {
  const t = (a, b, o = {}, c = {}) => labels(new DateTimeTicks({ utc: true, locale: 'en', ...o }).generate(ctx(a, b, c)))
  assert.deepEqual(t(at(2020, 5, 1), at(2026, 5, 1)), ['2021', '2022', '2023', '2024', '2025', '2026'])
  assert.deepEqual(t(at(2025, 9, 15), at(2026, 3, 15)), ['Nov\n2025', 'Dec', 'Jan\n2026', 'Feb', 'Mar', 'Apr'])
  assert.deepEqual(t(at(2026, 0, 1, 20), at(2026, 0, 2, 4, 30)), ['20:00\n2026-01-01', '21:00', '22:00', '23:00', '00:00\n2026-01-02', '01:00', '02:00', '03:00', '04:00'])
  assert.deepEqual(t(at(2026, 0, 1), at(2026, 0, 1, 0, 0, 0, 3)).slice(0, 2), ['00:00:00.0000\n2026-01-01', '00:00:00.0005'])
  // seconds as unit
  const s = new DateTimeTicks({ unit: 's', utc: true }).generate(ctx(1766230100, 1766230160))
  assert.equal(s.ticks[0].value % 10, 0)
  assert.equal(s.format(1766230125.26), '2025-12-20 11:28:45.2')
})

test('dates: never too dense, never empty, always distinct', () => {
  const start = at(2024, 1, 27, 3, 14, 15, 926)
  for (const utc of [true, false]) for (let span = 0.02; span < 1e15; span *= 1.7) {
    for (const horizontal of [true, false]) {
      const set = new DateTimeTicks({ utc, locale: 'en', minor: true }).generate(ctx(start, start + span, { horizontal, length: 700 }))
      const m = majors(set)
      assert.ok(m.length >= 2 && m.length <= 22, `${span}: ${m.length}`)
      for (let i = 1; i < m.length; i++) assert.ok(m[i].value > m[i - 1].value && m[i].label !== m[i - 1].label, `${span}: ${m[i].label}`)
      assert.ok(set.ticks.length < 400, `${span}: ${set.ticks.length}`)
    }
  }
})

test('dates: daylight saving time (New York)', () => {
  // the clock jumps from 02:00 to 03:00 on 2026-03-08 and back from 02:00 to 01:00 on 2026-11-01
  const gen = (interval) => new DateTimeTicks({ locale: 'en', context: false, interval })
  const h = (d, n, i, len = 2000) => gen(i).generate(ctx(new Date(2026, ...d).getTime(), new Date(2026, ...d).getTime() + n * 3600e3, { length: len }))
  assert.deepEqual(labels(h([2, 8], 5, { unit: 'hour', count: 1 })), ['00:00', '01:00', '03:00', '04:00', '05:00', '06:00'])
  assert.deepEqual(labels(h([10, 1], 4, { unit: 'hour', count: 1 })), ['00:00', '01:00', '01:00', '02:00', '03:00'])
  assert.deepEqual(labels(h([2, 8], 23, { unit: 'hour', count: 6 })), ['00:00', '06:00', '12:00', '18:00', '00:00'])
  for (const month of [2, 10]) {
    const days = majors(h([month, 1], 24 * 14, { unit: 'day', count: 1 }))
    assert.ok(days.length >= 14)
    for (const t of days) assert.equal(new Date(t.value).getHours(), 0)
  }
})

test('dates: any interval of hours or less is honored, invalid ones are rejected', () => {
  const start = new Date(2026, 5, 1).getTime(), H = 3600e3
  const gaps = (unit, count, days) => {
    const m = majors(new DateTimeTicks({ interval: { unit, count } }).generate(ctx(start, start + days * 24 * H, { length: 4000 })))
    assert.ok(m.length >= 3, `${count} ${unit}`)
    return [...new Set(m.slice(1).map((t, i) => (t.value - m[i].value) / H))]
  }
  assert.deepEqual(gaps('minute', 90, 1), [1.5])
  assert.deepEqual(gaps('minute', 60, 1), [1])
  assert.deepEqual(gaps('second', 5400, 1), [1.5])
  assert.deepEqual(gaps('hour', 48, 12), [48])
  assert.deepEqual(gaps('hour', 36, 12), [36])
  assert.deepEqual(gaps('hour', 5, 3), [5])
  assert.deepEqual(gaps('hour', 1.5, 1), [1.5])
  for (const interval of [{ unit: 'day', count: 1.5 }, { unit: 'hour', count: 0 }, { unit: 'minute', count: NaN }, { unit: 'fortnight', count: 1 }]) {
    assert.throws(() => new DateTimeTicks({ interval }), /Invalid tick interval/)
  }
})

test('dates: bands keep their color while panning', () => {
  const g = new DateTimeTicks({ interval: { unit: 'day', count: 1 } }), day = 864e5
  const index = new Map()
  for (let i = 0; i < 300; i++) for (const t of majors(g.generate(ctx(at(2026, 0, i), at(2026, 0, i) + 6 * day)))) {
    if (index.has(t.value)) assert.equal(index.get(t.value), t.index)
    index.set(t.value, t.index)
  }
  const seq = [...index.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1])
  for (let i = 1; i < seq.length; i++) assert.equal(seq[i], seq[i - 1] + 1)
})

test('square units: the zoomed axis leads, resizing keeps the zoom', () => {
  const xAxis = new Axis({ edge: 'bottom' }), yAxis = new Axis({ edge: 'left' })
  const plot = { xAxis, yAxis, layout: { plot: { x: 0, y: 0, w: 400, h: 200 } } }
  const rule = new SquareUnits()
  const spans = () => [xAxis.max - xAxis.min, yAxis.max - yAxis.min]
  Object.assign(xAxis, { min: 0, max: 10 })
  Object.assign(yAxis, { min: 0, max: 10 })
  rule.apply(plot)
  assert.deepEqual([xAxis.min, xAxis.max, yAxis.min, yAxis.max], [-5, 15, 0, 10])
  xAxis.setLimits(0, 10) // zoom in on x
  yAxis.auto = false
  rule.apply(plot)
  assert.deepEqual(spans(), [10, 5])
  yAxis.setLimits(0, 20) // zoom out on y
  rule.apply(plot)
  assert.deepEqual(spans(), [40, 20])
  plot.layout = { plot: { x: 0, y: 0, w: 800, h: 100 } }
  for (let i = 0; i < 3; i++) rule.apply(plot)
  assert.deepEqual(spans(), [80, 10])
})

test('LinkGroup: primary and particular axes', () => {
  const fake = () => {
    const p = { xAxis: new Axis({ edge: 'bottom' }), yAxis: new Axis({ edge: 'left' }), fns: new Set(), invalidate() {} }
    p.right = new Axis({ edge: 'right' })
    p.onViewChange = (f) => (p.fns.add(f), () => p.fns.delete(f))
    p.changed = () => p.fns.forEach((f) => f())
    return p
  }
  const a = fake(), b = fake(), g = new LinkGroup()
  g.add(a, { y: a.right })
  g.add(b, { x: true, y: [b.yAxis] })
  a.right.setLimits(5, 6)
  a.yAxis.setLimits(50, 60)
  a.xAxis.setLimits(1, 2)
  a.changed()
  assert.deepEqual([b.yAxis.min, b.yAxis.max, b.yAxis.auto, b.xAxis.min, b.xAxis.max], [5, 6, false, 1, 2])
  b.yAxis.setLimits(7, 8)
  b.changed()
  assert.deepEqual([a.right.min, a.yAxis.min], [7, 50])
  g.remove(b)
  assert.equal(b.fns.size, 0)
})
