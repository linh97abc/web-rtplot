import assert from 'node:assert/strict'
import test from 'node:test'
import { Axis } from '../dist/axes/Axis.js'
import { createProjection } from '../dist/axes/scale.js'
import { DataLogger, FollowMode, FullMode, JumpMode, MinMaxPyramid, SignalSeries, StreamSeries } from '../dist/signals/index.js'

/** Reproducible random numbers */
function rng(seed) {
  return () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296
}
function brute(ys, a, b) {
  let lo = Infinity, hi = -Infinity
  for (let i = a; i < b; i++) {
    if (ys[i] < lo) lo = ys[i]
    if (ys[i] > hi) hi = ys[i]
  }
  return lo <= hi ? [lo, hi] : null
}
const noise = (n, seed, Type = Float64Array) => {
  const r = rng(seed)
  return Type.from({ length: n }, () => r() * 2 - 1)
}

/** View of 400 × 300 px at (10, 20), as Plot would create it */
function fakeView([xMin, xMax], [yMin, yMax], { xScale = 'linear', yScale = 'linear', xInverted = false, yInverted = false } = {}) {
  const xAxis = new Axis({ edge: 'bottom', scale: xScale, inverted: xInverted }), yAxis = new Axis({ edge: 'left', scale: yScale, inverted: yInverted })
  const x = createProjection(xAxis.scale, xMin, xMax, xInverted ? 410 : 10, xInverted ? 10 : 410)
  const y = createProjection(yAxis.scale, yMin, yMax, yInverted ? 20 : 320, yInverted ? 320 : 20)
  return {
    xAxis, yAxis, xMin, xMax, yMin, yMax, left: 10, top: 20, width: 400, height: 300, dpr: 1,
    linearX: x.linear, linearY: y.linear, xToPx: x.toPx, yToPx: y.toPx, pxToX: x.fromPx, pxToY: y.fromPx,
  }
}

/** Renderer that records the painted boxes [x0, y0, x1, y1] and lines */
function recorder() {
  const boxes = [], lines = [], marks = []
  return {
    boxes, lines, marks,
    rects(d, n) { for (let i = 0; i < n; i++) boxes.push([d[i * 4], d[i * 4 + 1], d[i * 4] + d[i * 4 + 2], d[i * 4 + 1] + d[i * 4 + 3]]) },
    segments(d, n) { for (let i = 0; i < n; i++) lines.push([...d.slice(i * 4, i * 4 + 4)]) },
    polyline(d, n) {
      for (let i = 1; i < n; i++) {
        const l = [...d.slice(i * 2 - 2, i * 2 + 2)]
        if (l.every((v) => v === v)) lines.push(l)
      }
    },
    markers(d, n) {
      for (let i = 0; i < n; i++) marks.push([d[i * 2], d[i * 2 + 1]])
      return true
    },
  }
}

/** Distance from a point to the closest thing painted */
function distance(rec, x, y) {
  let best = Infinity
  for (const [x0, y0, x1, y1] of rec.boxes) best = Math.min(best, Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1)))
  for (const [xa, ya, xb, yb] of rec.lines) {
    const dx = xb - xa, dy = yb - ya, l = dx * dx + dy * dy
    const t = l ? Math.max(0, Math.min(1, ((x - xa) * dx + (y - ya) * dy) / l)) : 0
    best = Math.min(best, Math.hypot(xa + dx * t - x, ya + dy * t - y))
  }
  return best
}

/** Everything that drawing every single sample would paint must be painted, and nothing far from it */
function checkAgainstBruteForce(series, view, xs, ys, vertical = false) {
  const rec = recorder()
  series.draw(rec, view)
  const pts = []
  for (let i = 0; i < xs.length; i++) pts.push(vertical ? [view.xToPx(ys[i]), view.yToPx(xs[i])] : [view.xToPx(xs[i]), view.yToPx(ys[i])])
  const inside = ([x, y]) => x >= 10 && x <= 410 && y >= 20 && y <= 320
  for (let i = 0; i < pts.length; i += Math.ceil(pts.length / 3000)) {
    if (inside(pts[i])) assert.ok(distance(rec, ...pts[i]) < 1.6, `sample ${i} at ${pts[i]} is not painted`)
  }
  // the full line, cut into pieces along the position axis
  const pos = vertical ? 1 : 0, val = 1 - pos
  const lo = new Map(), hi = new Map()
  const mark = (p, v) => {
    const k = Math.round(p)
    lo.set(k, Math.min(lo.get(k) ?? Infinity, v))
    hi.set(k, Math.max(hi.get(k) ?? -Infinity, v))
  }
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i]
    if (Math.max(a[pos], b[pos]) < 0 || Math.min(a[pos], b[pos]) > 420) continue
    const steps = Math.min(5000, Math.max(1, Math.ceil(Math.abs(b[pos] - a[pos]) * 2)))
    for (let s = 0; s <= steps; s++) mark(a[pos] + ((b[pos] - a[pos]) * s) / steps, a[val] + ((b[val] - a[val]) * s) / steps)
  }
  const range = (p) => {
    let a = Infinity, b = -Infinity
    for (let k = Math.floor(p) - 2; k <= Math.ceil(p) + 2; k++) {
      a = Math.min(a, lo.get(k) ?? Infinity)
      b = Math.max(b, hi.get(k) ?? -Infinity)
    }
    return [a, b]
  }
  for (const box of rec.boxes) {
    const middle = (box[pos] + box[pos + 2]) / 2
    if (middle < 0 || middle > 420) continue
    const [a, b] = range(middle)
    assert.ok(box[val] >= a - 2 && box[val + 2] <= b + 2, `box ${box} is outside of the signal ${a}..${b}`)
  }
  return rec
}

test('pyramid: queries and partial updates match brute force', () => {
  for (const [n, Type] of [[5, Float64Array], [8, Float64Array], [9, Float32Array], [1000, Float64Array], [70001, Float32Array]]) {
    const r = rng(n), ys = noise(n, n, Type)
    if (n > 100) ys.fill(NaN, 40, 64)
    const p = new MinMaxPyramid(ys), out = [0, 0]
    for (let round = 0; round < 200; round++) {
      const a = Math.floor(r() * n), len = Math.floor(r() ** 4 * (n - a)) + 1
      for (let i = a; i < a + len; i++) ys[i] = r() < 0.1 ? NaN : r() * 100 - 50
      p.update(a, a + len)
      const s = Math.floor(r() * n), e = s + Math.floor(r() * (n - s)) + 1
      const want = brute(ys, s, e)
      assert.equal(p.query(s, e, out), want !== null)
      if (want) assert.deepEqual(out, want)
    }
  }
})

test('pyramid: Float64 extremes are not rounded to Float32', () => {
  const ys = new Float64Array(1000).fill(1e9)
  ys[500] = 1e9 + 0.125
  const out = [0, 0]
  new MinMaxPyramid(ys).query(0, 1000, out)
  assert.deepEqual(out, [1e9, 1e9 + 0.125])
})

test('SignalSeries: update, setData, offset, scale and render range', () => {
  const ys = noise(10_000, 1)
  const s = new SignalSeries({ ys, sampleRate: 100, xOffset: 5 })
  let notified = 0
  s.onChange = () => notified++
  assert.deepEqual(s.getXRange(), [5, 5 + 9999 / 100])
  ys[3000] = 42
  s.update(3000, 3001)
  assert.equal(s.getYRange()[1], 42)
  s.yScale = -2
  s.yOffset = 10
  assert.equal(s.getYRange()[0], 10 - 84)
  s.maxRenderIndex = 2999
  s.minRenderIndex = 100
  const [lo, hi] = brute(ys, 100, 3000)
  assert.deepEqual(s.getYRange(), [10 - 2 * hi, 10 - 2 * lo])
  assert.deepEqual(s.getXRange(), [6, 5 + 2999 / 100])
  assert.equal(s.count, 2900)
  s.minRenderIndex = 5000 // nothing left
  assert.equal(s.getXRange(), null)
  assert.equal(s.getYRange(), null)
  s.minRenderIndex = 0
  s.maxRenderIndex = Infinity
  s.xOffset = 0
  assert.deepEqual(s.getXRange(), [0, 99.99])
  s.yScale = 1
  s.yOffset = 0
  s.setData([1, 2, 3], [10, 20, 40])
  assert.deepEqual([s.getXRange(), s.getYRange()], [[10, 40], [1, 3]])
  assert.throws(() => s.setData([1, 2], [1]), /same length/)
  assert.ok(notified >= 9)
})

test('drawing many points matches drawing every sample', () => {
  const n = 40_000, r = rng(3)
  const walk = new Float64Array(n)
  for (let i = 1; i < n; i++) walk[i] = walk[i - 1] + (r() - 0.5) * 0.05
  const even = Float64Array.from({ length: n }, (_, i) => i / 100)
  // bursts of samples separated by long gaps
  const uneven = new Float64Array(n)
  for (let i = 1; i < n; i++) uneven[i] = uneven[i - 1] + (i % 1000 === 0 ? 10 : r() * 0.002)
  const [lo, hi] = brute(walk, 0, n), yLim = [lo, hi]
  for (const xs of [even, uneven]) {
    const end = xs[n - 1]
    for (const xLim of [[0, end], [end * 0.31, end * 0.77]]) for (const opts of [{}, { xInverted: true, yInverted: true }]) {
      const data = xs === even ? { sampleRate: 100 } : { xs }
      checkAgainstBruteForce(new SignalSeries({ ys: walk, ...data }), fakeView(xLim, yLim, opts), xs, walk)
      checkAgainstBruteForce(new SignalSeries({ ys: walk, linePattern: 'dashed', ...data }), fakeView(xLim, yLim, opts), xs, walk)
      checkAgainstBruteForce(new SignalSeries({ ys: walk, vertical: true, ...data }), fakeView(yLim, xLim, opts), xs, walk, true)
    }
  }
  const rec = recorder()
  new SignalSeries({ ys: walk, xs: uneven }).draw(rec, fakeView([0, uneven[n - 1]], yLim))
  assert.ok(rec.boxes.length + rec.lines.length < 2500, 'the number of primitives depends on the size in pixels only')
  // logarithmic x
  const logXs = even.map((x) => x + 0.01)
  checkAgainstBruteForce(new SignalSeries({ ys: walk, xs: logXs }), fakeView([0.01, 400], yLim, { xScale: 'log10' }), logXs, walk)
})

test('NaN leaves a gap, also with many points', () => {
  const ys = new Float64Array(40_000).fill(1)
  ys.fill(NaN, 10_000, 20_000)
  ys.fill(3, 20_000)
  const rec = recorder()
  new SignalSeries({ ys }).draw(rec, fakeView([0, 40_000], [0, 4]))
  assert.ok(rec.boxes.every(([, y0, , y1]) => y1 - y0 <= 2), 'no bar across the gap')
  assert.ok(rec.boxes.every(([x0]) => x0 <= 111 || x0 >= 209))
})

test('vertical signal: ranges, independent axis and nearest', () => {
  const s = new SignalSeries({ ys: [5, 7, 6], xs: [0, 1, 2], vertical: true })
  assert.equal(s.independent, 'y')
  assert.deepEqual(s.getYRange(), [0, 2])
  assert.deepEqual(s.getXRange([1.5, 2]), [6, 7])
  const v = fakeView([5, 7], [0, 2])
  const hit = s.nearest(v.xToPx(7) - 3, v.yToPx(1) + 4, v)
  assert.deepEqual([hit.index, hit.x, hit.y, hit.distance], [1, 7, 1, 5])
})

test('large x (Unix time in ms): exact pixels when zoomed in', () => {
  const t0 = 1_766_000_000_000, n = 1_000_000
  const xs = Float64Array.from({ length: n }, (_, i) => t0 + i * 0.25), ys = noise(n, 5)
  const logger = new DataLogger()
  logger.push(ys, xs)
  const stream = new StreamSeries({ capacity: n })
  stream.push(ys, xs)
  const even = new SignalSeries({ ys, xOffset: t0, sampleRate: 4 })
  for (const s of [new SignalSeries({ ys, xs }), even, logger, stream]) for (const width of [2, 0.1]) {
    const from = t0 + 123_456 + 0.06
    const v = fakeView([from, from + width], [-1, 1])
    const rec = recorder()
    s.draw(rec, v)
    for (const l of rec.lines) for (const c of l) assert.ok(Math.abs(c) < 3e4, 'far away samples are cut off')
    // the line goes through the exact position between its two samples
    const i = 4 * 123_456, x = from + width / 2
    const k = i + Math.floor((x - xs[i]) / 0.25), t = (x - xs[k]) / 0.25
    assert.ok(distance(rec, v.xToPx(x), v.yToPx(ys[k] + (ys[k + 1] - ys[k]) * t)) < 0.05)
  }
})

test('StreamSeries: the ring buffer matches brute force', () => {
  const r = rng(7)
  for (const timestamps of [false, true]) for (const float64 of [false, true]) {
    const s = new StreamSeries({ capacity: 1000, sampleRate: timestamps ? undefined : 10, float64 })
    const ys = [], xs = []
    for (let round = 0; round < 150; round++) {
      const len = Math.floor(r() ** 3 * (round % 50 === 0 ? 3000 : 200)) + 1
      const y = Array.from({ length: len }, () => (float64 ? 1e9 : 0) + Math.fround(r()))
      const x = y.map((_, i) => (timestamps ? (xs.at(-1) ?? 0) + (i + 1) * 0.01 : (ys.length + i) / 10))
      if (len === 1) s.push(y[0], timestamps ? x[0] : undefined)
      else s.push(y, timestamps ? x : undefined)
      ys.push(...y)
      xs.push(...x)
      const first = Math.max(0, ys.length - 1000)
      assert.deepEqual(s.getXRange(), [xs[first], xs.at(-1)])
      assert.deepEqual(s.getYRange(), brute(ys, first, ys.length))
      const a = first + Math.floor(r() * (ys.length - first)), b = a + Math.floor(r() * (ys.length - a))
      assert.deepEqual(s.getYRange([xs[a], xs[b]]), brute(ys, Math.max(first, a - 1), Math.min(ys.length, b + 1)))
    }
    s.clear()
    assert.equal(s.count, 0)
    assert.equal(s.getYRange(), null)
    s.push([4, 5], timestamps ? [1, 2] : undefined)
    assert.deepEqual(s.getYRange(), [4, 5])
  }
})

test('StreamSeries wipe: new samples overwrite the old ones from left to right', () => {
  const s = new StreamSeries({ capacity: 10_000, sampleRate: 100, xOffset: 7 })
  s.viewWipe(10, { gap: 0.1 })
  assert.deepEqual(s.getXRange(), [7, 17], 'the axis is fixed, even without data')
  s.push(Array.from({ length: 2300 }, (_, i) => i)) // 2 full sweeps + 3 s
  assert.deepEqual(s.getXRange(), [7, 17])
  const v = fakeView([7, 17], [0, 2300])
  const at = (x) => {
    const d = [1000, 2000].map((base) => distance(rec, v.xToPx(x), v.yToPx(base + (x - 7) * 100)))
    return d.map((q) => q < 1.5)
  }
  const rec = recorder()
  s.draw(rec, v)
  assert.deepEqual(at(8), [false, true], 'left of the write position: the current sweep')
  assert.deepEqual(at(10.5), [false, false], 'gap')
  assert.deepEqual(at(12), [true, false], 'right of the gap: the previous sweep')
  assert.equal(s.nearest(v.xToPx(12), v.yToPx(1500), v).index, 1500)
  assert.deepEqual(s.getYRange([12, 13]), [1499, 1600])
})

test('DataLogger: chunks match brute force; bad x values are rejected as a whole', () => {
  const r = rng(11), log = new DataLogger(), ys = [], xs = []
  for (let round = 0; round < 60; round++) {
    const len = Math.floor(r() ** 2 * 10_000) + 1
    const y = Array.from({ length: len }, () => 1e9 + r()), x = []
    for (let i = 0; i < len; i++) x.push((x.at(-1) ?? xs.at(-1) ?? 0) + (r() < 0.2 ? 0 : r()))
    log.push(y, x)
    for (let i = 0; i < len; i++) {
      ys.push(y[i])
      xs.push(x[i])
    }
    const a = Math.floor(r() * ys.length), b = a + Math.floor(r() * (ys.length - a))
    const i0 = xs.findIndex((v) => v >= xs[a]), i1 = xs.findIndex((v) => v >= xs[b])
    assert.deepEqual(log.getYRange([xs[a], xs[b]]), brute(ys, Math.max(0, i0 - 1), i1 + 1))
  }
  assert.ok(log.count > 100_000)
  assert.deepEqual(log.getXRange(), [xs[0], xs.at(-1)])
  const n = log.count, last = log.latestX
  for (const bad of [[last + 1, last + 0.5], [last - 1, last], [last, NaN], [last, Infinity]]) assert.throws(() => log.push([1, 2], bad), RangeError)
  assert.throws(() => log.push([1, 2]), /needs one x per value/)
  assert.throws(() => log.push(5, [1, 2]), /needs one x per value/)
  assert.equal(log.count, n)
  assert.deepEqual(log.getYRange(), brute(ys, 0, ys.length))
  log.clear()
  assert.equal(log.getXRange(), null)
  log.push(3, -5) // x may start over
  assert.deepEqual([log.getXRange(), log.getYRange()], [[-5, -5], [3, 3]])
  const even = new DataLogger({ sampleRate: 2, xOffset: 10 })
  even.push([1, 2, 3])
  assert.deepEqual(even.getXRange(), [10, 11])
  assert.throws(() => even.push(1, 5), /computes x itself/)
})

test('view modes: full grows in steps, jump moves only at the end', () => {
  const axis = new Axis({ edge: 'bottom' }), full = new FullMode()
  let changes = 0
  for (let hi = 1; hi <= 1000; hi++) {
    const before = axis.max
    full.update(axis, { range: [0, hi], now: 0, length: 100 })
    assert.ok(axis.min === 0 && axis.max >= hi && hi >= axis.max * 0.5)
    if (axis.max !== before) changes++
  }
  assert.ok(changes < 40)
  const jump = new JumpMode(10, 0.4)
  const at = (hi) => {
    jump.update(axis, { range: [2, hi], now: 0, length: 100 })
    return [axis.min, axis.max]
  }
  assert.deepEqual(at(3), [2, 12])
  assert.deepEqual(at(12), [2, 12])
  assert.deepEqual(at(13), [7, 17])
  assert.deepEqual(at(17), [7, 17])
  assert.deepEqual(at(18), [12, 22])
})

test('pointsIn: samples inside a data rectangle, with offset, scale and vertical', () => {
  const ys = Float32Array.from({ length: 11 }, (_, i) => i)
  const s = new SignalSeries({ ys, sampleRate: 2, yScale: 2, yOffset: 1 })
  assert.deepEqual(s.pointsIn([1, 3], [0, 11]), [2, 3, 4, 5]) // x = i / 2, y = 2 i + 1
  assert.deepEqual(new SignalSeries({ ys, vertical: true }).pointsIn([3, 100], [0, 4]), [3, 4])
  assert.deepEqual(new SignalSeries({ ys: [1, NaN, 1] }).pointsIn([0, 2], [0, 2]), [0, 2])
})

test('axis limits that are not finite do not hang the drawing', () => {
  const ys = noise(5000, 2)
  for (const vertical of [false, true]) for (const linePattern of ['solid', 'dashed']) for (const scale of ['log10', 'linear']) {
    const s = new SignalSeries({ ys, xOffset: 1, vertical, linePattern })
    // a series that gives up instead of searching forever, so that the test fails rather than hangs
    let searches = 0
    const indexCeil = s.indexCeil
    s.indexCeil = function (x) {
      if (++searches > 10_000) throw new Error('endless loop')
      return indexCeil.call(this, x)
    }
    for (const limits of [[1, Infinity], [NaN, NaN]]) {
      const v = vertical ? fakeView([-1, 1], limits, { yScale: scale }) : fakeView(limits, [-1, 1], { xScale: scale })
      s.draw(recorder(), v)
    }
  }
})

test('follow mode comes to rest after the last sample, also with Unix time in ms', () => {
  for (const [start, window] of [[0, 5], [1_766_000_000_000, 100], [1_766_000_000_000, 0.5]]) for (const speed of [20, 97, 500, 3000]) {
    const axis = new Axis({ edge: 'bottom' }), follow = new FollowMode(window)
    let now = 0, hi = start
    const frame = () => follow.update(axis, { range: [start - window * 10, hi], now: (now += 16.7), length: 1000 })
    // in bursts, so that the window is still behind when the data stops
    for (let i = 0; i < 61; i++) {
      if (i % 6 === 0) hi += (window / speed) * 6
      frame()
    }
    assert.ok(follow.animating)
    let frames = 0
    while (follow.animating && frames < 1000) {
      frame()
      frames++
    }
    assert.ok(frames < 100, `still moving after ${frames} frames (window ${window} at ${start}, speed ${speed})`)
    assert.ok(Math.abs(axis.max - hi) <= window / 1000 + 1e-3)
  }
})

test('jump mode stands still between jumps, also with Unix time in ms', () => {
  for (const start of [0, 1_766_000_000_000, -1_766_000_000_000]) for (const window of [33.3, 0.7]) {
    const axis = new Axis({ edge: 'bottom' }), jump = new JumpMode(window, 0.5)
    let moves = 0
    for (let i = 0; i <= 1000; i++) {
      const before = axis.min, hi = start + (i / 1000) * window * 16
      jump.update(axis, { range: [start, hi], now: 0, length: 100 })
      if (axis.min !== before) moves++
      assert.ok(hi >= axis.min && hi <= axis.max)
    }
    assert.ok(moves >= 29 && moves <= 33, `${moves} moves (window ${window} at ${start})`)
  }
})

test('getYRange also accepts two numbers', () => {
  const ys = [0, 5, 1, 7, 2, 9]
  const stream = new StreamSeries({ capacity: 10, sampleRate: 1 }), logger = new DataLogger({ sampleRate: 1 })
  stream.push(ys)
  logger.push(ys)
  for (const s of [new SignalSeries({ ys }), stream, logger]) {
    assert.deepEqual(s.getYRange(2, 3), [1, 7])
    assert.deepEqual(s.getYRange(2, 3), s.getYRange([2, 3]))
    assert.deepEqual(s.getYRange([0, 1], true), [5, 5])
  }
})
