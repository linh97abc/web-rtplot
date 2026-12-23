import assert from 'node:assert/strict'
import test from 'node:test'

// ---- the little of a browser that Plot needs ----
const ctx2d = new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === 'measureText' ? (s) => ({ width: s.length * 6 }) : () => {}), set: (t, k, v) => ((t[k] = v), true) })
const element = (w = 600, h = 300) => ({
  style: {}, width: 0, height: 0,
  appendChild(c) { return c }, append() {}, remove() {}, addEventListener() {}, removeEventListener() {}, removeAttribute() {},
  getBoundingClientRect: () => ({ left: 0, top: 0, width: w, height: h }),
  getContext: (kind) => (kind === '2d' ? ctx2d : null),
})
let frames = []
let clock = 1000
Object.assign(globalThis, {
  document: { createElement: () => element() },
  window: { devicePixelRatio: 1, addEventListener() {}, removeEventListener() {} },
  getComputedStyle: () => ({ position: 'relative' }),
  ResizeObserver: class { observe() {} disconnect() {} },
  requestAnimationFrame: (f) => frames.push(f),
})
/** Run the requested frames, at most `max`; returns how many there were */
function run(max = 1) {
  let n = 0
  for (; n < max && frames.length > 0; n++) {
    const now = frames
    frames = []
    clock += 16
    for (const f of now) f(clock)
  }
  return n
}

const { Canvas2DRenderer, Plot, SignalSeries, SquareUnits, StreamSeries } = await import('../dist/index.js')
const create = (opts) => {
  frames = []
  return new Plot(element(), { renderer: 'canvas2d', ...opts })
}
/** A renderer that calls `fn` when drawing starts */
const spy = (fn) => new Proxy(new Canvas2DRenderer(element()), { get: (t, k) => (k === 'begin' ? fn : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) })
/** Units per pixel on x divided by those on y */
const ratio = (p, area) => (p.xMax - p.xMin) / area.w / ((p.yMax - p.yMin) / area.h)
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} ≈ ${b}`)

for (const [name, stop] of Object.entries({
  cleared: (p, s) => s.clear(),
  removed: (p, s) => p.remove(s),
  hidden: (p, s) => (s.visible = false),
})) {
  test(`a scrolling plot comes to rest when its stream is ${name}`, () => {
    const p = create({ followWindow: 1 })
    const s = p.add(new StreamSeries({ capacity: 10_000, sampleRate: 1000 }))
    for (let i = 0; i < 100; i++) {
      s.push(new Float32Array(20).fill(i % 5))
      run()
    }
    assert.equal(run(3), 3, 'still scrolling')
    stop(p, s)
    assert.ok(run(20) < 20)
    // and goes on afterwards
    if (name === 'cleared') {
      s.push(new Float32Array(5000))
      run()
      near(p.xMax, 5, 1e-2)
    }
  })
}

const square = () => {
  const p = create()
  p.rules.push(new SquareUnits())
  p.add(new SignalSeries({ ys: [0, 3, 1, 4], sampleRate: 1 }))
  run()
  return p
}

test('SquareUnits: still square in the same frame in which the layout changes', () => {
  const p = square()
  near(ratio(p, p.layout.plot), 1)
  const { h } = p.layout.plot
  p.title = 'A title'
  p.subtitle = 'and more'
  p.invalidate()
  run()
  assert.ok(p.layout.plot.h < h)
  near(ratio(p, p.layout.plot), 1)
  const limits = [p.xMin, p.xMax, p.yMin, p.yMax]
  p.invalidate()
  run()
  ;[p.xMin, p.xMax, p.yMin, p.yMax].forEach((v, i) => near(v, limits[i]))
})

test('SquareUnits: exports of any shape are square and leave the plot alone', () => {
  const p = square()
  p.setXLimits(0, 1)
  p.setYLimits(0, 1)
  run()
  const before = JSON.stringify([p.getState(), p.layout.plot])
  let events = 0
  p.onViewChange(() => events++)
  for (const [width, height] of [[1000, 300], [300, 1000], [600, 300]]) {
    let seen
    const { layout } = p.renderTo(spy(() => (seen = p.getState())), { width, height })
    near(ratio(seen, layout.plot), 1)
    assert.equal(JSON.stringify([p.getState(), p.layout.plot]), before)
  }
  assert.equal(events, 0)
  p.invalidate()
  run()
  assert.equal(JSON.stringify([p.getState(), p.layout.plot]), before)
})

test('export right after push() shows the new data and does not disturb the scrolling', () => {
  const p = create({ followWindow: 1 })
  const s = p.add(new StreamSeries({ capacity: 10_000, sampleRate: 1000 }))
  run()
  s.push(new Float32Array(3000).fill(7))
  let seen
  const before = JSON.stringify([p.getState(), p.xAxis.viewMode])
  p.renderTo(spy(() => (seen = p.getState())))
  near(seen.xMax, 3, 1e-2)
  assert.ok(seen.yMin < 7 && seen.yMax > 7)
  assert.equal(JSON.stringify([p.getState(), p.xAxis.viewMode]), before)
})
