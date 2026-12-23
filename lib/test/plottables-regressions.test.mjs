import assert from 'node:assert/strict'
import test from 'node:test'

// ---- just enough of a browser ----
/** What a 1 × 1 canvas would show for colors the browser does not turn into #rrggbb or rgba() */
const WIDE = { 'oklch(0.7 0.15 30)': [230, 122, 102, 255], 'color(srgb 0 0.5 1)': [0, 128, 255, 255] }
function context2d() {
  return {
    fillStyle: '', font: '',
    measureText: (t) => ({ width: t.length * 6 }),
    clearRect() {},
    fillRect() {},
    getImageData() {
      return { data: Uint8ClampedArray.from(WIDE[this.fillStyle] ?? [0, 0, 0, 255]) }
    },
    beginPath() {}, moveTo() {}, fill() {}, stroke() {},
    arc(_x, _y, r) {
      if (r < 0) throw new RangeError('IndexSizeError: The radius provided is negative')
      this.arcs = (this.arcs ?? 0) + 1
    },
  }
}
globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => context2d() }) }

const L = await import('../dist/index.js')
const { createView } = await import('../dist/scene.js')
const { computeLayout } = await import('../dist/axes/layout.js')
const { parseColor } = await import('../dist/render/Renderer.js')
const { WebGLRenderer } = await import('../dist/render/WebGLRenderer.js')

/** The parts of a Plot that layout and views use */
function fakePlot(items = [], axes = []) {
  const plot = {
    title: '', subtitle: '', titleStyle: {}, margins: null, theme: L.lightTheme, series: items,
    xAxis: new L.Axis({ edge: 'bottom' }), yAxis: new L.Axis({ edge: 'left' }),
  }
  plot.axes = [plot.xAxis, plot.yAxis, ...axes]
  plot.layout = computeLayout(plot, 900, 560, 1, plot.theme)
  for (const p of items) p.onAdd?.(plot)
  return plot
}

/** Records what is drawn, as the numbers that really arrive in the vertex buffers */
function recorder() {
  const calls = { segments: [], polyline: [], polygon: [], text: [] }
  const keep = (name, per) => (d, count) => calls[name].push([...d.subarray(0, count * per)])
  return {
    calls, kind: 'test', segments: keep('segments', 4), polyline: keep('polyline', 2), polygon: keep('polygon', 2),
    dots() {}, rects() {}, strip() {}, fillRect() {}, clip() {},
  }
}
function drawIn(plot, item) {
  const r = recorder()
  item.draw(r, createView(plot.layout, item.xAxis ?? plot.xAxis, item.yAxis ?? plot.yAxis, item, { text: (c) => r.calls.text.push(c) }))
  return r.calls
}

const mid = { x: 0, y: 0 }
/** Zoomed in far: both axes show 1e-4 around 3.7123 */
function zoomed() {
  const plot = fakePlot()
  for (const a of plot.axes) a.setLimits(3.7123, 3.7123 + 1e-4)
  const { x, y, w, h } = plot.layout.plot
  Object.assign(mid, { x: x + w / 2, y: y + h / 2 })
  return plot
}
/** Distance of the middle of the plot area from the infinite line through (xa, ya) and (xb, yb) */
const off = (xa, ya, xb, yb) => Math.abs((xb - xa) * (mid.y - ya) - (yb - ya) * (mid.x - xa)) / Math.hypot(xb - xa, yb - ya)

test('lines far beyond the view are cut in double precision', () => {
  const ends = { x1: 0, y1: 0, x2: 10, y2: 10 }
  for (const [item, kind] of [
    [new L.LineSegment(ends), 'segments'],
    [new L.Arrow(ends), 'segments'],
    [new L.Callout({ text: 'a', textX: 0, textY: 0, tipX: 10, tipY: 10 }), 'segments'],
    [new L.Bracket({ ...ends, size: 0 }), 'polyline'],
    [new L.Tooltip({ text: 'a', textX: 0, textY: 0, tipX: 10, tipY: 10, tailWidth: 0, border: '#000000' }), 'polyline'],
    [new L.Scatter({ xs: [0, 10], ys: [0, 10], color: '#000000' }), 'polyline'],
  ]) {
    const calls = drawIn(zoomed(), item)
    const name = item.constructor.name
    assert.ok(calls[kind].length > 0, `${name} is drawn`)
    for (const d of [...calls.segments, ...calls.polyline, ...calls.polygon]) {
      assert.ok(!d.some((v) => Math.abs(v) > 1e5), `${name}: ${d}`)
    }
    // one of the pieces passes through the middle of the plot area
    const d = calls[kind].flat()
    let best = Infinity
    for (let i = 0; i + 3 < d.length; i += kind === 'segments' ? 4 : 2) {
      const o = off(...d.slice(i, i + 4))
      if (o < best) best = o // not for gaps
    }
    assert.ok(best < 0.05, `${name} misses the middle by ${best} px`)
  }
})

test('the fill of a far away tooltip still covers its tail', () => {
  const plot = zoomed()
  const calls = drawIn(plot, new L.Tooltip({ text: 'a', textX: 0, textY: 0, tipX: 10, tipY: 10, tailWidth: 1e9 }))
  const p = calls.polygon[0]
  assert.ok(p.length >= 6 && p.every((v) => Math.abs(v) <= 1e5))
  let area = 0
  for (let i = 0; i < p.length; i += 2) area += p[i] * p[(i + 3) % p.length] - p[(i + 2) % p.length] * p[i + 1]
  assert.ok(Math.abs(area) / 2 > 1e4)
  const inside = [0.1, 0.1, 0.3, 0.3], [x1, y1, x2, y2] = inside // completely visible: unchanged
  for (const a of plot.axes) a.setLimits(0, 1)
  assert.equal(drawIn(plot, new L.Tooltip({ text: 'a', textX: x1, textY: y1, tipX: x2, tipY: y2 })).polygon[0].length, 14)
})

test('dashes of a cut line stay in place when the view moves', () => {
  const plot = zoomed()
  const line = new L.LineSegment({ x1: 0, y1: 3.71235, x2: 10, y2: 3.71235, linePattern: [10, 5] })
  /** Start of the pattern relative to a fixed place in the data */
  const phase = () => {
    const x = drawIn(plot, line).segments[0][0]
    const px = createView(plot.layout, plot.xAxis, plot.yAxis, null).xToPx(3.7123)
    return (((x - px) % 15) + 15) % 15
  }
  const a = phase()
  plot.xAxis.setLimits(3.7123 + 1.23e-5, 3.7123 + 1.123e-4)
  const d = Math.abs(phase() - a)
  assert.ok(Math.min(d, 15 - d) < 0.1, `moved by ${d}`)
})

test('a legend panel is sized for the drawing at hand, not for the screen', () => {
  const items = Array.from({ length: 12 }, (_, i) => new L.Scatter({ name: `Series number ${i}`, color: '#000', xs: [0], ys: [0] }))
  for (const [edge, w, h] of [['bottom', 480, 300], ['top', 480, 300], ['right', 480, 200], ['left', 480, 200]]) {
    const legend = new L.Legend({ edge })
    const plot = fakePlot([...items, legend])
    plot.layout = computeLayout(plot, 900, 560, 1, plot.theme)
    for (const size of [11, 13]) {
      const theme = { ...L.lightTheme, font: `${size}px sans-serif` }
      const layout = computeLayout(plot, w, h, 1, theme)
      const texts = []
      legend.draw(recorder(), createView(layout, plot.xAxis, plot.yAxis, legend, { text: (c) => texts.push(c) }))
      assert.equal(texts.length, 12)
      for (const t of texts) {
        assert.ok(t.x >= 0 && t.x + t.text.length * 6 <= w && t.y - size / 2 >= 0 && t.y + size / 2 <= h, `${edge} ${size}px: ${t.text} at ${t.x}, ${t.y}`)
      }
      const p = layout.panels.get(legend), a = layout.plot
      assert.ok(p.x + p.w <= a.x || p.x >= a.x + a.w || p.y + p.h <= a.y || p.y >= a.y + a.h, 'next to the plot area')
    }
  }
})

test('parseColor: colors that the canvas does not turn into rgb', () => {
  const bytes = (c) => parseColor(c).map((v) => Math.round(v * 255))
  assert.deepEqual(bytes('oklch(0.7 0.15 30)'), [230, 122, 102, 255])
  assert.deepEqual(bytes('color(srgb 0 0.5 1 / 0.5)'), [0, 128, 255, 128])
  assert.deepEqual([...parseColor('rgba(255, 0, 51, 0.5)')], [1, 0, 0.2, 0.5])
})

test('value labels are placed at their own axis when several share an edge', () => {
  const y2 = new L.Axis({ edge: 'left' }), y3 = new L.Axis({ edge: 'right' }), y4 = new L.Axis({ edge: 'right' }), x2 = new L.Axis({ edge: 'bottom' })
  const plot = fakePlot([], [y2, y3, y4, x2])
  for (const a of plot.axes) a.setLimits(0, 1)
  plot.layout = computeLayout(plot, 900, 560, 1, plot.theme)
  const { plot: area, slots } = plot.layout
  const offset = (a) => slots.find((s) => s.axis === a).offset
  assert.ok(offset(y2) > 0 && offset(y4) > 0 && offset(x2) > 0)
  const at = (item) => drawIn(plot, item).text
  const line = { y: 0.5, color: '#000000', label: 'v' }
  // distance to where the label of the first axis goes
  const base = at(new L.HorizontalLine(line))[0].x
  assert.equal(at(new L.HorizontalLine({ ...line, yAxis: y2 }))[0].x, base - offset(y2))
  const right = at(new L.HorizontalLine({ ...line, yAxis: y3 }))[0].x
  assert.equal(at(new L.HorizontalLine({ ...line, yAxis: y4 }))[0].x, right + offset(y4))
  assert.equal(at(new L.HorizontalLine({ ...line, yAxis: y4, labelPosition: 'opposite' }))[0].x, base, 'the other edge')
  const v = { x: 0.5, color: '#000000', label: 'v' }
  assert.equal(at(new L.VerticalLine({ ...v, xAxis: x2 }))[0].y, at(new L.VerticalLine(v))[0].y + offset(x2))
  const first = at(new L.Crosshair({ x: 0.5, y: 0.5 })), second = at(new L.Crosshair({ x: 0.5, y: 0.5, xAxis: x2, yAxis: y2 }))
  assert.equal(first.length, 2)
  const sum = (ts, k) => ts.reduce((s, t) => s + t[k], 0)
  assert.ok(Math.abs(sum(second, 'y') - sum(first, 'y') - offset(x2)) < 1e-6)
  assert.ok(Math.abs(sum(first, 'x') - sum(second, 'x') - offset(y2)) < 1e-6)
  assert.ok(area.w > 0)
})

const color = '#000000', draggable = true, round = (v) => Math.round(v)
/** Every item that can be dragged, with a place to grab it, on axes 0 … 10 */
const draggables = () => [
  [new L.HorizontalLine({ y: 5.3, color, draggable, snap: round }), 2, 5.3, ['y']],
  [new L.VerticalLine({ x: 5.3, color, draggable, snap: round }), 5.3, 2, ['x']],
  [new L.HorizontalSpan({ x1: 3.3, x2: 7.7, color, draggable, snap: round }), 5, 5, ['x1', 'x2']],
  [new L.VerticalSpan({ y1: 3.3, y2: 7.7, color, draggable, snap: round }), 5, 3.3, ['y1', 'y2']],
  [new L.Marker({ x: 7.1, y: 3.3, color, draggable }), 7.1, 3.3, ['x', 'y']],
  [new L.LineSegment({ x1: 1.1, y1: 1.1, x2: 7.3, y2: 1.1, draggable }), 4, 1.1, ['x1', 'y1', 'x2', 'y2']],
  [new L.Arrow({ x1: 1.1, y1: 1.1, x2: 7.3, y2: 1.1, draggable }), 1.1, 1.1, ['x1', 'y1', 'x2', 'y2']],
  [new L.Bracket({ x1: 1.1, y1: 1.1, x2: 7.3, y2: 1.1, draggable }), 1.1, 1.1, ['x1', 'y1', 'x2', 'y2']],
  [new L.TextLabel({ x: 7.1, y: 3.3, text: 'text', draggable }), 7.15, 3.35, ['x', 'y']],
  [new L.Callout({ text: 'text', textX: 7.1, textY: 3.3, tipX: 1.1, tipY: 1.3, draggable }), 7.1, 3.3, ['textX', 'textY', 'tipX', 'tipY']],
  [new L.Tooltip({ text: 'text', textX: 7.1, textY: 3.3, tipX: 1.1, tipY: 1.3, draggable }), 1.1, 1.3, ['textX', 'textY', 'tipX', 'tipY']],
]
function tenPlot() {
  const plot = fakePlot()
  for (const a of plot.axes) a.setLimits(0, 10)
  return createView(plot.layout, plot.xAxis, plot.yAxis, null)
}
function grab(item, x, y, view) {
  drawInView(item, view) // texts learn their size when drawn
  const h = item.hit(view.xToPx(x), view.yToPx(y), view)
  assert.ok(h, `${item.constructor.name} is hit`)
  return h
}
const drawInView = (item, view) => item.draw(recorder(), { ...view, text() {} })
const rangeOf = (item) => [item.getXRange(), item.getYRange()]

test('cancel restores the exact values', () => {
  const view = tenPlot()
  /** Like Interaction.cancel() */
  const dragAndCancel = (item, x, y) => {
    const h = grab(item, x, y, view), px = view.xToPx(x), py = view.yToPx(y)
    h.drag({ px: px + 37, py: py + 41, view })
    const back = { px, py, view }
    if (h.cancel) h.cancel(back)
    else {
      h.drag(back)
      h.end?.(back)
    }
  }
  for (const [item, x, y, keys] of draggables()) {
    const values = () => keys.map((k) => item[k])
    const before = values(), range = rangeOf(item), ended = []
    item.onDragEnd = () => ended.push(values())
    dragAndCancel(item, x, y)
    assert.deepEqual(values(), before, item.constructor.name)
    assert.deepEqual(ended, [before], 'listeners hear about it')
    assert.deepEqual(rangeOf(item), range)
  }
  const xs = [1, 7], ys = [2, 3.3]
  const s = new L.Scatter({ color, xs, ys, xScale: 1.1, yOffset: 0.7, draggable })
  dragAndCancel(s, 7 * 1.1, 3.3 + 0.7)
  assert.deepEqual([xs, ys], [[1, 7], [2, 3.3]])
  assert.deepEqual(s.getYRange(), [2 + 0.7, 3.3 + 0.7])
})

test('an item removed while it is dragged gives its real range again', () => {
  const view = tenPlot()
  const scatter = new L.Scatter({ color, xs: [1, 7], ys: [2, 3.3], draggable })
  for (const [item, x, y] of [...draggables(), [scatter, 7, 3.3]]) {
    const name = item.constructor.name, before = rangeOf(item)
    const h = grab(item, x, y, view)
    h.drag({ px: view.xToPx(x) + 90, py: view.yToPx(y) - 90, view })
    assert.deepEqual(rangeOf(item), before, `${name}: held while dragging`)
    item.onRemove?.()
    assert.notDeepEqual(rangeOf(item), before, `${name}: follows the item again`)
  }
})

test('markers without a positive size are left out', () => {
  const ctx = context2d()
  const r = new L.Canvas2DRenderer({ width: 100, height: 100, getContext: () => ctx })
  r.dots(Float32Array.of(1, 1, 2, 2, 3, 3, 4, 4), 4, '#000000', [5, -1, NaN, 5])
  assert.equal(ctx.arcs, 2)
})

test('WebGL: a dash pattern without lengths is a solid line', () => {
  const drawn = []
  const gl = new Proxy({}, {
    get: (_, name) => (name === 'drawArrays' ? (_m, _f, n) => drawn.push(n) : name === 'getParameter' ? () => [1, 64] : /^[A-Z_0-9]+$/.test(name) ? 1 : () => ({})),
  })
  const r = new WebGLRenderer({ width: 100, height: 100, getContext: () => gl, addEventListener() {} })
  r.begin('#ffffff')
  const count = (dash) => {
    drawn.length = 0
    r.segments(Float32Array.of(0, 0, 50, 50), 1, '#000000', 1, dash)
    r.polyline(Float32Array.of(0, 0, 50, 50), 2, '#000000', 1, dash)
    return [...drawn]
  }
  const solid = count(undefined)
  assert.ok(solid.length >= 2)
  assert.deepEqual(count([]), solid)
  assert.deepEqual(count([0, 0]), solid)
})

test('a tooltip whose tip is not a number is drawn without a tail', () => {
  const plot = fakePlot()
  for (const a of plot.axes) a.setLimits(0, 1)
  const calls = drawIn(plot, new L.Tooltip({ text: 'a', textX: 0.5, textY: 0.5, tipX: NaN, tipY: 0.1 }))
  assert.equal(calls.polygon.length, 1)
  assert.ok([...calls.polygon, ...calls.polyline].flat().every((v) => !Number.isNaN(v)))
  const none = drawIn(plot, new L.Tooltip({ text: 'a', textX: NaN, textY: 0.5, tipX: 0.1, tipY: 0.1 }))
  assert.deepEqual([none.polygon, none.polyline, none.text], [[], [], []])
})

test('SVG: a polygon with a position that is not a number is left out', () => {
  const svg = new L.SvgRenderer()
  svg.resize(100, 100)
  svg.begin('#ffffff')
  svg.polygon(Float32Array.of(1, 1, NaN, 2, 3, 3), 3, '#000000')
  svg.end()
  assert.ok(!svg.toString().includes('NaN'))
})
