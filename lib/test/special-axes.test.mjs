import assert from 'node:assert/strict'
import test from 'node:test'

// ---- the little of a browser that Plot needs ----
const ctx2d = new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === 'measureText' ? (s) => ({ width: s.length * 6 }) : () => {}), set: (t, k, v) => ((t[k] = v), true) })
const element = (w = 600, h = 400) => ({
  style: {}, width: 0, height: 0,
  appendChild(c) { return c }, append() {}, remove() {}, addEventListener() {}, removeEventListener() {}, removeAttribute() {},
  getBoundingClientRect: () => ({ left: 0, top: 0, width: w, height: h }),
  getContext: (kind) => (kind === '2d' ? ctx2d : null),
})
Object.assign(globalThis, {
  document: { createElement: () => element() },
  window: { devicePixelRatio: 1, addEventListener() {}, removeEventListener() {} },
  getComputedStyle: () => ({ position: 'relative' }),
  ResizeObserver: class { observe() {} disconnect() {} },
  requestAnimationFrame: () => 0,
})
const { Canvas2DRenderer, Plot, Scatter, SmithChart, TriangularAxis } = await import('../dist/index.js')

const near = (a, b, eps = 1e-12) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`)
const H = Math.sqrt(3) / 2

/** View of w × h px without a browser, that keeps the texts */
const view = (x, y, { w = 400, h = 400, invertX = false, invertY = false } = {}) => {
  const X = (v) => ((v - x[0]) / (x[1] - x[0])) * w, Y = (v) => ((v - y[0]) / (y[1] - y[0])) * h
  const texts = []
  return {
    texts, xMin: x[0], xMax: x[1], yMin: y[0], yMax: y[1], left: 0, top: 0, width: w, height: h, dpr: 1, linearX: true, linearY: true,
    xToPx: invertX ? (v) => w - X(v) : X, yToPx: invertY ? Y : (v) => h - Y(v),
    text: (text, px, py, style) => texts.push({ text, px, py, ...style }),
    theme: { plotBackground: '#fff', text: 'text', grid: 'grid', axis: 'axis', font: '10px sans-serif' }, panel: null,
  }
}
const around = (x, y, r) => [[x - r, x + r], [y - r, y + r]]
/** Renderer that keeps copies of what it is asked to draw */
const draw = (item, v) => {
  const calls = []
  item.draw(new Proxy({}, { get: (_, kind) => (data, count, color, width, dash) => calls.push({ kind, data: data.slice(0, count * (kind === 'segments' ? 4 : 2)), count, color, width, dash }) }), v)
  return calls
}
/** Points of a polyline as data coordinates, split at the gaps */
const lines = (call, v) => {
  const out = [[]]
  for (let i = 0; i < call.count; i++) {
    const px = call.data[i * 2], py = call.data[i * 2 + 1]
    if (px !== px) out.push([])
    else out.at(-1).push([(px - v.xToPx(0)) / (v.xToPx(1) - v.xToPx(0)), (py - v.yToPx(0)) / (v.yToPx(1) - v.yToPx(0))])
  }
  return out
}
/** Number of lines of a polyline that go through the middle of a 400 × 400 px view */
const through = ({ data: d, count }) => {
  let n = 0, hit = false
  for (let i = 1; i < count; i++) {
    const ax = d[i * 2 - 2], ay = d[i * 2 - 1], bx = d[i * 2], by = d[i * 2 + 1], len = Math.hypot(bx - ax, by - ay)
    if (len !== len) hit = false
    const along = ((bx - ax) * (200 - ax) + (by - ay) * (200 - ay)) / len
    if (hit || !(along >= 0 && along <= len) || Math.abs((bx - ax) * (200 - ay) - (by - ay) * (200 - ax)) / len > 0.2) continue
    hit = true
    n++
  }
  return n
}

test('Smith chart: impedance to position and back', () => {
  const s = new SmithChart()
  assert.deepEqual(s.toXY(1), { x: 0, y: 0 })
  assert.deepEqual(s.toXY(0), { x: -1, y: 0 })
  const p = s.toXY(0, 1)
  near(p.x, 0)
  near(p.y, 1)
  // the example of the ScottPlot cookbook, (z - 1) / (z + 1) by hand
  const q = s.toXY(0.2, -0.5), d = 1.2 ** 2 + 0.25
  near(q.x, (-0.8 * 1.2 + 0.25) / d)
  near(q.y, -1 / d)
  for (const [r, x] of [[0, 0], [0.2, -0.5], [3, 40], [1e-6, 1e-6], [-0.5, 2], [0, 1e5], [2, 0]]) {
    const { x: u, y: w } = s.toXY(r, x), z = s.fromXY(u, w)
    near(z.resistance, r, 1e-5 * (1 + Math.abs(x)))
    near(z.reactance, x, 1e-5 * (1 + Math.abs(x)))
  }
})

test('Smith chart: infinite impedance, z = -1 and NaN', () => {
  const s = new SmithChart()
  for (const z of [[Infinity, 0], [0, Infinity], [3, -Infinity], [1e200, -1e200], [Infinity, Infinity]]) assert.deepEqual(s.toXY(...z), { x: 1, y: 0 })
  assert.deepEqual(s.fromXY(1, 0), { resistance: Infinity, reactance: 0 })
  assert.deepEqual(s.toXY(-1, 0), { x: NaN, y: NaN })
  assert.deepEqual(s.toXY(-1, 1e-300), { x: NaN, y: NaN })
  assert.deepEqual(s.fromXY(1e200, 5), { resistance: -1, reactance: 0 })
  assert.deepEqual(s.fromXY(Infinity, 0), { resistance: -1, reactance: 0 })
  assert.deepEqual(s.toXY(NaN, 1), { x: NaN, y: NaN })
  assert.deepEqual(s.toXY(1, NaN), { x: NaN, y: NaN })
  assert.deepEqual(s.fromXY(NaN, 0), { resistance: NaN, reactance: NaN })
})

test('whole arrays: same as single points, into existing arrays', () => {
  const s = new SmithChart(), t = new TriangularAxis()
  const a = [0.2, 1, Infinity, -1, 0.7], b = [-0.5, 0, 0, 0, 3], c = [1, 2, 3, 4, 5]
  const p = s.toXYArrays(a, b), q = t.toXYArrays(a, b, c)
  assert.ok(p.xs instanceof Float64Array)
  for (let i = 0; i < a.length; i++) {
    assert.deepEqual({ x: p.xs[i], y: p.ys[i] }, s.toXY(a[i], b[i]))
    assert.deepEqual({ x: q.xs[i], y: q.ys[i] }, t.toXY(a[i], b[i], c[i]))
  }
  const out = { xs: new Float32Array(5), ys: new Float32Array(5) }
  assert.equal(s.toXYArrays(a, b, out), out)
  assert.equal(out.xs[1], 0)
  const z = s.fromXYArrays(p.xs, p.ys)
  near(z.reactances[0], -0.5)
  assert.equal(z.resistances[2], Infinity)
  const f = t.fromXYArrays(...Object.values(t.toXYArrays([0.2, 0.5], [0.3, 0.5], null)))
  near(f.right[0], 0.5)
  near(f.bottom[1], 0.5)
  assert.throws(() => s.toXYArrays([1, 2], [1]), /same length/)
  assert.throws(() => t.toXYArrays([1, 2], [1, 2], [1]), /same length/)
  assert.throws(() => t.toXYArrays([1, 2], [1, 2], null, { xs: new Float64Array(1), ys: new Float64Array(2) }), /same length/)
})

test('Smith chart: circles and arcs lie where the impedance is constant', () => {
  const s = new SmithChart({ resistances: [0.5, 3], reactances: [0.25, 2], resistanceColor: 'r', reactanceColor: 'x' })
  const v = view([-1.2, 1.2], [-1.2, 1.2])
  const calls = draw(s, v)
  assert.deepEqual(calls.map((c) => c.color), ['r', 'x', 'axis'])
  const circles = lines(calls[0], v), arcs = lines(calls[1], v)
  assert.equal(circles.length, 2)
  assert.equal(arcs.length, 4)
  const { fromXY } = s, scale = v.xToPx(1) - v.xToPx(0)
  circles.forEach((l, i) => {
    const cx = [1 / 3, 3 / 4][i], radius = [2 / 3, 1 / 4][i]
    for (const [x, y] of l) near(Math.hypot(x - cx, y), radius, 1e-5)
    // the straight pieces stay close to the circle
    for (let k = 1; k < l.length; k++) near(Math.hypot((l[k][0] + l[k - 1][0]) / 2 - cx, (l[k][1] + l[k - 1][1]) / 2) * scale, radius * scale, 0.11)
    near(l[0][0], l.at(-1)[0], 1e-5) // closed
  })
  arcs.forEach((l, i) => {
    const wanted = [0.25, -0.25, 2, -2][i]
    for (const [x, y] of l) assert.ok(Math.hypot(x, y) < 1 + 1e-5)
    near(Math.hypot(...l.at(-1)), 1, 1e-5) // ends on the rim
    near(l[0][0], 1, 1e-5)
    const mid = l[l.length >> 1]
    near(fromXY.call(s, ...mid).reactance, wanted, 1e-3)
  })
  // unusable values are left out
  const odd = draw(new SmithChart({ resistances: [NaN, -1, -0.5, Infinity, 0], reactances: [NaN, 0, Infinity] }), v)
  assert.deepEqual(odd.map((c) => c.color), ['axis'])
})

test('Smith chart: zoomed in far', () => {
  const s = new SmithChart({ gridPattern: 'dashed' })
  for (const zoom of [1e-2, 1e-5, 1e-9, 1e-12]) {
    // where the circle r = 1 meets the arc x = 1
    const { x, y } = s.toXY(1, 1), v = view(...around(x, y, zoom))
    const [grid] = draw(s, v)
    assert.ok(grid.count >= 4 && grid.count < 2000, `${grid.count} points`)
    assert.ok(grid.data.every((p) => p !== p || Math.abs(p) < 2000), 'close to the view')
    assert.equal(through(grid), 2, `at ${zoom}`)
  }
  // nothing in view
  assert.deepEqual(draw(s, view(...around(500, 500, 1))), [])
  // a reactance close to 0 is almost a straight line, close to infinity almost a point
  for (const c of draw(new SmithChart({ reactances: [1e-300, 1e-9, 1e9, 1e300] }), view([-1.2, 1.2], [-1.2, 1.2]))) {
    assert.ok(c.data.every((p) => p !== p || Math.abs(p) < 1000))
  }
})

test('Smith chart: labels', () => {
  const v = view([-1.2, 1.2], [-1.2, 1.2])
  draw(new SmithChart(), v)
  const of = (t) => v.texts.find((x) => x.text === t)
  assert.ok(of('+j1').py < 40 && of('-j1').py > 360)
  assert.ok(of('0').px < 40 && of('∞').px > 360)
  assert.ok(of('0.2') && of('10') && of('+j0.2') && of('-j10'))
  const inverted = view([-1.2, 1.2], [-1.2, 1.2], { invertX: true, invertY: true })
  draw(new SmithChart(), inverted)
  assert.ok(inverted.texts.find((x) => x.text === '+j1').py > 360)
  assert.ok(inverted.texts.find((x) => x.text === '∞').px < 40)
  const small = view([-1.5, 1.5], [-1.5, 1.5], { w: 90, h: 90 })
  draw(new SmithChart(), small)
  assert.ok(small.texts.length < v.texts.length, 'fewer labels')
  const none = view([-1.2, 1.2], [-1.2, 1.2])
  draw(new SmithChart({ tickLabels: false }), none)
  assert.equal(none.texts.length, 0)
  const own = view([-1.2, 1.2], [-1.2, 1.2])
  draw(new SmithChart({ resistances: [1], reactances: [-1], formatResistance: (r) => `${r * 50} Ω`, formatReactance: (x) => `${x * 50}j` }), own)
  assert.deepEqual(own.texts.map((t) => t.text).sort(), ['-50j', '0', '50 Ω', '50j', '∞'])
})

test('triangular axis: corners, ratios and direction', () => {
  const cw = new TriangularAxis(), ccw = new TriangularAxis({ clockwise: false })
  const at = (t, f, x, y) => {
    const p = t.toXY(...f)
    near(p.x, x)
    near(p.y, y)
  }
  at(cw, [1, 0, 0], 0, 0)
  at(cw, [0, 1, 0], 0.5, H)
  at(cw, [0, 0, 1], 1, 0)
  at(ccw, [1, 0, 0], 1, 0)
  at(ccw, [0, 1, 0], 0, 0)
  at(ccw, [0, 0, 1], 0.5, H)
  for (const t of [cw, ccw]) {
    at(t, [1, 1, 1], 0.5, H / 3)
    assert.deepEqual(t.toXY(20, 30, 50), t.toXY(0.2, 0.3, 0.5))
    assert.deepEqual(t.toXY(0.25, 0.25), t.toXY(1, 1, 2))
    for (const f of [[0.2, 0.3, 0.5], [1, 0, 0], [-0.1, 0.4, 0.7]]) {
      const p = t.toXY(...f), back = t.fromXY(p.x, p.y)
      near(back.bottom, f[0])
      near(back.left, f[1])
      near(back.right, f[2])
    }
    for (const f of [[0, 0, 0], [1, -1, 0], [-1, -1, -1], [NaN, 1, 1], [Infinity, 1, 1]]) assert.deepEqual(t.toXY(...f), { x: NaN, y: NaN })
  }
})

test('triangular axis: grid lines follow constant fractions, labels sit at their value', () => {
  for (const clockwise of [true, false]) {
    for (const flip of [{}, { invertX: true }, { invertY: true }]) {
      const t = new TriangularAxis({ clockwise, divisions: 4, bottom: { gridColor: 'b' }, left: { gridColor: 'l', color: 'left' }, right: { gridColor: 'r' } })
      const v = view([-0.2, 1.2], [-0.3, 1.1], flip)
      const calls = draw(t, v)
      const data = (px, py) => t.fromXY((px - v.xToPx(0)) / (v.xToPx(1) - v.xToPx(0)), (py - v.yToPx(0)) / (v.yToPx(1) - v.yToPx(0)))
      for (const [color, part] of [['b', 'bottom'], ['l', 'left'], ['r', 'right']]) {
        const { data: d, count } = calls.find((c) => c.color === color)
        assert.equal(count, 3)
        for (let i = 0; i < 3; i++) {
          const a = data(d[i * 4], d[i * 4 + 1]), b = data(d[i * 4 + 2], d[i * 4 + 3])
          near(a[part], (i + 1) / 4, 1e-5)
          near(b[part], (i + 1) / 4, 1e-5)
          near(Math.min(...Object.values(a)), 0, 1e-5) // from edge to edge
          near(Math.min(...Object.values(b)), 0, 1e-5)
        }
      }
      const labels = v.texts.filter((x) => x.color === 'left')
      assert.deepEqual(labels.map((x) => x.text), ['0', '0.25', '0.50', '0.75', '1.00'])
      for (const l of labels) {
        const f = data(l.px, l.py)
        near(f.left, +l.text, 0.03) // in the direction of its grid line
        assert.ok(Math.min(f.bottom, f.left, f.right) < 0, 'outside the triangle')
      }
    }
  }
})

test('triangular axis: batches, colors and titles', () => {
  const v = view([-0.2, 1.2], [-0.3, 1.1])
  const t = new TriangularAxis({ bottom: 'B', left: 'L', right: { title: 'R', color: 'red' }, fillColor: 'fill' })
  const calls = draw(t, v)
  assert.deepEqual(calls.map((c) => [c.kind, c.color]), [
    ['polygon', 'fill'], ['segments', 'grid'], ['segments', 'axis'], ['segments', 'red'], ['polyline', 'axis'], ['polyline', 'axis'], ['polyline', 'red'],
  ])
  const title = (s) => v.texts.find((x) => x.text === s)
  assert.equal(title('B').rotation, 0)
  near(title('L').rotation, -60, 1e-6)
  near(title('R').rotation, 60, 1e-6)
  assert.equal(title('R').color, 'red')
  assert.ok(title('L').px < v.xToPx(0.25) && title('R').px > v.xToPx(0.75) && title('B').py > v.yToPx(0))
  assert.equal(draw(new TriangularAxis(), v).length, 3)
})

test('triangular axis: zoomed in far, the grid gets finer and stays small', () => {
  for (const zoom of [1e-2, 1e-6, 1e-10]) {
    const t = new TriangularAxis({ fillColor: 'fill', left: 'L' }), v = view(...around(0.25, H / 2, zoom)) // middle of the left edge
    const calls = draw(t, v)
    const [fill, grid, , edge] = calls
    assert.ok(fill.count >= 3 && fill.count <= 7)
    assert.ok(grid.count > 6 && grid.count < 100, `${grid.count} lines`)
    for (const c of calls) assert.ok(c.data.every((p) => p !== p || Math.abs(p) < 25_000))
    assert.equal(through(edge), 1)
    assert.ok(v.texts.length > 3 && v.texts.length < 30)
  }
  const inside = draw(new TriangularAxis({ fillColor: 'fill' }), view(...around(0.5, 0.3, 1e-3)))
  assert.deepEqual([inside[0].kind, inside[0].count], ['polygon', 4]) // the whole view
  assert.deepEqual(draw(new TriangularAxis({ fillColor: 'fill' }), view(...around(500, 500, 1))), [])
  // a huge number of divisions is thinned out
  const many = draw(new TriangularAxis({ divisions: 1e9 }), view([-0.2, 1.2], [-0.3, 1.1]))
  assert.ok(many[0].count < 400, `${many[0].count} lines`)
})

test('nothing is drawn on a log axis', () => {
  const v = { ...view([0.1, 10], [0.1, 10]), linearX: false }
  for (const item of [new SmithChart(), new TriangularAxis()]) assert.deepEqual(draw(item, v), [])
})

test('in a plot: same scale on both axes, all labels in view, everything undone on removal', () => {
  const box = (t) => {
    const w = t.text.length * 3, h = 5.5, a = (t.rotation * Math.PI) / 180
    return [w * Math.abs(Math.cos(a)) + h * Math.abs(Math.sin(a)), w * Math.abs(Math.sin(a)) + h * Math.abs(Math.cos(a))]
  }
  const off = { visible: false, grid: false }
  for (const [w, h] of [[600, 400], [300, 700], [1500, 260]]) {
    for (const inverted of [false, true]) {
      for (const make of [() => new SmithChart(), () => new TriangularAxis({ bottom: 'Bottom', left: 'A longer title', right: 'Right' })]) {
        const plot = new Plot(element(w, h), { renderer: 'canvas2d', xAxis: { ...off, inverted }, yAxis: { ...off, inverted } })
        const item = plot.add(make())
        assert.equal(plot.rules.length, 1)
        plot.render()
        const { layout, texts } = plot.renderTo(new Canvas2DRenderer(element()))
        const p = layout.plot
        near((plot.xMax - plot.xMin) / p.w, (plot.yMax - plot.yMin) / p.h, 1e-9)
        assert.ok(texts.length > 5)
        let closest = Infinity
        for (const t of texts) {
          const [bw, bh] = box(t)
          closest = Math.min(closest, t.x - bw - p.x, p.x + p.w - t.x - bw, t.y - bh - p.y, p.y + p.h - t.y - bh)
        }
        assert.ok(closest >= 0 && closest < 12, `${closest} px left at ${w} × ${h}`)
        plot.remove(item)
        assert.equal(plot.rules.length, 0)
      }
    }
  }
})

test('data on top does not change the axis, and updates are drawn', () => {
  const plot = new Plot(element(), { renderer: 'canvas2d' })
  const s = plot.add(new SmithChart())
  const out = s.toXYArrays([1, 0, Infinity, -1], [0, 1, 0, 0])
  plot.add(new Scatter({ ...out }))
  plot.render()
  assert.ok(plot.xMin < -1 && plot.xMax > 1 && plot.xMax < 2.2)
  const before = plot.xMax - plot.xMin
  s.tickLabels = false
  s.update()
  plot.render()
  assert.ok(plot.xMax - plot.xMin < before)
})
