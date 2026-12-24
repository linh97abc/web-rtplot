import assert from 'node:assert/strict'
import test from 'node:test'
import { Axis, Coxcomb, Phasor, PolarAxis, Radar } from '../dist/index.js'

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`)
const nearAll = (a, b, eps) => { assert.equal(a.length, b.length); [...a].forEach((x, i) => near(x, b[i], eps)) }

/** View without a browser: -span..span on a 200 × 200 px area, so the center is at (100, 100). Texts end up in `texts`. */
const view = (span = 1, { invertX = false, invertY = false } = {}) => {
  const k = 100 / span, sx = invertX ? -1 : 1, sy = invertY ? -1 : 1, texts = []
  return {
    texts, xMin: -span, xMax: span, yMin: -span, yMax: span, left: 0, top: 0, width: 200, height: 200, dpr: 1, linearX: true, linearY: true,
    xToPx: (x) => 100 + sx * x * k, yToPx: (y) => 100 - sy * y * k, pxToX: (p) => (sx * (p - 100)) / k, pxToY: (p) => (sy * (100 - p)) / k,
    text: (text, x, y, style) => texts.push({ text, x, y, style }), measureText: (t) => ({ width: t.length * 6, height: 10 }),
    theme: { plotBackground: '#fff', text: '#000', grid: '#ccc', font: '11px sans-serif' }, panel: null,
  }
}
/** Renderer that keeps copies of what it is asked to draw; data is cut off at the count */
const recorder = () => {
  const calls = []
  const per = { strip: 4, polyline: 2 }
  return new Proxy({ calls }, {
    get: (t, k) => k === 'calls' ? calls : (d, n, ...a) => calls.push([k, d.slice(0, n * per[k]), ...a]),
  })
}
const draw = (item, v = view()) => {
  const r = recorder()
  item.draw(r, v)
  return { calls: r.calls, strips: r.calls.filter((c) => c[0] === 'strip'), lines: r.calls.filter((c) => c[0] === 'polyline'), texts: v.texts }
}
/** Separate lines of a polyline with gaps */
const split = (d) => {
  const out = [[]]
  for (let i = 0; i < d.length; i += 2) Number.isNaN(d[i + 1]) ? out.push([]) : out[out.length - 1].push([d[i], d[i + 1]])
  return out
}

test('polar axis: conversion both ways', () => {
  const a = new PolarAxis({ x: 10, y: 20 })
  nearAll(Object.values(a.toXY(0, 2)), [12, 20])
  nearAll(Object.values(a.toXY(90, 2)), [10, 22])
  nearAll(Object.values(a.toXY(90, -2)), [10, 18]) // opposite side
  const compass = new PolarAxis({ rotation: 90, clockwise: true })
  nearAll(Object.values(compass.toXY(0, 1)), [0, 1])
  nearAll(Object.values(compass.toXY(90, 1)), [1, 0])
  for (const axis of [a, compass, new PolarAxis({ rotation: -400, clockwise: true })]) {
    for (const angle of [0, 1, 90, 179, 200, 359]) {
      const { x, y } = axis.toXY(angle, 3), p = axis.toPolar(x, y)
      near(((p.angle - angle + 540) % 360) - 180, 0, 1e-6)
      assert.ok(p.angle >= 0 && p.angle < 360)
      near(p.radius, 3)
    }
  }
})

test('polar axis: many points into the same arrays', () => {
  const a = new PolarAxis({ rotation: 30 })
  const out = a.toArrays([0, 60, NaN], [1, 2, 3])
  nearAll([out.xs[1], out.ys[1]], [0, 2])
  assert.ok(Number.isNaN(out.xs[2]))
  assert.equal(a.toArrays([5, 6], [1, 1], out), out)
  near(out.xs[0], a.toXY(5, 1).x)
  assert.equal(a.toArrays([1, 2, 3, 4], [1, 1, 1, 1], out).xs.length, 4) // too short: new ones
})

test('polar axis: circles and spokes', () => {
  const a = new PolarAxis({ radius: 30 })
  assert.deepEqual(a.circles.map((c) => c.radius), [10, 20, 30])
  assert.deepEqual(a.circles.map((c) => c.label), ['10', '20', '30'])
  a.radius = 110 // not a round number: one more circle, without a label
  assert.deepEqual(a.circles.map((c) => [c.radius, c.label]), [[50, '50'], [100, '100'], [110, undefined]])
  assert.equal(a.circles, a.circles) // made once, not on every frame
  a.setCircles(4)
  assert.deepEqual(a.circles.map((c) => c.radius), [27.5, 55, 82.5, 110])
  a.radius = 4
  assert.deepEqual(a.circles.map((c) => c.radius), [1, 2, 3, 4])
  a.setCircles([5, 10], ['A', 'B'])
  a.radius = 9
  assert.deepEqual(a.circles, [{ radius: 5, label: 'A' }, { radius: 10, label: 'B' }])
  a.setCircles(0)
  assert.deepEqual(a.circles, [])

  assert.equal(a.spokes.length, 12)
  assert.deepEqual(a.spokes[1], { angle: 30, label: '30°' })
  a.setSpokes(['a', 'b', 'c', 'd'])
  assert.deepEqual(a.spokes.map((s) => s.angle), [0, 90, 180, 270])
  a.setSpokes([15, { angle: 20, length: 0.5 }])
  assert.deepEqual(a.spokes, [{ angle: 15, label: '15°' }, { angle: 20, length: 0.5 }])
})

test('polar axis: drawing', () => {
  // everything with the same style is one call: 2 circles and 4 spokes
  const a = new PolarAxis({ circles: [0.5, 1], spokes: 4 })
  let d = draw(a)
  assert.equal(d.calls.length, 1)
  assert.equal(d.calls[0][2], '#ccc')
  const parts = split(d.calls[0][1])
  assert.equal(parts.length, 6)
  for (const [x, y] of parts[1]) near(Math.hypot(x - 100, y - 100), 100, 1e-3)
  nearAll(parts[2].flat(), [100, 100, 200, 100], 1e-3)
  // labels: outside the circle, tick labels inside of it above the spoke
  const zero = d.texts.find((t) => t.text === '0°'), one = d.texts.find((t) => t.text === '1')
  assert.ok(zero.x - 6 > 200 && zero.y === 100)
  assert.ok(one.x + 3 < 200 && one.y + 5 < 100)
  // a style of its own splits the call
  a.spokes[1].lineColor = 'red'
  assert.deepEqual(draw(a).lines.map((c) => c[2]), ['#ccc', 'red', '#ccc'])
  // straight: corners on the spokes, closed
  d = draw(new PolarAxis({ circles: [1], spokes: 4, grid: 'straight', fillColor: 'blue' }))
  nearAll(split(d.lines[0][1])[0].flat().slice(0, 10), [200, 100, 100, 0, 0, 100, 100, 200, 200, 100], 1e-3)
  assert.equal(d.strips[0][1].length, 5 * 4)
  // 2 corners are not a polygon
  assert.ok(split(draw(new PolarAxis({ circles: [1], spokes: 2, grid: 'straight' })).lines[0][1])[0].length > 30)
  // on inverted axes labels still point outwards
  assert.ok(draw(new PolarAxis({ spokes: 4 }), view(1, { invertX: true })).texts.find((t) => t.text === '0°').x < 0)
})

test('polar axis: nothing to draw', () => {
  for (const radius of [0, -1, NaN, Infinity]) {
    const a = new PolarAxis({ radius })
    assert.equal(a.getXRange(), null)
    assert.equal(draw(a).calls.length, 0)
  }
  assert.equal(draw(new PolarAxis({ spokes: 0, circles: 0 })).calls.length, 0)
})

const fakePlot = (w, h) => ({
  rules: [], xAxis: new Axis({ edge: 'bottom' }), yAxis: new Axis({ edge: 'left' }), theme: { font: '10px sans-serif' },
  layout: { dpr: 1, plot: { x: 0, y: 0, w, h } },
})
globalThis.document ??= { createElement: () => ({ getContext: () => null }) } // for measuring text

test('round items add a rule and take it away again', () => {
  for (const make of [() => new PolarAxis(), () => new Phasor(), () => new Radar({ series: [[1, 2, 3]] }), () => new Coxcomb({ slices: [1, 2] })]) {
    const plot = fakePlot(400, 200), item = make(), other = make()
    item.onAdd(plot)
    other.onAdd(plot)
    assert.equal(plot.rules.length, 2)
    item.onRemove(plot)
    assert.equal(plot.rules.length, 1)
    plot.xAxis.min = plot.yAxis.min = -1
    plot.rules[0].apply(plot)
    near((plot.xAxis.max - plot.xAxis.min) / 400, (plot.yAxis.max - plot.yAxis.min) / 200)
    other.onRemove(plot)
    assert.equal(plot.rules.length, 0)
  }
})

test('polar axis: the range leaves room for the labels', () => {
  const a = new PolarAxis({ radius: 10, spokes: ['long label', 'b', 'c', 'd'] })
  assert.deepEqual(a.getXRange(), [-10, 10])
  const plot = fakePlot(300, 300)
  a.onAdd(plot)
  const [lo, hi] = a.getXRange()
  near(lo, -hi)
  // from the circle to the edge: gap and text (60 px without a browser)
  near((hi - 10) / (2 * hi) * 300, 6 + 60)
  assert.ok(a.getYRange()[1] < hi)
  a.onRemove()
  assert.deepEqual(a.getXRange(), [-10, 10])
})

test('radar: corners, fill and axis', () => {
  const radar = new Radar({ series: [{ values: [78, 83, 84, 76], color: '#ff0000', name: 'A' }, [1, 2, 3, 100]], labels: ['N', 'E', 'S', 'W'] })
  assert.deepEqual(radar.getXRange(), [-100, 100])
  assert.equal(radar.count, 8)
  const { strips, texts } = draw(radar, view(100))
  // from the top, clockwise; pairs with the center, closed
  nearAll(strips[0][1], [100, 22, 100, 100, 183, 100, 100, 100, 100, 184, 100, 100, 24, 100, 100, 100, 100, 22, 100, 100], 1e-3)
  assert.equal(strips[0][2], 'rgba(255,0,0,0.25)')
  assert.ok(texts.find((t) => t.text === 'N').y < 0 && texts.find((t) => t.text === 'E').x > 200)
  assert.deepEqual(radar.getLegendItems(), [{ label: 'A', fill: { color: 'rgba(255,0,0,0.25)', border: '#ff0000' } }])
})

test('radar: live changes', () => {
  const values = new Float64Array([1, 2, 3])
  const radar = new Radar({ series: [values] })
  let redraws = 0
  radar.onChange = () => redraws++
  assert.deepEqual(radar.getYRange(), [-3, 3])
  radar.axis.spokes[0].lineColor = 'red'
  values[1] = 9
  radar.update()
  assert.deepEqual(radar.getYRange(), [-10, 10])
  assert.equal(radar.axis.spokes[0].lineColor, 'red') // styles stay
  radar.setValues(0, [1, 1, 1, 1, 1])
  radar.getXRange()
  assert.equal(radar.axis.spokes.length, 5)
  radar.axis.update()
  assert.equal(redraws, 3)
})

test('radar: gaps, negative values, few spokes, values beyond the radius', () => {
  const at = (values) => draw(new Radar({ series: [values], radius: 10, axis: { circles: 0, lineWidth: 0 } }), view(10))
  let d = at([5, NaN, 5, 5])
  assert.equal(split(d.lines[0][1]).length, 2)
  nearAll(at([-5, 5, 5, 5]).strips[0][1].slice(0, 2), [100, 100], 1e-3)
  d = at([5])
  assert.equal(d.strips.length, 0)
  nearAll(d.lines[0][1].slice(0, 4), [100, 100, 100, 50], 1e-3)
  assert.equal(at([]).calls.length, 0)
  assert.deepEqual(new Radar({ series: [] }).getXRange(), [-1, 1])
  assert.deepEqual(new Radar({ series: [[0, NaN, -1]] }).getXRange(), [-1, 1])
  assert.deepEqual(new Radar({ series: [[5, 25, 5]], radius: 10 }).getXRange(), [-25, 25])
})

test('radar: axis below or above the data, hidden series', () => {
  const radar = new Radar({ series: [{ values: [1, 2, 3], lineWidth: 0 }], axis: { color: 'grey' } })
  assert.deepEqual(draw(radar).calls.map((c) => c[0]), ['polyline', 'strip'])
  radar.axisOnTop = true
  assert.deepEqual(draw(radar).calls.map((c) => c[0]), ['strip', 'polyline'])
  radar.series[0].visible = false
  assert.deepEqual(draw(radar).calls.map((c) => c[0]), ['polyline'])
})

test('phasor: arrows of one color are one call', () => {
  const p = new Phasor({ color: 'red', points: [{ angle: 0, radius: 1, label: 'a' }, { angle: 90, radius: -1, label: 'b' }, { angle: 0, radius: 0, label: 'c' }, { angle: NaN, radius: 1 }] })
  let { calls, texts } = draw(p)
  assert.equal(calls.length, 1)
  assert.equal(p.lastDrawnPoints, 2)
  // tip of the first arrow, on the axis; the second one points down
  nearAll(calls[0][1].slice(12, 16), [200, 100, 200, 100], 1e-3)
  nearAll(calls[0][1].slice(32, 36), [100, 200, 100, 200], 1e-3)
  assert.ok(texts[0].x > 200 && texts[1].y > 200 && texts[2].x > 100)
  nearAll(p.getXRange(), [0, 1])
  p.points[1].color = 'blue'
  assert.deepEqual(draw(p).calls.map((c) => c[2]), ['red', 'blue'])
  p.setPoints([])
  assert.equal(p.getXRange(), null)
  assert.equal(draw(p).calls.length, 0)
})

test('phasor: follows its axis', () => {
  const axis = new PolarAxis({ x: 5, y: 5, rotation: 90, clockwise: true })
  const p = new Phasor({ axis, points: [{ angle: 90, radius: 2 }] })
  nearAll(p.getXRange(), [5, 7])
  axis.clockwise = false
  nearAll(p.getXRange(), [3, 5])
})

test('coxcomb: slices, hit test, labels', () => {
  const c = new Coxcomb({ slices: [{ value: 5, label: 'a', color: '#f00' }, { value: 10, label: 'b', color: '#0f0' }, 0, -3] })
  assert.deepEqual(c.getXRange(), [-10, 10])
  const v = view(10)
  const { strips, texts } = draw(c, v)
  assert.deepEqual(strips.map((s) => s[2]), ['#f00', '#0f0'])
  const d = strips[1][1]
  nearAll(d.slice(0, 4), [200, 100, 100, 100], 1e-3) // from the right to the bottom
  nearAll(d.slice(-4), [100, 200, 100, 100], 1e-3)
  assert.ok(texts.find((t) => t.text === 'b').x > 170)
  assert.equal(c.sliceAt(110, 90, v), 0)
  assert.equal(c.sliceAt(160, 40, v), -1) // beyond slice 0
  assert.equal(c.sliceAt(160, 160, v), 1)
  assert.equal(c.sliceAt(90, 110, v), -1)
  assert.deepEqual(c.getLegendItems(), [{ label: 'a', fill: { color: '#f00' } }, { label: 'b', fill: { color: '#0f0' } }])
  c.labels = 'value'
  c.labelDistance = 0.5
  assert.deepEqual(draw(c, view(10)).texts.filter((t) => t.style.color).map((t) => t.text), ['5', '10', '0', '-3'])
  c.setValues([1, 2, 3, 4])
  assert.deepEqual(c.slices.map((s) => s.value), [1, 2, 3, 4])
})

test('coxcomb: one slice, none, NaN', () => {
  const one = draw(new Coxcomb({ slices: [3] }), view(3))
  const p = split(one.lines.at(-1)[1])
  assert.equal(p.length, 1)
  for (const [x, y] of p[0]) near(Math.hypot(x - 100, y - 100), 100, 1e-3) // no line to the center
  assert.equal(draw(new Coxcomb({ slices: [] })).strips.length, 0)
  assert.equal(new Coxcomb({ slices: [] }).sliceAt(100, 100, view()), -1)
  assert.equal(draw(new Coxcomb({ slices: [NaN, NaN] })).strips.length, 0)
})
