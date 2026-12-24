// The core of rtplot: signals with millions of points and realtime streams. The work per frame must depend on the
// size of the plot in pixels, not on the number of samples. Mostly counted instead of timed, so it holds on any machine.
import assert from 'node:assert/strict'
import test from 'node:test'

// ---- the little of a browser that Plot needs ----
const ctx2d = new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === 'measureText' ? (s) => ({ width: s.length * 6 }) : () => {}), set: (t, k, v) => ((t[k] = v), true) })
const element = (w = 1200, h = 400) => ({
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
function frame() {
  const now = frames
  frames = []
  clock += 16
  for (const f of now) f(clock)
}

const { DataLogger, Plot, SignalSeries, StreamSeries } = await import('../dist/index.js')
const create = (opts) => {
  frames = []
  return new Plot(element(), { renderer: 'canvas2d', ...opts })
}
const wave = (n) => Float32Array.from({ length: n }, (_, i) => Math.sin(i / 5000) + ((i * 7919) % 1000) / 2000)

/** An array that counts how often its samples are read */
function counted(data) {
  const reads = { n: 0 }
  const array = new Proxy(data, {
    get(t, k) {
      if (typeof k === 'string' && k.charCodeAt(0) < 58) reads.n++
      const v = t[k]
      return typeof v === 'function' ? v.bind(t) : v
    },
  })
  return { array, reads }
}

test('signals: a frame reads and draws about as much for 2 million samples as for 200 thousand', () => {
  for (const uneven of [false, true]) {
    const cost = (n) => {
      const ys = counted(wave(n)), xs = uneven ? counted(Float64Array.from({ length: n }, (_, i) => i + (i % 3) / 4)) : null
      const p = create()
      const s = p.add(new SignalSeries({ ys: ys.array, xs: xs?.array }))
      p.autoScale()
      frame()
      let reads = 0, drawn = 0
      // everything, then zoomed in step by step; Y is fitted again in every frame
      for (let width = n; width > 100; width /= 4) {
        p.setXLimits(n * 0.3, n * 0.3 + width)
        ys.reads.n = 0
        if (xs) xs.reads.n = 0
        frame()
        reads = Math.max(reads, ys.reads.n + (xs?.reads.n ?? 0))
        drawn = Math.max(drawn, s.lastDrawnPoints)
      }
      assert.ok(reads > 0 && drawn > 0)
      return { reads, drawn }
    }
    const small = cost(200_000), large = cost(2_000_000)
    assert.ok(large.reads < small.reads * 1.5, `${large.reads} reads instead of ${small.reads}`)
    assert.ok(large.reads < 50_000, `${large.reads} reads in one frame`)
    assert.ok(large.drawn < 10_000, `${large.drawn} points drawn`)
  }
})

/** Median time of a frame in ms */
function median(times) {
  return times.sort((a, b) => a - b)[times.length >> 1]
}

test('streams: 5 channels of 3 million samples with 200,000 new ones per second and channel', () => {
  const p = create({ followWindow: 5 })
  const n = 3_000_000, perFrame = 3200
  const channels = Array.from({ length: 5 }, () => p.add(new StreamSeries({ capacity: n, sampleRate: 200_000 })))
  const data = wave(n)
  for (const c of channels) c.push(data)
  frame()
  const times = []
  for (let i = 0; i < 60; i++) {
    const t = performance.now()
    for (const c of channels) c.push(data.subarray(i * perFrame, (i + 1) * perFrame))
    frame()
    times.push(performance.now() - t)
  }
  assert.ok(p.xMax > 15, 'follows the newest sample')
  for (const c of channels) assert.ok(c.count === n && c.lastDrawnPoints > 0 && c.lastDrawnPoints < 10_000)
  // about 1 ms on a desktop computer; reading all samples would take far longer than this
  assert.ok(median(times) < 16, `${median(times).toFixed(1)} ms per frame`)
})

test('logger: adding to 2 million samples does not go through the old ones again', () => {
  const p = create()
  const log = p.add(new DataLogger())
  const n = 2_000_000, data = wave(n), xs = Float64Array.from({ length: n + 60_000 }, (_, i) => i)
  log.push(data, xs.subarray(0, n))
  frame()
  const times = []
  for (let i = 0; i < 60; i++) {
    const from = n + i * 1000
    const t = performance.now()
    log.push(data.subarray(0, 1000), xs.subarray(from, from + 1000))
    frame()
    times.push(performance.now() - t)
  }
  assert.equal(log.count, n + 60_000)
  assert.ok(log.lastDrawnPoints < 10_000)
  assert.ok(median(times) < 16, `${median(times).toFixed(1)} ms per frame`)
})
