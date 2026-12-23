import assert from 'node:assert/strict'
import test from 'node:test'
import { Axis, Colormap, Colormaps, ContourLines, CandlestickSeries, FillY, FunctionPlot, Heatmap, Pie, Polygon, Raster, Rectangle, Ellipse, Sector, bollingerBands, movingAverage, stackedAreas } from '../dist/index.js'
import { delaunay, gridContour, meshContour } from '../dist/charts/area/contourMath.js'
import * as sharing from '../dist/charts/area/sharing.js'
import { resizeTracks } from '../dist/charts/area/tracks.js'

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`)
const nearAll = (a, b, eps) => { assert.equal(a.length, b.length); a.forEach((x, i) => near(x, b[i], eps)) }

/** View without a browser; x and y run over the given limits on a 100 × 100 px area */
const view = (x, y, invertX = false) => {
  const X = (v) => (v - x[0]) / (x[1] - x[0]) * 100
  return {
    xMin: x[0], xMax: x[1], yMin: y[0], yMax: y[1], left: 0, top: 0, width: 100, height: 100, dpr: 1, linearX: true, linearY: true,
    xToPx: invertX ? (v) => 100 - X(v) : X, yToPx: (v) => 100 - (v - y[0]) / (y[1] - y[0]) * 100,
    pxToX: (p) => x[0] + (invertX ? 100 - p : p) / 100 * (x[1] - x[0]), pxToY: (p) => y[0] + (100 - p) / 100 * (y[1] - y[0]),
    text() {}, measureText: () => ({ width: 10, height: 10 }), theme: { plotBackground: '#fff', text: '#000' }, panel: null,
  }
}
/** Renderer that keeps copies of what it is asked to draw */
const recorder = () => {
  const calls = []
  return new Proxy({ calls }, {
    get: (t, k) => k === 'calls' ? calls : (...a) => calls.push([k, ...a.map((x) => x instanceof Float32Array ? x.slice() : x)]),
  })
}

test('colormaps: ends, clamping, reversed, steps', () => {
  const m = Colormap.fromColors(['#000', '#ff0000'])
  assert.equal(m.color(0), 'rgb(0,0,0)')
  assert.equal(m.color(1), 'rgb(255,0,0)')
  assert.equal(m.color(-5), m.color(0))
  assert.equal(m.color(7), m.color(1))
  assert.equal(m.reversed().color(0), 'rgb(255,0,0)')
  assert.equal(new Set(Array.from({ length: 256 }, (_, i) => m.steps(4).color(i / 255))).size, 4)
  assert.equal(m.steps(4).color(1), 'rgb(255,0,0)')
  assert.equal(Colormaps.viridis.color(0), 'rgb(68,1,84)')
  assert.equal(Colormaps.viridis.color(1), 'rgb(253,231,37)')
})

test('heatmap: extent, orientation and cells', () => {
  const h = new Heatmap({ values: [[1, 2, 3], [4, 5, 6]] })
  assert.deepEqual(h.getXRange(), [-0.5, 2.5])
  assert.deepEqual(h.getYRange(), [-0.5, 1.5])
  assert.deepEqual(h.getColorRange(), [1, 6])
  assert.deepEqual(h.cellAt(0, 1), { row: 0, column: 0, value: 1 }) // row 0 at the top
  assert.deepEqual(h.cellAt(2.4, -0.4), { row: 1, column: 2, value: 6 })
  assert.equal(h.cellAt(2.6, 0), null)
  assert.deepEqual(h.ys, [1, 0])
  const f = new Heatmap({ values: [1, 2, 3, 4, 5, 6], columns: 3, flipVertically: true, flipHorizontally: true, x: [0, 30], y: [10, 20] })
  assert.deepEqual(f.cellAt(29, 11), { row: 0, column: 0, value: 1 })
  assert.deepEqual(f.xs, [25, 15, 5])
  assert.deepEqual(f.ys, [12.5, 17.5])
  assert.deepEqual(new Heatmap({ values: [1, 2], columns: 2 }).getXRange(undefined, true), [0.5, 1.5]) // log axis
  assert.throws(() => new Heatmap({ values: [1, 2, 3], columns: 2 }))
  assert.throws(() => new Heatmap({ values: [1, 2, 3] }))
})

const pixels = (h, v = view([-0.5, h.columns - 0.5], [-0.5, h.rows - 0.5])) => {
  const r = recorder()
  h.draw(r, v)
  return r.calls.find((c) => c[0] === 'image')
}

test('heatmap: colors after in-place updates equal a new heatmap', () => {
  const n = 40, rows = 7
  const start = Float32Array.from({ length: n * rows }, (_, i) => Math.sin(i))
  start[5] = NaN
  for (const range of [null, [-1, 1]]) {
    const h = new Heatmap({ values: start.slice(), columns: n, range })
    assert.equal(pixels(h)[1].data[5 * 4 + 3], 0) // NaN is transparent
    h.scrollColumn(Float32Array.from({ length: rows }, (_, i) => i / 3))
    h.setRow(2, Float32Array.from({ length: n }, (_, i) => -i / 9))
    const got = pixels(h)[1].data
    assert.deepEqual(got, pixels(new Heatmap({ values: h.values.slice(), columns: n, range }))[1].data)
    assert.deepEqual(h.getColorRange(), new Heatmap({ values: h.values.slice(), columns: n, range }).getColorRange())
  }
})

test('heatmap: per-pixel drawing shows the same cells; inverted axis mirrors the bitmap', () => {
  const h = new Heatmap({ values: [[0, 1], [2, 3]], colormap: Colormap.fromColors(['#000', '#fff']) })
  const v = view([-0.5, 1.5], [-0.5, 1.5])
  const [, img, x, y, w, hh] = pixels(h, v)
  assert.deepEqual([x, y, w, hh], [0, 0, 100, 100])
  const [, , ix, , iw] = pixels(h, view([-0.5, 1.5], [-0.5, 1.5], true))
  assert.deepEqual([ix, iw], [100, -100])
  const s = pixels(h, { ...v, linearX: false })[1]
  assert.equal(s.width, 100)
  for (const [px, py, cell] of [[10, 10, 0], [90, 10, 1], [10, 90, 2], [90, 90, 3]]) {
    assert.equal(s.data[(py * 100 + px) * 4], img.data[cell * 4])
  }
})

test('contour: closed circle from a grid', () => {
  const n = 41, d = new Float64Array(n * n)
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) d[r * n + c] = Math.hypot(r - 20, c - 20)
  const pos = Array.from({ length: n }, (_, i) => i - 20)
  const lines = gridContour(d, n, pos, pos, 10.3)
  assert.equal(lines.length, 1)
  const l = lines[0]
  assert.deepEqual(l.slice(0, 2), l.slice(-2))
  for (let i = 0; i < l.length; i += 2) near(Math.hypot(l[i], l[i + 1]), 10.3, 0.02)
  // no jumps: consecutive points belong to the same cell
  for (let i = 2; i < l.length; i += 2) assert.ok(Math.hypot(l[i] - l[i - 2], l[i + 1] - l[i - 1]) < 1.5)
})

test('contour: open lines, saddles, NaN and flat data', () => {
  assert.deepEqual(gridContour([0, 1, 0, 1], 2, [0, 1], [0, 1], 0.25), [[0.25, 0, 0.25, 1]])
  assert.equal(gridContour([1, 0, 0, 1], 2, [0, 1], [0, 1], 0.4).length, 2)
  assert.equal(gridContour([0, 1, NaN, 1], 2, [0, 1], [0, 1], 0.5).length, 0)
  assert.equal(gridContour([3, 3, 3, 3], 2, [0, 1], [0, 1], 3).length, 0)
  // average of the corners above the level → the high corners are connected, the low ones cut off
  const cut = gridContour([1, 0, 0, 1], 2, [0, 1], [0, 1], 0.4)
  for (const l of cut) near((l[0] + l[2]) / 2 + (l[1] + l[3]) / 2, l[0] + l[1] > 1 ? 1.4 : 0.6, 0.41)
})

test('delaunay: covers the convex hull without overlaps, empty circles', () => {
  const xs = [], ys = []
  for (let i = 0; i < 12; i++) for (let j = 0; j < 9; j++) { xs.push(i * 100); ys.push(j / 100) } // regular grid, very different units
  let t = delaunay(xs, ys)
  const area = () => { let s = 0; for (let k = 0; k < t.length; k += 3) { const [a, b, c] = [t[k], t[k + 1], t[k + 2]]; s += Math.abs((xs[b] - xs[a]) * (ys[c] - ys[a]) - (ys[b] - ys[a]) * (xs[c] - xs[a])) / 2 } return s }
  near(area(), 1100 * 0.08, 1e-6)
  assert.deepEqual(delaunay([0, 1, 2], [0, 0, 0]), [])
  // repeated points
  assert.equal(delaunay([0, 1, 0, 0, 1], [0, 0, 1, 0, 0]).length, 3)
  // plane z = x: the contour is a straight vertical line
  const lines = meshContour(xs, ys, xs, t, 250)
  assert.equal(lines.length, 1)
  for (let i = 0; i < lines[0].length; i += 2) near(lines[0][i], 250)
  t = delaunay(xs.slice(0, 2), ys.slice(0, 2))
  assert.equal(t.length, 0)
})

test('contour lines: automatic levels are inside the data', () => {
  const c = new ContourLines({ values: [[0, 10], [20, 30]], levels: 5 })
  assert.deepEqual([...c.levels], [10, 20])
  assert.deepEqual(c.getYRange(), [0, 1])
  const s = new ContourLines({ xs: [0, 1, 0, 1], ys: [0, 0, 1, 1], zs: [0, 1, 0, 1], levels: [0.5] })
  const r = recorder()
  s.draw(r, view([0, 1], [0, 1]))
  assert.equal(r.calls[0][0], 'polyline')
})

test('fill: ranges, crossing point, gaps and dense data', () => {
  const f = new FillY({ xs: [0, 1, 2, 3], y1: [1, 5, -2, 9], y2: 0, lineWidth: 0, fillColor: 'red', fillColorBelow: 'blue' })
  assert.deepEqual(f.getXRange(), [0, 3])
  assert.deepEqual(f.getYRange(), [-2, 9])
  assert.deepEqual(f.getYRange([0.2, 0.4]), [0, 5])
  const r = recorder()
  new FillY({ xs: [0, 10], y1: [5, -5], y2: 0, lineWidth: 0, fillColor: 'red', fillColorBelow: 'blue' }).draw(r, view([0, 10], [-10, 10]))
  const [above, below] = r.calls
  nearAll([...above[1].slice(0, 8)], [0, 25, 0, 50, 50, 50, 50, 50], 1e-4)
  nearAll([...below[1].slice(4, 12)], [50, 50, 50, 50, 100, 75, 100, 50], 1e-4)
  const n = 100_000
  const dense = new FillY({ y1: Float32Array.from({ length: n }, (_, i) => Math.sin(i / 50)), y2: -2, sampleRate: n, fillColor: 'red' })
  const q = recorder()
  dense.draw(q, view([0, 1], [-3, 3]))
  assert.ok(q.calls[0][2] <= 102)
  assert.throws(() => new FillY({ xs: [0, 1], y1: [1, 2, 3], fillColor: 'red' }))
  const fn = new FillY({ x: [0, Math.PI], y1: Math.sin, fillColor: 'red' })
  near(fn.getYRange()[1], 1, 1e-3)
})

test('stacked areas add up', () => {
  const [a, b] = stackedAreas([0, 1], [{ ys: [1, 2], color: '#f00' }, { ys: [10, NaN], color: '#0f0' }])
  assert.deepEqual([...a.y1], [1, 2])
  assert.deepEqual([...b.y2], [1, 2])
  assert.deepEqual([...b.y1], [11, 2])
})

test('moving average and Bollinger bands', () => {
  assert.deepEqual([...movingAverage([1, 2, 3, 4], 2)], [NaN, 1.5, 2.5, 3.5])
  const b = bollingerBands([2, 4, 4, 4, 5, 5, 7, 9], 8, 2) // textbook example: mean 5, deviation 2
  assert.deepEqual([b.middle[7], b.upper[7], b.lower[7]], [5, 9, 1])
  assert.ok(Number.isNaN(b.upper[6]))
  const gap = movingAverage([1, NaN, 3, 5, 7], 2)
  assert.deepEqual([...gap], [NaN, NaN, NaN, 4, 6])
})

const day = 86400_000
const bars = Array.from({ length: 10 }, (_, i) => ({ time: new Date(2024, 0, 1 + i + (i > 4 ? 2 : 0)), open: i, high: i + 2, low: i - 1, close: i + 1 }))

test('candlesticks: ranges, live bar, gapless ticks', () => {
  const c = new CandlestickSeries({ bars })
  near(c.width, 0.8 * day)
  assert.deepEqual(c.getYRange(), [-1, 11])
  assert.deepEqual(c.getYRange([+bars[3].time, +bars[3].time + 1]), [2, 5])
  c.updateLast(50)
  assert.equal(c.bars[9].high, 50)
  assert.equal(c.bars[9].close, 50)
  assert.equal(bars[9].close, 10) // the input is not changed
  c.updateLast(-7)
  assert.deepEqual([c.bars[9].high, c.bars[9].low], [50, -7])
  c.append({ time: +bars[9].time + day / 2, open: 0, high: 1, low: 0, close: 1 })
  near(c.width, 0.4 * day)
  const g = new CandlestickSeries({ bars, gapless: true })
  assert.deepEqual(g.getXRange(), [-0.4, 9.4])
  const t = g.indexTicks().generate({ min: -3, max: 12, length: 600 })
  assert.ok(t.ticks.length > 1 && t.ticks.every((k) => k.value >= 0 && k.value < 10))
  assert.equal(t.ticks[0].label, '2024-01-01')
})

test('candlesticks: many bars are merged without losing extremes', () => {
  const many = Array.from({ length: 50_000 }, (_, i) => ({ time: i, open: 1, high: i === 31234 ? 99 : 2, low: 0, close: 1.5 }))
  const c = new CandlestickSeries({ bars: many })
  const r = recorder()
  c.draw(r, view([0, 50_000], [0, 100]))
  assert.ok(c.lastDrawnPoints <= 100)
  const lines = r.calls[0][1]
  let top = Infinity
  for (let i = 0; i < r.calls[0][2]; i++) top = Math.min(top, lines[i * 4 + 1])
  assert.equal(top, 1)
})

test('function: limits and poles', () => {
  const f = new FunctionPlot({ fn: (x) => 1 / x, color: 'red' })
  assert.equal(f.getXRange(), null)
  assert.equal(f.getYRange(), null)
  assert.deepEqual(f.getYRange([1, 2]), [0.5, 1])
  const r = recorder()
  new FunctionPlot({ fn: Math.sqrt, x: [-5, 5], color: 'red' }).draw(r, view([-10, 10], [0, 3]))
  const d = r.calls[0][1]
  assert.equal(d[0], 25)
  assert.ok(Number.isNaN(d[1]))
})

test('pie: slices under the mouse and round shape', () => {
  const p = new Pie({ slices: [{ value: 1, color: '#f00' }, { value: 1, color: '#0f0' }, { value: 2, color: '#00f' }], donut: 0.5 })
  const v = view([-1, 1], [-1, 1])
  assert.equal(p.sliceAt(50 + 25, 50 - 25, v), 0) // top right
  assert.equal(p.sliceAt(50 + 25, 50 + 25, v), 1)
  assert.equal(p.sliceAt(10, 50, v), 2)
  assert.equal(p.sliceAt(50, 50, v), -1)
  const wide = view([-10, 10], [-1, 1])
  assert.equal(p.sliceAt(50 + 40, 50, wide), -1) // radius follows the tighter axis: 5 px
})

test('shapes: ranges with rotation and sectors', () => {
  const s = { color: '#f00' }
  assert.deepEqual(new Rectangle({ ...s, x: [3, 1], y: [0, 2] }).getXRange(), [1, 3])
  assert.deepEqual(new Polygon({ ...s, points: [[0, 1], [5, 2], [3, 9]] }).getYRange(), [1, 9])
  nearAll(new Ellipse({ ...s, x: 1, y: 1, radiusX: 4, radiusY: 2, rotation: 90 }).getXRange(), [-1, 3], 1e-9)
  nearAll(new Sector({ ...s, x: 0, y: 0, radiusX: 1, startAngle: 0, sweepAngle: 90, innerRadius: 0.5 }).getXRange(), [0, 1], 1e-9)
})

test('divider: only the neighbors change, with a smallest size', () => {
  nearAll(resizeTracks([0.25, 0.25, 0.5], 1, 0.1, 0.1), [0.35, 0.15, 0.5])
  nearAll(resizeTracks([0.25, 0.25, 0.5], 1, 0.9, 0.1), [0.4, 0.1, 0.5])
  nearAll(resizeTracks([0.25, 0.25, 0.5], 2, -0.9, 0.1), [0.25, 0.1, 0.65])
})

test('raster checks its size', () => {
  assert.throws(() => new Raster(2, 2, new Uint8ClampedArray(3)))
})

test('candlesticks: live from 0 or 1 bars', () => {
  const bar = (time) => ({ time, open: 1, high: 3, low: 0, close: 2 })
  for (const start of [0, 1]) {
    const c = new CandlestickSeries({ bars: Array.from({ length: start }, (_, i) => bar(i * 60000)) })
    c.getXRange() // as in a render
    for (let i = start; i < 4; i++) {
      c.append(bar(i * 60000))
      c.getXRange()
    }
    near(c.width, 48000, 1e-6)
  }
})

test('candlesticks: the only bar in view keeps its body', () => {
  const list = Array.from({ length: 10 }, (_, i) => ({ time: i, open: i, high: i + 3, low: i - 1, close: i + 2 }))
  for (const [data, x] of [[list, [2.65, 3.35]], [list.slice(0, 1), [-0.4, 0.4]]]) {
    const r = recorder()
    new CandlestickSeries({ bars: data }).draw(r, view(x, [-2, 14]))
    assert.deepEqual(r.calls.map((c) => c[2]), [1, 0, 1, 0]) // line and body of one rising bar
  }
})

test('fill: gaps stay open when zoomed out', () => {
  const n = 100_000
  const y1 = Float64Array.from({ length: n }, (_, i) => (i > 30_000 && i < 70_000 ? NaN : 1))
  y1[5000] = NaN // too narrow to be seen
  const r = recorder()
  new FillY({ y1, color: '#f00' }).draw(r, view([0, n], [0, 2]))
  for (const [kind, size, value] of [['strip', 4, 1], ['polyline', 2, 1]]) {
    const [, d, count] = r.calls.find((c) => c[0] === kind)
    let gaps = 0, prev = NaN
    for (let i = 0; i < count; i++) {
      const x = Number.isNaN(d[i * size + value]) ? NaN : d[i * size]
      if (Number.isNaN(x)) gaps++
      else if (prev === prev) assert.ok(x - prev <= 1, `${kind} jumps from ${prev} to ${x}`)
      prev = x
    }
    assert.equal(gaps, 1)
  }
})

test('functions are sampled evenly on a log axis', () => {
  const fn = (x) => Math.exp(-4 * (Math.log10(x) + 1) ** 2)
  const plot = { xAxis: new Axis({ edge: 'bottom', scale: 'log10' }) }
  const f = new FunctionPlot({ fn, color: '#f00' }), a = new FillY({ y1: fn, color: '#f00' })
  for (const p of [f, a]) {
    p.onAdd?.(plot)
    near(p.getYRange([1e-3, 1e3])[1], 1, 0.005)
  }
  const v = { ...view([1e-3, 1e3], [0, 1]), linearX: false, xAxis: plot.xAxis, xToPx: (x) => (Math.log10(x) + 3) / 6 * 100, pxToX: (p) => 10 ** (p / 100 * 6 - 3) }
  const r = recorder()
  a.draw(r, v)
  const [, d, count] = r.calls.find((c) => c[0] === 'strip')
  for (let i = 1; i < count; i++) near(d[i * 4] - d[i * 4 - 4], 1, 1e-3)
})

/** The parts of a plot that shared axes use */
const fakePlot = (items) => ({
  xAxis: new Axis({ edge: 'bottom' }), yAxis: new Axis({ edge: 'left' }), yPadding: 0.05, series: [...items], canvas: { parentNode: {} },
  add(p) { this.series.push(p); p.onAdd?.(this); return p },
  remove(p) { this.series.splice(this.series.indexOf(p), 1); p.onRemove?.(this) },
  destroy() { for (const p of this.series) { assert.ok(this.series.length < 10, 'endless loop'); p.onRemove?.(this) } this.canvas.parentNode = null },
})

test('shared axis: padding only from items with a range', () => {
  const none = { visible: true, independent: 'x', getXRange: () => null, getYRange: () => null }
  const a = fakePlot([]), b = fakePlot([new Heatmap({ values: [[1, 2]] }), none])
  const s = new sharing.SharedRange(a, false, () => [b])
  assert.deepEqual(s.paddingY, [0, 0])
  assert.deepEqual(s.getYRange(), [-0.5, 0.5])
  b.series.push(new Rectangle({ x: [0, 1], y: [0, 4], color: '#f00' }))
  assert.deepEqual(s.paddingY, [0.05, 0.05])
})

test('shared axis: survives clear(), ends with destroy() and detach()', () => {
  const a = fakePlot([]), b = fakePlot([new Heatmap({ values: [[1, 2]] })])
  let gone = 0
  const s = a.add(new sharing.SharedRange(a, true, () => [b], () => gone++))
  a.remove(s)
  assert.deepEqual(a.series, [s])
  a.destroy()
  assert.equal(gone, 1)
  assert.deepEqual(a.series, [s])
  b.destroy()
  assert.equal(s.getXRange(), null) // a destroyed plot does not count any more
  const c = fakePlot([]), t = c.add(new sharing.SharedRange(c, true, () => []))
  t.detach()
  assert.deepEqual(c.series, [])
})

test('heatmap: anywhere in a cell is on it', () => {
  const h = new Heatmap({ values: [[1, 2]] })
  const v = view([-0.5, 1.5], [-0.5, 0.5])
  const n = h.nearest(98, 3, v)
  assert.deepEqual([n.index, n.distance, n.px, n.py], [1, 0, 75, 50])
  // zoomed into a corner: the marked point stays on screen
  const z = h.nearest(50, 50, view([1.3, 1.5], [0.3, 0.5]))
  assert.deepEqual([z.index, z.px, z.py], [1, 0, 100])
})

test('nothing infinite or half missing is passed to the renderer', () => {
  const bad = [1, Infinity, 2, -Infinity, 1e300, NaN, 3], xs = bad.map((_, i) => i)
  const items = [
    new FillY({ xs, y1: bad, color: '#f00' }), new FillY({ xs, y1: bad, y2: 1, color: '#f00', fillColorBelow: '#00f' }),
    ...stackedAreas(xs, [{ ys: bad, color: '#f00' }, { ys: xs, color: '#0f0' }]),
    new Polygon({ points: bad.map((y, i) => [i, y]), color: '#f00' }), new Rectangle({ x: [0, Infinity], y: [0, 1], color: '#f00' }),
    new ContourLines({ values: [bad, bad.map((y) => y + 1)], levels: [1.5], color: '#f00' }),
  ]
  for (const p of items) {
    const r = recorder()
    p.draw(r, view([0, 6], [0, 5]))
    for (const [kind, d, count] of r.calls) {
      const size = kind === 'strip' ? 4 : 2
      for (let i = 0; i < count; i++) {
        const point = [...d.slice(i * size, (i + 1) * size)]
        assert.ok(point.every((x) => Math.abs(x) !== Infinity), `${p.constructor.name} ${kind}: ${point}`)
        if (kind === 'polygon') assert.ok(point.every(isFinite))
      }
    }
    const y = p.getYRange()
    if (y && !(p instanceof Rectangle)) assert.ok(y.every(isFinite))
  }
})
