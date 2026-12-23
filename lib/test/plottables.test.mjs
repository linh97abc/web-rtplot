import assert from 'node:assert/strict'
import test from 'node:test'
import { HorizontalLine, HorizontalSpan, Scatter, FloatBuffer, linearScale, log10Scale } from '../dist/index.js'
import { connect, fillStrip, Path, reduceColumns, writePath } from '../dist/plottables/path.js'
import { PointGrid } from '../dist/plottables/PointGrid.js'
import { arrangeLegend } from '../dist/plottables/Legend.js'
import { bubbleOutline } from '../dist/plottables/TextLabel.js'
import { createProjection } from '../dist/axes/scale.js'

const path = (pts) => {
  const p = new Path()
  for (const [x, y] of pts) p.push(x, y)
  return p
}
const list = (p) => Array.from({ length: p.count }, (_, i) => [p.data[i * 2], p.data[i * 2 + 1]])
const floats = (b) => Array.from({ length: b.length / 2 }, (_, i) => [b.data[i * 2], b.data[i * 2 + 1]])
const random = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647

/** View of 1000 × 500 px, 1 px per unit on linear axes */
function view(over = {}) {
  const { xScale = linearScale, yScale = linearScale, xMin = 0, xMax = 1000, yMin = 0, yMax = 500 } = over
  const px = createProjection(xScale, xMin, xMax, 0, 1000), py = createProjection(yScale, yMin, yMax, 500, 0)
  return {
    xAxis: { scale: xScale }, yAxis: { scale: yScale }, xMin, xMax, yMin, yMax, left: 0, top: 0, width: 1000, height: 500, dpr: 1,
    linearX: px.linear, linearY: py.linear, xAxisOffset: 0, yAxisOffset: 0, xToPx: px.toPx, yToPx: py.toPx, pxToX: px.fromPx, pxToY: py.fromPx,
  }
}

test('step styles', () => {
  const src = path([[0, 0], [10, 5], [NaN, NaN], [20, 1], [30, 2]]), out = new Path()
  connect(src, 'step-after', 0.5, true, out)
  assert.deepEqual(list(out), [[0, 0], [10, 0], [10, 5], [NaN, NaN], [20, 1], [30, 1], [30, 2]])
  connect(src, 'step-before', 0.5, true, out)
  assert.deepEqual(list(out).slice(0, 3), [[0, 0], [0, 5], [10, 5]])
  connect(src, 'step-center', 0.5, true, out)
  assert.deepEqual(list(out).slice(0, 4), [[0, 0], [5, 0], [5, 5], [10, 5]])
})

test('smooth curve passes through all points; without overshoot it stays between neighbors', () => {
  const pts = [[0, 0], [100, 0], [200, 300], [300, 300], [400, 10], [500, 0]], out = new Path()
  const beyond = (overshoot) => {
    connect(path(pts), 'smooth', 0.5, overshoot, out)
    const got = list(out)
    for (const p of pts) assert.ok(got.some((q) => q[0] === p[0] && q[1] === p[1]))
    let worst = 0
    for (const [x, y] of got) {
      const i = Math.min(pts.length - 2, Math.floor(x / 100))
      worst = Math.max(worst, Math.min(pts[i][1], pts[i + 1][1]) - y, y - Math.max(pts[i][1], pts[i + 1][1]))
    }
    return worst
  }
  assert.ok(beyond(true) > 5)
  assert.ok(beyond(false) < 1e-9)
})

test('reduceColumns keeps first, extremes, last and gaps', () => {
  const p = path([[0.1, 5], [0.2, 9], [0.3, 6], [0.4, 1], [0.5, 4], [1.5, 2], [NaN, NaN], [2, 7]])
  reduceColumns(p)
  assert.deepEqual(list(p), [[0.1, 5], [0.2, 9], [0.4, 1], [0.5, 4], [1.5, 2], [NaN, NaN], [2, 7]])
  const r = random(1), big = path(Array.from({ length: 50_000 }, (_, i) => [i / 100, r()]))
  reduceColumns(big)
  assert.ok(big.count <= 2000)
  const single = path([[3.1, 1], [3.2, 1], [3.3, 1]])
  reduceColumns(single)
  assert.deepEqual(list(single), [[3.1, 1], [3.3, 1]])
})

test('writePath leaves out invisible parts and keeps the slope of far-reaching lines', () => {
  const out = new FloatBuffer(8), box = { left: 0, top: 0, right: 100, bottom: 100 }
  writePath(path([[-50, 10], [-10, 20], [50, 50], [150, 60], [200, 70]]), out, box)
  assert.deepEqual(floats(out), [[-10, 20], [50, 50], [150, 60], [NaN, NaN]])
  // from (50, 50) with slope 2 to a point a billion pixels away
  writePath(path([[50, 50], [50 + 1e9, 50 + 2e9]]), out, box)
  const [a, b] = floats(out)
  assert.ok(Math.abs((b[1] - a[1]) / (b[0] - a[0]) - 2) < 1e-3)
  assert.ok(floats(out).every(([x, y]) => Math.abs(x) <= 30_000 && Math.abs(y) <= 30_000))
})

test('fillStrip: one-sided fill meets the base line exactly at the crossing', () => {
  const line = new FloatBuffer(8), out = new FloatBuffer(8)
  writePath(path([[0, 0], [10, 20]]), line, null)
  fillStrip(line, 10, -1, out)
  assert.deepEqual([...out.data.subarray(0, out.length)], [0, 0, 0, 10, 5, 10, 5, 10, 10, 10, 10, 10])
  fillStrip(line, 10, 1, out)
  assert.deepEqual([...out.data.subarray(0, out.length)], [0, 10, 0, 10, 5, 10, 5, 10, 10, 20, 10, 10])
})

test('PointGrid agrees with a full search', () => {
  const r = random(7), n = 5000
  const us = new Float64Array(n), vs = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    us[i] = i % 10 ? r() * 0.01 : r() * 100 // most of them in one dense spot
    vs[i] = i === 5 ? NaN : r()
  }
  const g = new PointGrid(us, vs)
  for (let q = 0; q < 300; q++) {
    const u = q % 2 ? r() * 0.02 : r() * 100, v = r()
    let best = Infinity
    for (let i = 0; i < n; i++) best = Math.min(best, Math.hypot((us[i] - u) * 10, (vs[i] - v) * 500) || Infinity)
    const k = g.nearest(u, v, 10, 500, 50)
    if (best > 50) assert.equal(k, -1)
    else assert.ok(Math.abs(Math.hypot((us[k] - u) * 10, (vs[k] - v) * 500) - best) < 1e-9)
  }
  assert.equal(new PointGrid(new Float64Array(0), new Float64Array(0)).nearest(0, 0, 1, 1, 9), -1)
  assert.equal(new PointGrid(Float64Array.of(3, 3), Float64Array.of(4, 5)).nearest(3, 4.9, 1, 1, 9), 1)
})

test('Scatter: ranges, scale and offset, update, nearest', () => {
  const xs = [3, 1, 2, NaN, 4], ys = [30, -10, 20, 5, NaN]
  const s = new Scatter({ name: 's', color: '#000', xs, ys })
  assert.deepEqual(s.getXRange(), [1, 3])
  assert.deepEqual(s.getYRange(), [-10, 30])
  assert.deepEqual(s.getYRange([1.5, 3.5]), [20, 30])
  assert.deepEqual(s.getYRange(undefined, true), [20, 30])
  s.xScale = -100
  s.xOffset = 500
  s.yOffset = 100
  assert.deepEqual(s.getXRange(), [200, 400])
  const v = view()
  const h = s.nearest(395, 405, v)
  assert.equal(h.index, 1)
  assert.deepEqual([h.x, h.y, h.px, h.py], [400, 90, 400, 410])
  assert.equal(s.nearest(900, 10, v), null)
  xs[1] = 0
  s.update()
  assert.deepEqual(s.getXRange(), [200, 500])
  assert.equal(s.nearest(400, 410, v), null)
  s.fillTo = -500
  assert.deepEqual(s.getYRange(), [-500, 130])
  assert.throws(() => s.setData([1, 2], [1]), /same length/)
})

test('Scatter: sorted data gives the same visible range as a full search; nearest on log axes', () => {
  const xs = Float64Array.from({ length: 1000 }, (_, i) => i), ys = xs.map((x) => Math.sin(x) * x)
  const s = new Scatter({ name: 's', color: '#000', xs, ys, lineWidth: 0 })
  let lo = Infinity, hi = -Infinity
  for (let i = 100; i <= 200; i++) {
    lo = Math.min(lo, ys[i])
    hi = Math.max(hi, ys[i])
  }
  assert.deepEqual(s.getYRange([99.5, 200.5]), [lo, hi])
  const g = new Scatter({ name: 'g', color: '#000', xs: [0, 1, 10, 100], ys: [5, 1, 10, 100] })
  const v = view({ xScale: log10Scale, yScale: log10Scale, xMin: 1, xMax: 1000, yMin: 1, yMax: 1000 })
  assert.equal(g.nearest(v.xToPx(12), v.yToPx(9), v).index, 2)
})

test('Scatter.pointsIn', () => {
  const s = new Scatter({ color: '#000', xs: [3, 1, NaN, 2, 5], ys: [30, 10, 20, NaN, 50], xScale: -1, yScale: 2, yOffset: 1, maxIndex: 3 })
  assert.deepEqual(s.pointsIn([-4, 0], [0, 100]), [0, 1])
  assert.deepEqual(s.pointsIn([-3, -3], [61, 61]), [0]) // edges belong to the rectangle
  assert.deepEqual(s.pointsIn([0, -2], [100, 0]), [1]) // in any order
  const r = random(3), xs = Float64Array.from({ length: 2000 }, r).sort(), ys = xs.map(r)
  const sorted = new Scatter({ color: '#000', xs, ys, xOffset: 10 })
  const want = [...xs.keys()].filter((i) => xs[i] + 10 >= 10.2 && xs[i] + 10 <= 10.4 && ys[i] >= 0.5 && ys[i] <= 0.9)
  assert.ok(want.length > 50)
  assert.deepEqual(sorted.pointsIn([10.2, 10.4], [0.5, 0.9]), want)
})

test('dragging keeps the distance to the mouse and snaps', () => {
  const v = view(), at = (px, py) => ({ px, py, view: v })
  const seen = []
  const line = new HorizontalLine({ y: 100, color: '#000', draggable: true, snap: (y) => Math.round(y / 10) * 10, onDrag: (y) => seen.push(y) })
  assert.equal(line.hit(500, 350, v), null)
  const h = line.hit(500, 403, v) // the line is at pixel 400
  h.drag(at(500, 353))
  assert.equal(line.y, 150)
  assert.deepEqual(seen, [150])

  assert.deepEqual(line.getYRange(), [100, 100]) // the axes stay in place until it is released
  h.end(at(500, 353))
  assert.deepEqual(line.getYRange(), [150, 150])

  const span = new HorizontalSpan({ x1: 300, x2: 200, color: '#000', draggable: true })
  span.hit(301, 50, v).drag(at(351, 50)) // edge
  assert.deepEqual([span.x1, span.x2], [350, 200])
  span.hit(250, 50, v).drag(at(260, 50)) // body
  assert.deepEqual([span.x1, span.x2], [360, 210])
  assert.equal(span.hit(500, 50, v), null)
  assert.equal(new HorizontalSpan({ x1: 300, x2: 200, color: '#000' }).hit(300, 50, v), null)

  const xs = [100, 200], ys = [100, 200]
  const s = new Scatter({ color: '#000', xs, ys, yScale: 2, draggable: 'y' })
  const g = s.hit(100, 301, v)
  g.drag(at(140, 201))
  assert.deepEqual(s.getYRange(), [200, 400])
  g.end(at(140, 201))
  assert.deepEqual(s.getYRange(), [300, 400])
  assert.deepEqual([xs[0], ys[0]], [100, 150])
})

test('autoscale can ignore a line', () => {
  assert.deepEqual(new HorizontalLine({ y: 5, color: '#000' }).getYRange(), [5, 5])
  assert.equal(new HorizontalLine({ y: 5, color: '#000', autoscale: false }).getYRange(), null)
  assert.equal(new HorizontalLine({ y: -5, color: '#000' }).getYRange(undefined, true), null)
})

test('legend wraps into columns and rows', () => {
  assert.deepEqual(arrangeLegend([50, 60, 40], 10, true, 25, 5), { width: 105, height: 20, positions: [[0, 0], [0, 10], [65, 0]] })
  assert.deepEqual(arrangeLegend([50, 60, 40], 10, false, 116, 5), { width: 115, height: 20, positions: [[0, 0], [55, 0], [0, 10]] })
  assert.deepEqual(arrangeLegend([50, 60], 10, false, 1, 5).positions, [[0, 0], [0, 10]])
})

test('tooltip outline has its tail on the side of the tip', () => {
  const tail = (tx, ty) => {
    const c = bubbleOutline(0, 0, 100, 40, tx, ty, 10)
    if (c.length === 8) return null
    let k = 0
    while (c[k] !== tx || c[k + 1] !== ty) k += 2
    return [c[k - 2], c[k - 1], c[(k + 2) % c.length], c[(k + 3) % c.length]]
  }
  assert.deepEqual(tail(0, -90), [-5, -20, 5, -20])
  assert.deepEqual(tail(0, 90), [5, 20, -5, 20])
  assert.deepEqual(tail(200, 0), [50, -5, 50, 5])
  assert.deepEqual(tail(-200, 0), [-50, 5, -50, -5])
  assert.equal(tail(10, 10), null)
})
