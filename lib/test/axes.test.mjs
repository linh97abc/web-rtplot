import assert from 'node:assert/strict'
import test from 'node:test'
import { Axis, LinearTicks, LogTicks, formatTick, linearScale, log10Scale, niceTicks } from '../dist/index.js'
import { createProjection } from '../dist/axes/scale.js'
import { autoScale } from '../dist/axes/autoscale.js'

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} ≈ ${b}`)
const ctx = (min, max, scale, length = 600, horizontal = true) =>
  ({ min, max, scale, length, horizontal, measure: (t) => ({ width: t.length * 6, height: 11 }) })

test('projection: linear, inverted and log round-trip', () => {
  for (const [scale, min, max, p0, p1] of [[linearScale, -5, 20, 100, 700], [linearScale, -5, 20, 700, 100], [log10Scale, 0.01, 1000, 50, 550]]) {
    const p = createProjection(scale, min, max, p0, p1)
    near(p.toPx(min), p0)
    near(p.toPx(max), p1)
    for (const v of [min, max, (min + max) / 3]) near(p.fromPx(p.toPx(v)), v)
  }
  const log = createProjection(log10Scale, 1, 100, 0, 200)
  near(log.toPx(10), 100)
  assert.equal(log.toPx(0), -1e6)
  assert.equal(log.toPx(-3), -1e6)
  assert.ok(Number.isNaN(log.toPx(NaN)))
})

test('scales turn invalid limits into valid ones', () => {
  assert.deepEqual(linearScale.validLimits(3, 3), [3, 4])
  assert.deepEqual(log10Scale.validLimits(-5, -1), [1, 10])
  assert.deepEqual(log10Scale.validLimits(0, 100), [1e-4, 100])
})

test('limits stay finite, distinguishable and reversible at both ends of the zoom', () => {
  for (const scale of ['linear', 'log10']) for (const start of [[0.5, 2], [1.766e12, 1.767e12], [-3, 1e6], [0, 1]]) {
    for (const factor of [1e3, 1e-1, 1.3, 1 / 1.3]) {
      const a = new Axis({ edge: 'bottom', scale })
      a.setLimits(...start)
      a.validate()
      const middle = () => a.scale.inverse((a.scale.forward(a.min) + a.scale.forward(a.max)) / 2)
      const span = () => a.scale.forward(a.max) - a.scale.forward(a.min)
      const zoom = (f) => {
        const z = a.zoomed(a, middle(), f)
        a.setLimits(z.min, z.max)
        a.validate()
        assert.ok(isFinite(a.min) && isFinite(a.max) && a.max > a.min && span() > 0, `${scale} ${start} ${factor}: ${a.min}..${a.max}`)
      }
      for (let i = 0; i < 3000; i++) zoom(factor)
      // and back: every step has an effect
      for (let i = 0; i < 20; i++) {
        const s = span()
        zoom(factor > 1 ? 0.95 : 1.05)
        assert.ok(factor > 1 ? span() < s : span() > s, `${scale} ${start} ${factor}: stuck at ${a.min}..${a.max}`)
      }
    }
  }
  const limits = [
    [1, Infinity], [-Infinity, Infinity], [NaN, 1], [0, 1e-320], [1e308, 1.5e308], [Infinity, Infinity], [-Infinity, -Infinity],
    // constant data so large that adding 1 changes nothing
    [1e17, 1e17], [-1e17, -1e17], [1e299, 1e299], [1e300, 1e300],
  ]
  for (const scale of [linearScale, log10Scale]) for (const [a, b] of limits) {
    const [lo, hi] = scale.validLimits(a, b)
    assert.ok(isFinite(lo) && isFinite(hi) && hi > lo, `${scale.kind} ${a}, ${b}: ${lo}, ${hi}`)
  }
})

test('axis: pan and zoom work in scale space', () => {
  const lin = new Axis({ edge: 'bottom' })
  assert.deepEqual(lin.panned({ min: 0, max: 10 }, 0.5), { min: 5, max: 15 })
  assert.deepEqual(lin.zoomed({ min: 0, max: 10 }, 5, 0.5), { min: 2.5, max: 7.5 })
  const log = new Axis({ edge: 'left', scale: 'log10' })
  const p = log.panned({ min: 1, max: 100 }, 0.5)
  near(p.min, 10)
  near(p.max, 1000)
  const z = log.zoomed({ min: 1, max: 10000 }, 100, 0.5)
  near(z.min, 10)
  near(z.max, 1000)
  log.setLimits(100, 1)
  assert.deepEqual([log.min, log.max, log.auto], [1, 100, false])
  log.fit(1, 100, 0.5)
  near(log.min, 0.1)
  near(log.max, 1000)
})

test('linear ticks', () => {
  assert.deepEqual(niceTicks(0, 10, 5), { ticks: [0, 2, 4, 6, 8, 10], step: 2 })
  assert.deepEqual(niceTicks(5, 5, 5), { ticks: [], step: 0 })
  assert.equal(formatTick(0.30000000000000004, 0.1), '0.3')
  assert.equal(formatTick(0, 1), '0')
  const { ticks } = new LinearTicks().generate(ctx(-1, 1, linearScale))
  assert.ok(ticks.some((t) => t.value === 0 && t.label === '0' && t.major))
})

test('log ticks: powers of 10, minor ticks between them, linear when zoomed in', () => {
  const { ticks } = new LogTicks().generate(ctx(1, 1000, log10Scale))
  assert.deepEqual(ticks.filter((t) => t.major).map((t) => t.label), ['1', '10', '100', '1000'])
  assert.equal(ticks.filter((t) => !t.major).length, 24)
  const wide = new LogTicks().generate(ctx(1e-30, 1e30, log10Scale, 300)).ticks
  assert.ok(wide.filter((t) => t.label).length <= 8)
  assert.ok(new LogTicks().generate(ctx(20, 40, log10Scale)).ticks.length >= 3)
})

/** The parts of a Plot that autoScale() reads */
function fakePlot(series, extraAxes = []) {
  const xAxis = new Axis({ edge: 'bottom' }), yAxis = new Axis({ edge: 'left' })
  return { xAxis, yAxis, axes: [xAxis, yAxis, ...extraAxes], series, xPadding: null, yPadding: 0 }
}
const layout = { plot: { x: 0, y: 0, w: 500, h: 300 } }
const item = (props) => ({ visible: true, xAxis: null, yAxis: null, independent: 'x', getXRange: () => null, getYRange: () => null, ...props })

test('autoscale: the dependent direction is fitted to the visible part', () => {
  const seen = []
  const horizontal = fakePlot([item({ getXRange: () => [0, 10], getYRange: (w) => (seen.push(w), [2, 3]) })])
  autoScale(horizontal, layout, 0)
  assert.deepEqual([horizontal.xAxis.min, horizontal.xAxis.max, horizontal.yAxis.min, horizontal.yAxis.max], [0, 10, 2, 3])
  assert.deepEqual(seen, [[0, 10]])

  const vertical = fakePlot([item({ independent: 'y', getYRange: () => [0, 50], getXRange: (w) => (w[1] === 50 ? [7, 8] : null) })])
  autoScale(vertical, layout, 0)
  assert.deepEqual([vertical.xAxis.min, vertical.xAxis.max, vertical.yAxis.min, vertical.yAxis.max], [7, 8, 0, 50])
})

test('autoscale: items only affect their own axes; fixed axes stay', () => {
  const right = new Axis({ edge: 'right' })
  const p = fakePlot([
    item({ getXRange: () => [0, 10], getYRange: () => [0, 1] }),
    item({ getXRange: () => [5, 20], getYRange: () => [100, 200], yAxis: right }),
  ], [right])
  p.xAxis.setLimits(1, 2)
  autoScale(p, layout, 0)
  assert.deepEqual([p.xAxis.min, p.xAxis.max], [1, 2])
  assert.deepEqual([p.yAxis.min, p.yAxis.max], [0, 1])
  assert.deepEqual([right.min, right.max], [100, 200])
})
