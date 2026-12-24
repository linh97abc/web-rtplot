import assert from 'node:assert/strict'
import test from 'node:test'
import { Axis, Colormap, DateTimeTicks, RadialGauge, ScaleBar, VectorField, siFormat } from '../dist/index.js'

const near = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`)
const nearAll = (a, b, eps) => { assert.equal(a.length, b.length); a.forEach((x, i) => near(x, b[i], eps)) }

/** View without a browser on a w × h px area; `texts` collects what is written */
const view = (x, y, { w = 100, h = 100, dpr = 1, xAxis = {}, yAxis = {} } = {}) => {
  const ax = new Axis({ edge: 'bottom', ...xAxis }), ay = new Axis({ edge: 'left', ...yAxis })
  const project = (a, [lo, hi], p0, p1) => {
    if (a.inverted) [p0, p1] = [p1, p0]
    const f = a.scale.forward, k = (p1 - p0) / (f(hi) - f(lo))
    return (v) => p0 + (f(v) - f(lo)) * k
  }
  const texts = []
  return {
    texts, xAxis: ax, yAxis: ay, xMin: x[0], xMax: x[1], yMin: y[0], yMax: y[1], left: 0, top: 0, width: w, height: h, dpr,
    linearX: !ax.isLog, linearY: !ay.isLog,
    xToPx: project(ax, x, 0, w), yToPx: project(ay, y, h, 0),
    text: (text, px, py, style) => texts.push({ text, x: px, y: py, ...style }),
    measureText: (s, font = '10px x') => ({ width: s.length * parseFloat(font.match(/([\d.]+)px/)[1]) * 0.6 * dpr, height: 10 * dpr }),
    theme: { plotBackground: '#ffffff', text: '#000000', font: '10px x' }, panel: null,
  }
}
/** Calls made to the renderer; arrays are copied, like a real renderer has to */
const drawn = (item, v) => {
  const calls = []
  const r = new Proxy({}, { get: (_, k) => (...a) => calls.push([k, ...a.map((x) => x instanceof Float32Array ? x.slice() : x)]) })
  item.draw(r, v)
  return calls
}
const pick = (calls, name) => calls.filter((c) => c[0] === name)

// ---- vector field ----

/** Arrows as [tail x, tail y, tip x, tip y], heads included */
const arrowsOf = (field, v) => {
  const calls = drawn(field, v)
  const tips = new Map()
  for (const [, d, count] of pick(calls, 'strip')) {
    assert.equal(count % 3, 0)
    for (let i = 0; i < count; i += 3) {
      const o = i * 4
      assert.deepEqual([d[o], d[o + 1]], [d[o + 2], d[o + 3]])
      for (let k = 8; k < 12; k++) assert.ok(Number.isNaN(d[o + k]))
      tips.set([(d[o + 4] + d[o + 6]) / 2, (d[o + 5] + d[o + 7]) / 2].map((p) => p.toFixed(2)).join(), [d[o], d[o + 1]])
    }
  }
  return pick(calls, 'segments').flatMap(([, d, count, color, width]) => Array.from({ length: count }, (_, i) => {
    const [xa, ya, xb, yb] = d.subarray(i * 4, i * 4 + 4)
    const tip = tips.get([xb, yb].map((p) => p.toFixed(2)).join())
    return { at: [xa, ya, ...(tip ?? [xb, yb])], color, width, head: !!tip }
  }))
}

test('vector field: grid order, direction, length and anchor', () => {
  const opts = { xs: [2, 8], ys: [3, 6], u: [4, 0, -2, 0], v: [0, 4, 0, NaN], maxLength: 20 }
  const v = view([0, 10], [0, 10])
  const at = (o, w = v) => arrowsOf(new VectorField({ ...opts, ...o }), w).map((a) => a.at).sort((a, b) => a[0] - b[0] || a[1] - b[1])
  // row by row from ys[0]; the length goes by the longest vector, y goes up
  const tail = at({ anchor: 'tail' })
  assert.equal(tail.length, 3) // NaN is left out
  nearAll(tail[0], [20, 40, 10, 40])
  nearAll(tail[1], [20, 70, 40, 70])
  nearAll(tail[2], [80, 70, 80, 50])
  nearAll(at({ anchor: 'center' })[1], [25, 40, 15, 40])
  nearAll(at({ anchor: 'tip' })[0], [0, 70, 20, 70])
  // on inverted axes it still points to larger values
  nearAll(at({ anchor: 'tail' }, view([0, 10], [0, 10], { xAxis: { inverted: true } }))[1], [80, 40, 90, 40])
  // sizes are CSS pixels
  const big = at({ anchor: 'tail' }, view([0, 10], [0, 10], { w: 200, h: 200, dpr: 2 }))
  nearAll(big[1], [40, 140, 80, 140])
  assert.deepEqual(new Set(at({ minLength: 20 }).map(([a, b, c, d]) => Math.round(Math.hypot(c - a, d - b)))), new Set([20]))
})

test('vector field: data units follow the axes, also on a log axis', () => {
  const opts = { xs: [10], ys: [5], u: [90], v: [2], scale: 1, anchor: 'tail' }
  nearAll(arrowsOf(new VectorField(opts), view([0, 200], [0, 10]))[0].at, [5, 50, 50, 30])
  nearAll(arrowsOf(new VectorField(opts), view([1, 1000], [0, 10], { xAxis: { scale: 'log10' } }))[0].at, [33.333, 50, 66.667, 30])
  const f = new VectorField(opts)
  assert.deepEqual([f.getXRange(), f.getYRange()], [[10, 100], [5, 7]]) // both ends
  // far beyond 32-bit precision, the part in view stays in place
  const [a] = arrowsOf(new VectorField({ xs: [0], ys: [5], u: [1e12], v: [0], scale: 1 }), view([0, 10], [0, 10]))
  assert.ok(a.at.every((p) => Math.abs(p) < 2e4))
  near(a.at[1], 50)
})

test('vector field: colors, range and color source', () => {
  const colormap = Colormap.fromColors(['#000000', '#ffffff'])
  const f = new VectorField({ xs: [1, 5, 9], ys: [5], u: [3, 0, 0], v: [4, 1, 0], colormap })
  assert.deepEqual(f.getColorRange(), [0, 5])
  const v = view([0, 10], [0, 10])
  const a = arrowsOf(f, v)
  assert.equal(a.length, 2) // an arrow of length 0 is not drawn
  assert.equal(a[1].color, colormap.color(1 - 1 / 128)) // the longest one last
  f.range = [0, 10]
  assert.deepEqual(f.getColorRange(), [0, 10])
  assert.equal(arrowsOf(f, v)[1].color, colormap.color(0.5 + 1 / 128)) // the middle of one of 64 steps
  f.colormap = 'plasma'
  assert.equal(f.colormap.name, 'plasma')
  // one color: one call for the lines and one for the heads
  const one = drawn(new VectorField({ xs: [1, 5, 9], ys: [5], u: [3, 2, 1], v: [4, 1, 0], color: '#123456', maxLength: 30 }), v)
  assert.deepEqual(one.map((c) => [c[0], c[3]]), [['segments', '#123456'], ['strip', '#123456']])
})

test('vector field: updates in place, setData, points and bad sizes', () => {
  const xs = Float64Array.of(1, 2, 3), ys = Float64Array.of(7, 8, 9), u = Float32Array.of(1, 1, 1), w = new Float32Array(3)
  const f = new VectorField({ xs, ys, u, v: w })
  let changes = 0
  f.onChange = () => changes++
  assert.deepEqual([f.count, f.getXRange(), f.getYRange()], [3, [1, 3], [7, 9]])
  u[1] = 6
  xs[2] = 30
  f.update()
  assert.deepEqual([f.getColorRange(), f.getXRange(), changes], [[1, 6], [1, 30], 1])
  f.setData({ xs: [0, 1], ys: [0, 1], u: [1, 2, 3, 4], v: [0, 0, 0, 0] })
  assert.deepEqual([f.count, f.getColorRange(), changes], [4, [1, 4], 2])
  assert.throws(() => f.setData({ u: [1, 2, 3], v: [1, 2, 3] }))
  assert.throws(() => f.setData({ v: [1] }))
  assert.equal(f.count, 4) // unchanged after an error
  assert.deepEqual(new VectorField({ xs: [-1, 0, 5], ys: [1, 1, 1], u, v: w }).getXRange(undefined, true), [5, 5])
})

test('vector field: automatic length goes by the distance between the arrows', () => {
  const length = (n, w, h) => {
    const at = Float64Array.from({ length: n }, (_, i) => i), one = new Float32Array(n * n).fill(1)
    const [a] = arrowsOf(new VectorField({ xs: at, ys: at, u: one, v: new Float32Array(n * n) }), view([0, n - 1], [0, n - 1], { w, h })).map((a) => a.at)
    return a[2] - a[0]
  }
  near(length(11, 200, 200), 20)
  near(length(11, 400, 100), 20)
  near(length(11, 900, 900), 40) // at most
  near(length(101, 200, 200), 8) // at least
})

test('vector field: nothing to draw', () => {
  const v = view([0, 10], [0, 10])
  for (const [u, w] of [[[0, 0], [0, 0]], [[NaN, NaN], [1, 1]], [[Infinity, NaN], [1, 1]]]) {
    const f = new VectorField({ xs: [1, 2], ys: [1], u, v: w })
    assert.deepEqual(drawn(f, v), [])
    assert.deepEqual(f.getColorRange(), [0, 1])
  }
  const empty = new VectorField({ xs: [], ys: [], u: [], v: [] })
  assert.deepEqual([drawn(empty, v), empty.getXRange(), empty.nearest(1, 1, v)], [[], null, null])
  assert.equal(new VectorField({ xs: [NaN], ys: [1], u: [1], v: [1] }).getXRange(), null)
})

test('vector field: only arrows in view, in few calls', () => {
  const n = 300, xs = Float64Array.from({ length: n }, (_, i) => i), u = Float32Array.from({ length: n * n }, (_, i) => 1 + (i % 97)), w = new Float32Array(n * n)
  const f = new VectorField({ xs, ys: xs, u, v: w, maxLength: 5, lineWidth: 0.1 })
  const v = view([99.5, 109.5], [99.5, 109.5])
  assert.equal(arrowsOf(f, v).length, 100)
  assert.equal(f.lastDrawnPoints, 100)
  // an arrow from outside that reaches into the view
  f.maxLength = 12
  assert.ok(arrowsOf(f, v).length > 100)
  const all = drawn(f, view([0, n], [0, n], { w: 1000, h: 1000 }))
  assert.equal(f.lastDrawnPoints, n * n)
  assert.ok(all.length <= 128, `${all.length} calls`)
  assert.equal(pick(all, 'segments').reduce((s, c) => s + c[2], 0), n * n)
  const points = new VectorField({ xs: Float64Array.of(-5, 5, 50), ys: Float64Array.of(5, 5, 5), u: [1, 1, 1], v: [0, 0, 0], maxLength: 5 })
  assert.equal(arrowsOf(points, view([0, 10], [0, 10])).length, 1)
})

test('vector field: nearest arrow', () => {
  const v = view([0, 10], [0, 10])
  const f = new VectorField({ xs: [2, 8], ys: [2, 8], u: [1, 1, 1, NaN], v: [1, 1, 1, 1] })
  assert.deepEqual(f.nearest(78, 81, v), { index: 1, x: 8, y: 2, px: 80, py: 80, distance: Math.hypot(2, 1) })
  assert.equal(f.nearest(80, 20, v), null) // NaN
  const p = new VectorField({ xs: [2, 8, 3], ys: [2, 8, 9], u: [1, 1, 1], v: [1, 1, 1] })
  assert.equal(p.nearest(31, 12, v).index, 2)
})

// ---- radial gauge ----

/** Rings of one draw: [inner radius, outer radius, start angle, end angle] in degrees clockwise from the top, without round ends */
const ringsOf = (g, v = view([-1, 1], [-1, 1], { w: 200, h: 200 })) => pick(drawn(g, v), 'strip').map(([, d, count, color]) => {
  const deg = (k) => Math.atan2(d[k] - 100, 100 - d[k + 1]) * 180 / Math.PI, dist = (k) => Math.hypot(d[k] - 100, d[k + 1] - 100)
  const o = (count - 1) * 4
  return { inner: dist(2), outer: dist(0), from: deg(0), to: deg(o), color, count }
})

test('radial gauge: rings, order, direction', () => {
  const opts = { gauges: [{ value: 50, color: '#ff0000' }, { value: 100, color: '#00ff00' }], hole: 0.2, spacing: 0, caps: 'flat', angularRange: 180, backgroundOpacity: 0 }
  let [a, b] = ringsOf(new RadialGauge(opts))
  nearAll([a.inner, a.outer, a.from, a.to], [20, 60, 0, 90])
  nearAll([b.inner, b.outer, b.from], [60, 100, 0])
  near(Math.abs(b.to), 180)
  ;[a, b] = ringsOf(new RadialGauge({ ...opts, order: 'outside-in', clockwise: false, startAngle: -90, max: 200 }))
  nearAll([a.inner, a.outer, a.from, a.to], [60, 100, -90, -135])
  near(b.inner, 20)
  const g = new RadialGauge({ ...opts, spacing: 0.5 })
  ;[a, b] = ringsOf(g)
  nearAll([a.inner, a.outer, b.inner, b.outer], [20, 52, 68, 100])
  const v = view([-1, 1], [-1, 1], { w: 200, h: 200 })
  assert.deepEqual([[130, 100], [100, 180], [160, 100], [100, 100]].map(([x, y]) => g.gaugeAt(x, y, v)), [0, 1, -1, -1])
})

test('radial gauge: round, also on axes with different scales, and reaching exactly its radius', () => {
  const g = new RadialGauge({ gauges: [3], max: 4, hole: 0.5 })
  const [, [, d, count]] = pick(drawn(g, view([-4, 4], [-1, 1], { w: 200, h: 200 })), 'strip')
  for (let i = 0; i < count * 2; i++) {
    const r = Math.hypot(d[i * 2] - 100, d[i * 2 + 1] - 100)
    assert.ok(r <= 25.001 && r >= 12.499, String(r))
  }
  assert.deepEqual([g.getXRange(), g.getYRange()], [[-1, 1], [-1, 1]])
  const holes = [[1], [1, 2]].map((gauges) => ringsOf(new RadialGauge({ gauges }))[0].inner)
  nearAll(holes, [70, 25])
})

test('radial gauge: negative values share the scale with the others', () => {
  const [a, b] = ringsOf(new RadialGauge({ gauges: [30, -10], caps: 'flat', backgroundOpacity: 0 }))
  near(Math.abs(b.to), 90)
  assert.ok(b.to < 0)
  near(a.to, -90) // 270° clockwise
  const back = ringsOf(new RadialGauge({ gauges: [30, -10], caps: 'flat', angularRange: 200 }))
  nearAll([back[0].from, back[0].to, back[2].from, back[2].to], [-50, 150, 0, 150])
})

test('radial gauge: sequential and single mode', () => {
  const opts = { gauges: [10, 20, 30], caps: 'flat', backgroundOpacity: 0, max: 120 }
  const seq = ringsOf(new RadialGauge({ ...opts, mode: 'sequential' }))
  nearAll(seq.flatMap((r) => [r.from, r.to]), [0, 30, 30, 90, 90, 180])
  const g = new RadialGauge({ ...opts, mode: 'single', hole: 0.5 })
  const one = ringsOf(g)
  assert.ok(one.every((r) => Math.abs(r.inner - 50) < 1e-3 && Math.abs(r.outer - 100) < 1e-3))
  const v = view([-1, 1], [-1, 1], { w: 200, h: 200 })
  assert.deepEqual([g.gaugeAt(115, 26, v), g.gaugeAt(175, 100, v), g.gaugeAt(170, 135, v), g.gaugeAt(25, 100, v), g.gaugeAt(100, 100, v)], [0, 2, 2, -1, -1])
})

test('radial gauge: empty, all zero, NaN, infinite', () => {
  assert.deepEqual(ringsOf(new RadialGauge({ gauges: [] })), [])
  for (const value of [0, NaN]) {
    const v = view([-1, 1], [-1, 1], { w: 200, h: 200 }), g = new RadialGauge({ gauges: [value] })
    assert.equal(ringsOf(g, v).length, 1) // only the background
    assert.deepEqual(v.texts.map((t) => t.text), value === 0 ? ['0'] : [])
  }
  for (const c of drawn(new RadialGauge({ gauges: [Infinity, 1, -Infinity], min: -5, max: 5 }), view([-1, 1], [-1, 1]))) assert.ok(c[1].every(Number.isFinite))
  for (const c of drawn(new RadialGauge({ gauges: [Infinity, 1] }), view([-1, 1], [-1, 1]))) assert.ok(c[1].every(Number.isFinite))
})

test('radial gauge: text in the hole fits', () => {
  const font = (centerText) => {
    const v = view([-1, 1], [-1, 1], { w: 200, h: 200 })
    drawn(new RadialGauge({ gauges: [1], labels: 'none', hole: 0.5, centerText }), v)
    return parseFloat(v.texts[0].font)
  }
  assert.equal(font('75%'), 10)
  near(font('x'.repeat(30)), 5) // 180 px of text in 90 px
})

test('radial gauge: live values, labels and legend', () => {
  const g = new RadialGauge({ gauges: [{ value: 1, label: 'A', color: '#ff0000' }, { value: 2, color: '#00ff00' }], max: 10 })
  let changes = 0
  g.onChange = () => changes++
  g.setValues(Float32Array.of(5, 7.126, 10))
  assert.deepEqual([g.count, changes, g.gauges[0].label], [3, 1, 'A'])
  assert.ok(g.gauges[2].color)
  const v = view([-1, 1], [-1, 1], { w: 400, h: 400 })
  drawn(g, v)
  assert.deepEqual(v.texts.map((t) => t.text), ['5', '7.13', '10'])
  // upright, whatever the angle
  assert.ok(v.texts.every((t) => t.rotation <= 91 || t.rotation >= 269 || Math.abs(t.rotation) <= 91))
  assert.deepEqual(g.getLegendItems(), [{ label: 'A', fill: { color: '#ff0000' } }])
  g.setValues([1])
  assert.equal(g.count, 1)
})

// ---- scale bar ----

const bar = (opts, v) => {
  const calls = drawn(new ScaleBar({ background: '', color: '#000000', ...opts }), v)
  const rects = pick(calls, 'rects').flatMap(([, d, count]) => Array.from({ length: count }, (_, i) => [...d.subarray(i * 4, i * 4 + 4)]))
  return { rects, texts: v.texts }
}

test('scale bar: round length for the zoom level, L shape in the corner', () => {
  const v = view([0, 1000], [0, 1], { w: 1000, h: 500 })
  const { rects: [h, w], texts } = bar({ xUnit: 'ms' }, v)
  assert.deepEqual(texts.map((t) => t.text), ['100 ms', '0.1'])
  near(h[2], 100) // 100 units at 1 px each
  near(w[3] + h[3], 50) // the corner belongs to the first bar
  near(h[0] + h[2], w[0] + w[2]) // the same outer corner
  near(h[1], w[1] + w[3])
  assert.ok(texts[0].y > h[1] + h[3] && texts[1].x > w[0] + w[2])
  assert.ok(texts[1].x + 18 <= 990.5 && texts[0].y + 10 <= 490.5)
  for (const [alignment, left, top] of [['upper-left', true, true], ['lower-left', true, false], ['upper-right', false, true]]) {
    const u = view([0, 1000], [0, 1], { w: 1000, h: 500 }), { rects: [a, b] } = bar({ alignment }, u)
    assert.equal(a[0] < 500, left)
    assert.equal(a[1] < 250, top)
    assert.equal(b[0] <= a[0], left)
  }
})

test('scale bar: always 1, 2 or 5 × 10ⁿ and near the wanted size', () => {
  for (let e = -12; e < 15; e += 0.37) {
    const span = 10 ** e, v = view([0, span], [0, 1], { w: 1000 })
    const { rects: [[, , w]], texts } = bar({ y: false }, v)
    assert.ok(w > 47 && w <= 120.001, `${w} px for ${span}`)
    near(+texts[0].text / (w / 1000 * span), 1, 1e-6)
    assert.match((+texts[0].text).toExponential(), /^[125]e/)
  }
})

test('scale bar: fixed length, single axis, too long or too small', () => {
  const { rects, texts } = bar({ x: 5, y: 0.25, xFormat: (n) => `${n * 2} mV`, yUnit: 'µF' }, view([0, 50], [-1, 1], { w: 500, h: 400 }))
  near(rects[0][2], 50)
  assert.deepEqual(texts.map((t) => t.text), ['10 mV', '0.25 µF'])
  assert.equal(bar({ x: 5, y: false }, view([0, 50], [0, 1])).rects.length, 1)
  for (const x of [51, 0.001, 0, -3, NaN]) assert.equal(bar({ x, y: false }, view([0, 50], [0, 1])).rects.length, 0)
})

test('scale bar: log axis shows a factor', () => {
  const log = { w: 1000, xAxis: { scale: 'log10' } }
  let r = bar({ y: false }, view([1, 1e10], [0, 1], log))
  near(r.rects[0][2], 100)
  assert.equal(r.texts[0].text, '×10')
  r = bar({ y: false }, view([1e-150, 1e150], [0, 1], log))
  assert.equal(r.texts[0].text, '×10³⁶')
  r = bar({ y: false }, view([100, 200], [0, 1], log)) // less than a factor of 2
  assert.match(r.texts[0].text, /^×1\.\d+$/)
  near(r.rects[0][2], Math.log10(+r.texts[0].text.slice(1)) / Math.log10(2) * 1000)
  assert.equal(bar({ x: 100, y: false }, view([1, 1e10], [0, 1], log)).texts[0].text, '×100')
})

test('scale bar: time on a date axis', () => {
  const label = (span, unit = 'ms') => bar({ y: false }, view([1.7e12, 1.7e12 + span], [0, 1], { w: 1000, xAxis: { ticks: new DateTimeTicks({ unit }) } })).texts[0].text
  const H = 3600e3
  assert.deepEqual([10, 900, 60e3, 3 * H, 24 * H, 24 * 20 * H, 24 * 365.25 * 100 * H].map((s) => label(s)), ['1 ms', '100 ms', '5 s', '15 min', '2 h', '2 d', '10 y'])
  assert.equal(label(3 * 3600, 's'), '15 min')
  assert.equal(label(0.5), '50 µs')
})

test('scale bar: inverted axes give the same bars; no effect on auto-scale', () => {
  const a = bar({}, view([3, 7], [0, 2], { w: 300, h: 300 })), b = bar({}, view([3, 7], [0, 2], { w: 300, h: 300, xAxis: { inverted: true }, yAxis: { inverted: true } }))
  assert.deepEqual(a, b)
  const s = new ScaleBar()
  assert.deepEqual([s.getXRange(), s.getYRange(), s.getLegendItems()], [null, null, []])
})

test('siFormat', () => {
  const f = siFormat('V')
  assert.deepEqual([0, 0.0002, -0.05, 1, 999, 1000, 2.5e7, 1e-9, 1e-3].map(f), ['0 V', '200 µV', '-50 mV', '1 V', '999 V', '1 kV', '25 MV', '1 nV', '1 mV'])
})
