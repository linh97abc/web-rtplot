import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BarPlot, BoxPlot, CategoryTicks, ErrorBars, Histogram, HistogramPlot, KdePlot, LollipopPlot, PopulationPlot, RegressionLine,
  boxStats, describe, groupedBars, kernelDensity, linearRegression, normalPdf, quantile, stackedBars,
} from '../dist/charts/stats/index.js'
import { createProjection, linearScale, log10Scale } from '../dist/axes/scale.js'

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} ≈ ${b}`)
const nearAll = (a, b, eps) => {
  assert.equal(a.length, b.length)
  for (let i = 0; i < a.length; i++) near(a[i], b[i], eps)
}
/** Reproducible normally distributed values */
function gaussian(n, mean = 0, sd = 1) {
  let seed = 1
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) + 0.5) / 4294967296
  return Float64Array.from({ length: n }, () => mean + sd * Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd()))
}

test('descriptive statistics', () => {
  const s = describe([2, 4, NaN, 4, 4, 5, 5, 7, 9])
  assert.equal(s.count, 8)
  assert.equal(s.mean, 5)
  near(s.variance, 32 / 7)
  near(s.stdErr, Math.sqrt(32 / 7 / 8))
  assert.deepEqual([s.min, s.max, s.median], [2, 9, 4.5])
  assert.equal(describe([3]).stdDev, 0)
  assert.equal(describe([]).count, 0)
  // numpy.quantile([1, 2, 3, 4], [.25, .5, .75])
  assert.deepEqual([0.25, 0.5, 0.75].map((p) => quantile([1, 2, 3, 4], p)), [1.75, 2.5, 3.25])
})

test('box values: whiskers end at data, the rest are outliers', () => {
  const b = boxStats([1, 2, 3, 4, 5, 6, 7, 8, 9, 100, -50])
  assert.deepEqual([b.q1, b.median, b.q3], [2.5, 5, 7.5])
  assert.deepEqual([b.whiskerLow, b.whiskerHigh], [1, 9])
  assert.deepEqual(b.outliers, [-50, 100])
  assert.equal(boxStats([1, 2, 100], 'range').whiskerHigh, 100)
  assert.ok(Number.isNaN(boxStats([]).median))
})

test('linear regression', () => {
  const f = linearRegression([1, 2, 3, 4, 5, NaN], [2, 4, 5, 4, 5, 9])
  near(f.slope, 0.6)
  near(f.offset, 2.2)
  near(f.rSquared, 0.6)
  assert.equal(f.formula(), 'y = 0.6x + 2.2')
  // timestamps: no loss of precision
  const t = 1.7e12
  const g = linearRegression([t, t + 1, t + 2, t + 3], [5, 7, 9, 11])
  near(g.slope, 2)
  near(g.predict(t + 1), 7)
  assert.ok(Number.isNaN(linearRegression([1, 1], [2, 3]).slope))
})

test('histogram: bins, edges and normalization', () => {
  const h = Histogram.withBinCount(4, [0, 1, 1, 2, 3, 4, 4, NaN])
  assert.deepEqual([...h.edges], [0, 1, 2, 3, 4])
  assert.deepEqual([...h.counts], [1, 2, 1, 3]) // the last bin includes 4
  nearAll(h.probability(), [1 / 7, 2 / 7, 1 / 7, 3 / 7])
  assert.deepEqual([...h.cumulative()], [1, 3, 4, 7])
  near(h.cumulativeProbability()[3], 1)
  const u = new Histogram([1, 10, 100, 1000])
  u.add([0, 1, 9.99, 10, 99, 1000, 2000])
  assert.deepEqual([...u.counts], [2, 2, 1])
  assert.deepEqual([u.below, u.above], [1, 1])
  let area = 0
  u.density().forEach((d, i) => (area += d * (u.edges[i + 1] - u.edges[i])))
  near(area, 1)
  assert.equal(Histogram.withBinCount(10, [5, 5, 5]).total, 3)
  assert.throws(() => new Histogram([1, 1]))
})

test('histogram: decimal bin sizes put every value into the right bin', () => {
  const values = Array.from({ length: 1000 }, (_, i) => +(i / 100).toFixed(2))
  const h = Histogram.withBinSize(0.1, values, [0, 10])
  assert.equal(h.binCount, 100)
  assert.ok(h.counts.every((c) => c === 10), [...h.counts].join())
})

test('histogram: live data adds bins on both sides', () => {
  const h = Histogram.withBinSize(1)
  let changes = 0
  const off = h.onChange(() => changes++)
  h.add(5.5)
  assert.deepEqual([...h.edges], [5, 6])
  h.add([3.2, 8.9, 5.1])
  assert.deepEqual([...h.edges], [3, 4, 5, 6, 7, 8, 9])
  assert.deepEqual([...h.counts], [1, 0, 2, 0, 0, 1])
  h.add(7)
  assert.equal(h.counts[4], 1)
  off()
  h.clear()
  assert.equal(h.total, 0)
  assert.equal(changes, 3)
  assert.throws(() => h.add(1e12))
})

test('kernel density: area 1, known values, binning matches the exact sum', () => {
  for (const kernel of ['gaussian', 'epanechnikov', 'uniform', 'triangular', 'quartic', 'triweight', 'cosine']) {
    const { xs, ys } = kernelDensity([0, 1, 1.5, 4], { kernel, points: 4001 })
    let area = 0
    for (let i = 1; i < xs.length; i++) area += ((ys[i] + ys[i - 1]) / 2) * (xs[i] - xs[i - 1])
    near(area, 1, 2e-3)
  }
  const one = kernelDensity([2], { bandwidth: 0.5, range: [2, 3], points: 3 })
  nearAll(one.ys, [2, 2.5, 3].map((x) => normalPdf(x, 2, 0.5)), 1e-12)
  // 20 000 values are binned; the same values with half a step more precision must give the same curve
  const v = gaussian(20000, 10, 2)
  const d = kernelDensity(v, { bandwidth: 0.4, range: [4, 16], points: 25 })
  d.xs.forEach((x, i) => {
    let sum = 0
    for (const q of v) sum += normalPdf(x, q, 0.4)
    near(d.ys[i], sum / v.length, 1e-4)
  })
  near(kernelDensity(v, { bandwidth: 'scott' }).bandwidth, 1.059 * describe(v).stdDev * 20000 ** -0.2)
  assert.equal(kernelDensity([]).xs.length, 0)
})

test('bars stand on 0 without space below, also when horizontal', () => {
  const b = new BarPlot({ values: [3, 5, 4], color: 'red' })
  assert.deepEqual(b.getXRange(), [-0.4, 2.4])
  assert.deepEqual(b.getYRange(), [0, 5])
  assert.deepEqual(b.getYRange([-1, 0.5]), [0, 3])
  assert.equal(b.paddingY[0], 0)
  assert.ok(b.paddingY[1] > 0)
  assert.deepEqual(b.getYRange(undefined, true), [1, 5]) // log axis: a power of 10 below
  const down = new BarPlot({ values: [-3, -5], color: 'red', horizontal: true })
  assert.equal(down.independent, 'y')
  assert.deepEqual(down.getXRange(), [-5, 0])
  assert.ok(down.paddingX[0] > 0)
  assert.equal(down.paddingX[1], 0)
  const range = new BarPlot({ values: [8, 9], bases: [5, 6], color: 'red' })
  assert.deepEqual(range.getYRange(), [5, 9])
  assert.ok(range.paddingY[0] > 0)
  assert.deepEqual(new BarPlot({ values: [4], errors: { low: 1, high: 3 }, color: 'red' }).getYRange(), [0, 7])
  assert.equal(new BarPlot({ values: [NaN], color: 'red' }).getYRange()?.[1] ?? 0, 0)
})

test('grouped and stacked bars', () => {
  const series = [{ values: [1, 2], color: 'red' }, { values: [3, -4], color: 'blue' }, { values: [5, -6], color: 'green' }]
  const g = groupedBars({ series, groupWidth: 0.9 })
  nearAll(g[0].positions, [-0.3, 0.7])
  nearAll(g[1].positions, [0, 1])
  near(g[0].barWidth, 0.3)
  const s = stackedBars({ series })
  assert.deepEqual([[...s[2].bases], [...s[2].values]], [[4, -4], [9, -10]])
  assert.equal(stackedBars({ series: [{ values: [2, 3], color: 'red' }, { values: [1, 1], color: 'red' }] })[1].paddingY[0], 0)
})

test('category names: only as many as there is room for', () => {
  const t = new CategoryTicks(['aaaa', 'bbbb', 'cccc', 'dddd'])
  const run = (length, min = -0.5, max = 3.5) =>
    t.generate({ min, max, length, scale: linearScale, horizontal: true, measure: (s) => ({ width: s.length * 6, height: 11 }) }).ticks
  assert.deepEqual(run(400).map((k) => k.label), ['aaaa', 'bbbb', 'cccc', 'dddd'])
  assert.deepEqual(run(100).filter((k) => k.label).map((k) => k.label), ['aaaa', 'cccc'])
  assert.deepEqual(run(100, 0.5, 4.5).filter((k) => k.label).map((k) => k.label), ['cccc']) // stable while panning
})

test('ranges of the other charts', () => {
  const e = new ErrorBars({ xs: [1, 2], ys: [10, 20], xErrors: 0.5, yErrors: { low: [1, 2], high: 5 }, color: 'red' })
  assert.deepEqual(e.getXRange(), [0.5, 2.5])
  assert.deepEqual(e.getYRange(), [9, 25])
  assert.deepEqual(e.getYRange([1.5, 3]), [18, 25])
  const l = new LollipopPlot({ values: [3, 6], color: 'red' })
  assert.deepEqual(l.getYRange(), [0, 6])
  assert.equal(l.paddingY[0], 0)
  const box = new BoxPlot({ data: [[1, 2, 3], [4, 5, 60, 5, 5, 4]], color: 'red' })
  assert.deepEqual(box.getYRange(), [1, 60])
  assert.deepEqual(box.getXRange(), [-0.3, 1.3])
  assert.deepEqual(new BoxPlot({ data: [[1, 1, 1, 1, 1, 2, 2, 2, 100]], showMean: true, showOutliers: false, color: 'red' }).getYRange(), [1, 111 / 9])
  const p = new PopulationPlot({ data: [[1, 2, 3]], summary: 'bar', color: 'red' })
  assert.deepEqual(p.getYRange(), [0, 3])
  const r = new RegressionLine({ xs: [0, 10], ys: [5, 25], color: 'red' })
  assert.deepEqual(r.getYRange([5, 7]), [15, 19])
  const k = new KdePlot({ values: [1, 2, 3], scale: 10, color: 'red' })
  near(k.getYRange()[1], Math.max(...k.density.ys) * 10)
  const h = new HistogramPlot({ histogram: Histogram.withBinCount(2, [0, 1, 2]), mode: 'probability', color: 'red' })
  nearAll(h.getYRange(), [0, 2 / 3])
})

// ---- drawing, without a browser: a view with y up (800 × 400 px) and a renderer that records the calls ----

// just enough of a canvas to parse colors
globalThis.document ??= { createElement: () => ({ getContext: () => ({ fillStyle: '#000000' }) }) }

function view([xMin, xMax], [yMin, yMax], { logX = false, logY = false } = {}) {
  const x = createProjection(logX ? log10Scale : linearScale, xMin, xMax, 0, 800)
  const y = createProjection(logY ? log10Scale : linearScale, yMin, yMax, 400, 0)
  const texts = []
  return {
    xMin, xMax, yMin, yMax, left: 0, top: 0, width: 800, height: 400, dpr: 1, linearX: x.linear, linearY: y.linear, panel: null,
    xToPx: x.toPx, yToPx: y.toPx, pxToX: x.fromPx, pxToY: y.fromPx, theme: { text: '#000', plotBackground: '#fff' },
    texts, text: (str, px, py) => texts.push([str, px, py]),
  }
}

/** Draw and return the recorded calls as { polyline: [[data, count, ...]], ... } */
function draw(p, v) {
  const calls = { polyline: [], strip: [], rects: [], segments: [], dots: [] }
  const r = {}
  for (const name of Object.keys(calls)) r[name] = (data, ...rest) => calls[name].push([data.slice(), ...rest])
  p.draw(r, v)
  return calls
}

/** y of a recorded polyline at a pixel column */
function lineAt([d, n], px) {
  for (let i = 1; i < n; i++) {
    const x0 = d[i * 2 - 2], y0 = d[i * 2 - 1], x1 = d[i * 2], y1 = d[i * 2 + 1]
    if (x0 <= px && px <= x1 && x1 > x0) return y0 + ((y1 - y0) * (px - x0)) / (x1 - x0)
  }
  return NaN
}

test('histogram plot: nothing in view', () => {
  for (const style of ['bars', 'steps']) {
    draw(new HistogramPlot({ histogram: Histogram.withBinCount(10, [1, 2, 3]), style, color: 'red' }), view([100, 200], [0, 1]))
    draw(new HistogramPlot({ histogram: Histogram.withBinCount(4, [-3, -2, -1]), style, color: 'red' }), view([1, 100], [1, 10], { logX: true, logY: true }))
  }
})

test('growing histogram: the same bins whether values arrive one by one or at once', () => {
  const h = Histogram.withBinSize(1, [1, 2, 3])
  h.add(3.5)
  assert.deepEqual([...h.edges], [1, 2, 3, 4])
  assert.deepEqual([...h.counts], [1, 1, 2])
  for (const size of [0.1, 1, 0.25, 3]) {
    const values = Array.from({ length: 300 }, (_, i) => +(((i * 7919) % 101) / 10 - 5).toFixed(1))
    const once = Histogram.withBinSize(size, values), streamed = Histogram.withBinSize(size)
    for (const v of values) streamed.add(v)
    assert.deepEqual(streamed.edges, once.edges)
    assert.deepEqual(streamed.counts, once.counts)
    once.counts.forEach((c, i) => assert.equal(c, values.filter((v) => v >= once.edges[i] && v < once.edges[i + 1]).length))
    assert.equal(once.total, 300)
  }
  // more digits than fit into a rounded edge
  const t = Histogram.withBinSize(1, [1734567890123, 1734567890124, 1734567890124.5])
  assert.deepEqual([...t.counts], [1, 2])
  const close = Histogram.withBinSize(0.1, [0.29999999999999993])
  assert.equal(close.total, 1)
})

test('histogram: identical or almost identical values far from 0', () => {
  for (const v of [1e17, -1e17, 1e300, 5, 0]) {
    const h = Histogram.withBinCount(10, [v, v, v])
    assert.equal(h.binCount, 10)
    assert.equal(h.total, 3)
  }
  assert.equal(Histogram.withBinCount(10, [5, 5]).edges[0], 4.5)
  assert.equal(Histogram.withBinCount(100, [1e17, 1e17 + 16]).total, 2)
  assert.throws(() => Histogram.withBinSize(1, [1e17]), /too small/)
})

test('histogram plot: values added while it was not on a plot', () => {
  const h = Histogram.withBinSize(1, [1, 2, 3], [0, 5]), p = new HistogramPlot({ histogram: h, color: 'red' })
  assert.deepEqual([...p.values], [0, 1, 1, 1, 0])
  h.add([1, 1])
  p.onAdd()
  assert.deepEqual([...p.values], [0, 3, 1, 1, 0])
  p.mode = 'cumulative'
  assert.deepEqual([...p.values], [0, 3, 4, 5, 5])
})

test('kernel density of many identical values', () => {
  const few = kernelDensity(new Float64Array(4000).fill(5)), many = kernelDensity(new Float64Array(6000).fill(5), { bandwidth: few.bandwidth })
  assert.ok(Math.max(...few.ys) > 0)
  nearAll(many.ys, few.ys)
})

test('density curve and fitted line keep their slope when zoomed in far', () => {
  const k = new KdePlot({ values: gaussian(500), color: 'red', bandwidth: 0.3 })
  const { xs, ys } = k.density
  const a = xs[100], b = xs[101], slope = (ys[101] - ys[100]) / (b - a)
  const at = (x) => ys[100] + slope * (x - a)
  // a tenth of one segment of the curve, with a value range that the line leaves on both sides
  for (const [from, to, zoom] of [[0.45, 0.55, 1], [0.45, 0.55, 0.2], [0.9999, 1, 1]]) {
    const x = [a + (b - a) * from, a + (b - a) * to], mid = at((x[0] + x[1]) / 2), h = (Math.abs(at(x[1]) - at(x[0])) / 2) * zoom
    const v = view(x, [mid - h, mid + h])
    const calls = draw(k, v)
    for (const px of [330, 400, 470]) near(lineAt(calls.polyline[0], px), v.yToPx(at(v.pxToX(px))), 1e-3)
    const [d, n] = calls.strip[0]
    const top = new Float32Array(n * 2)
    for (let i = 0; i < n; i++) top.set([d[i * 4 + 2], d[i * 4 + 3]], i * 2)
    for (const px of [330, 400, 470]) near(lineAt([top, n], px), v.yToPx(at(v.pxToX(px))), 1e-3)
  }
  const window = [a + (b - a) * 0.4, a + (b - a) * 0.6]
  near(k.getYRange(window)[1], Math.max(...window.map(at)))
  const line = new RegressionLine({ xs: [0, 1], ys: [0, 1e9], color: 'red', extend: true })
  const v = view([0, 1], [3e8, 3e8 + 1])
  const [d, n] = draw(line, v).polyline[0]
  // it runs outside the view, crosses it at x = 0.3 and continues outside
  assert.equal(n, 4)
  near(d[2], 240, 1e-3)
  near(d[4], 240, 1e-3)
  assert.ok(d[3] > 400 && d[5] < 0)
})

test('error bars and whiskers stay at the center when the item is wider than the view', () => {
  const v = view([0, 0.2], [0, 10]) // of a bar from -0.4 to 0.4
  const bar = draw(new BarPlot({ values: [5], errors: 1, color: 'red' }), v).segments[0][0]
  assert.equal(bar[0], 0) // at the center of the bar, not in the middle of the visible part
  const box = draw(new BoxPlot({ boxes: [{ q1: 4, median: 5, q3: 6, whiskerLow: 2, whiskerHigh: 8 }], color: 'red' }), v).segments[0][0]
  assert.equal(box[0], 0)
  near(box[6], 600) // the cap ends at a quarter of the box width
})

test('a label in the middle of a bar on a log axis', () => {
  const v = view([-1, 1], [1, 100], { logY: true })
  draw(new BarPlot({ values: [100], labels: true, labelPosition: 'center', color: 'red' }), v)
  assert.deepEqual(v.texts, [['100', 400, 200]])
})

test('category names: the closest one', () => {
  const format = (t, v) => t.generate({ min: 0, max: 30, length: 300, scale: linearScale, horizontal: true, measure: () => ({ width: 5, height: 5 }) }).format(v)
  const close = new CategoryTicks(['A', 'B', 'C'], [0, 0.3, 0.6])
  assert.deepEqual([0, 0.3, 0.6, 0.4, 0.7].map((v) => format(close, v)), ['A', 'B', 'C', 'B', 'C'])
  assert.equal(format(close, 2), '2')
  const wide = new CategoryTicks(['A', 'B'], [0, 10])
  assert.deepEqual([4, 6, 16].map((v) => format(wide, v)), ['A', 'B', '16'])
})

test('labels: no rounding errors, nothing for missing values', () => {
  const labels = (p) => {
    const v = view([-1, 5], [0, 2e6])
    draw(p, v)
    return v.texts.map((t) => t[0])
  }
  const [lower, upper] = stackedBars({ series: [{ values: [1, NaN, 0.1 + 0.2, , 1234567], labels: true, color: 'red' }, { values: [1, 2, 3, 4, 5], labels: true, color: 'red' }] })
  assert.deepEqual(labels(lower), ['1', '0.3', '1234567'])
  assert.deepEqual([...upper.bases], [1, 0, 0.1 + 0.2, 0, 1234567])
  assert.deepEqual(labels(new BarPlot({ values: [1234567, 0.1 + 0.2, NaN], labels: true, color: 'red' })), ['1234567', '0.3'])
})

test('fitted line: no range where it is not in view', () => {
  const r = new RegressionLine({ xs: [0, 10], ys: [0, 10], color: 'red' })
  assert.equal(r.getYRange([20, 30]), null)
  assert.equal(r.getYRange([-5, -1]), null)
  assert.deepEqual(r.getYRange([8, 30]).map((q) => +q.toFixed(9)), [8, 10])
})

test('nearest bar', () => {
  const v = view([-1, 3], [0, 6])
  const b = new BarPlot({ values: [5, 5, 5], bases: [0, NaN, 0], color: 'red' })
  assert.deepEqual([b.nearest(200, 300, v).index, b.nearest(200, 300, v).distance], [0, 0])
  assert.equal(b.nearest(600, 300, v).index, 2)
  // all bars to the left of the view: the last one is the closest
  assert.equal(new BarPlot({ values: [5, 5, 5], color: 'red' }).nearest(0, 300, view([10, 20], [0, 6])).index, 2)
})
