import assert from 'node:assert/strict'
import test from 'node:test'
import { Axis } from '../dist/axes/Axis.js'
import { Interaction } from '../dist/interaction/Interaction.js'
import { Plot } from '../dist/Plot.js'

// just enough of a browser for Interaction, without drawing anything
const element = () => Object.assign(new EventTarget(), {
  style: {}, remove() {}, removeAttribute() {},
  setPointerCapture() {}, hasPointerCapture: () => false, releasePointerCapture() {},
  getBoundingClientRect: () => ({ left: 0, top: 0 }),
})
globalThis.window = new EventTarget()
globalThis.document = { createElement: element }

/** A plot of 100 × 100 px with both axes from 0 to 100 */
function makePlot() {
  const limits = { min: 0, max: 100, auto: false }
  const xAxis = Object.assign(new Axis({ edge: 'bottom' }), limits), yAxis = Object.assign(new Axis({ edge: 'left' }), limits)
  const plot = Object.assign(Object.create(Plot.prototype), {
    xAxis, yAxis, axes: [xAxis, yAxis], series: [], rules: [], listeners: new Set(), renderListeners: new Set(),
    container: { appendChild() {} }, canvas: element(), theme: {}, invalidate() {},
    resizeObs: { disconnect() {} }, renderer: { destroy() {} }, textLayer: { destroy() {} },
    layout: { dpr: 1, plot: { x: 0, y: 0, w: 100, h: 100 }, slots: [], panels: new Map(), theme: {} },
  })
  plot.interaction = new Interaction(plot)
  return plot
}

/** Send a pointer event; pointer 1 is the mouse, others are fingers */
function send(plot, type, id, x, y) {
  plot.canvas.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), {
    pointerId: id, pointerType: id === 1 ? 'mouse' : 'touch', button: type === 'pointermove' ? -1 : 0, clientX: x, clientY: y,
    ctrlKey: false, shiftKey: false, altKey: false, metaKey: false,
  }))
}
const down = (p, id, x, y) => send(p, 'pointerdown', id, x, y)
const move = (p, id, x, y) => send(p, 'pointermove', id, x, y)
const up = (p, id, x, y) => send(p, 'pointerup', id, x, y)
const escape = () => window.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }))

/** Can be grabbed anywhere in the left half; notes what its handle is told */
function makeItem(log, handle = {}) {
  return {
    visible: true, layer: 'data', zIndex: 0, xAxis: null, yAxis: null, independent: 'x', getXRange: () => null, getYRange: () => null,
    hit: (px) => px > 50 ? null : { drag: (i) => log.push(['drag', Math.round(i.x)]), end: (i) => log.push(['end', Math.round(i.x)]), ...handle },
  }
}
const x = (p) => [p.xAxis.min, p.xAxis.max].map(Math.round)

test('a second finger does not move an item that is being dragged', () => {
  const plot = makePlot(), log = []
  plot.add(makeItem(log))
  down(plot, 10, 20, 50)
  move(plot, 10, 40, 50)
  down(plot, 11, 80, 80)
  move(plot, 11, 90, 90)
  up(plot, 11, 90, 90)
  send(plot, 'pointerleave', 11, 90, 90)
  assert.equal(plot.interaction.mouse.x, 40)
  move(plot, 10, 45, 50)
  up(plot, 10, 45, 50)
  assert.deepEqual(log, [['drag', 40], ['drag', 45], ['end', 45]])
  assert.deepEqual(x(plot), [0, 100])
})

test('a finger does not take over a pan with the mouse', () => {
  const plot = makePlot()
  down(plot, 1, 60, 50)
  move(plot, 1, 70, 50)
  down(plot, 10, 20, 20)
  move(plot, 10, 90, 20)
  down(plot, 11, 30, 30)
  move(plot, 11, 10, 30)
  assert.deepEqual(x(plot), [-10, 90])
  move(plot, 1, 80, 50)
  assert.deepEqual(x(plot), [-20, 80])
})

test('one, two, three fingers and back: the view never jumps', () => {
  const plot = makePlot()
  down(plot, 10, 20, 50)
  move(plot, 10, 40, 50)
  assert.deepEqual(x(plot), [-20, 80])
  down(plot, 11, 80, 50)
  down(plot, 12, 90, 90)
  move(plot, 12, 95, 95) // not one of the two that zoom
  assert.deepEqual(x(plot), [-20, 80])
  move(plot, 11, 60, 50) // half the distance
  assert.deepEqual(x(plot), [-60, 140])
  up(plot, 10, 40, 50) // the other two go on zooming from here
  assert.deepEqual(x(plot), [-60, 140])
  move(plot, 11, 60, 50)
  move(plot, 12, 95, 95)
  assert.deepEqual(x(plot), [-60, 140])
  up(plot, 12, 95, 95) // the last one pans
  move(plot, 11, 70, 50)
  assert.deepEqual(x(plot), [-80, 120])
  up(plot, 11, 70, 50)
  move(plot, 11, 90, 50)
  assert.deepEqual(x(plot), [-80, 120])
})

test('destroying the plot ends a drag where it is', () => {
  const plot = makePlot(), log = []
  plot.add(makeItem(log))
  down(plot, 1, 20, 50)
  move(plot, 1, 40, 50)
  plot.destroy()
  assert.deepEqual(log, [['drag', 40], ['end', 40]])
  escape()
  up(plot, 1, 45, 50)
  assert.equal(log.length, 2)
})

test('an item removed while it is dragged is left alone', () => {
  for (const remove of ['remove', 'clear']) {
    const plot = makePlot(), log = [], item = plot.add(makeItem(log, { cancel: () => log.push(['cancel']) }))
    let removed = 0, clicks = 0
    item.onRemove = () => removed++
    plot.on('click', () => clicks++)
    down(plot, 1, 20, 50)
    move(plot, 1, 40, 50)
    plot[remove](item)
    move(plot, 1, 45, 50)
    escape()
    up(plot, 1, 45, 50)
    assert.deepEqual(log, [['drag', 40]], remove)
    assert.equal(removed, 1)
    assert.equal(clicks, 0)
    assert.deepEqual(x(plot), [0, 100])
  }
})

test('removing another item does not stop the drag; removing it from its own callback does', () => {
  const plot = makePlot(), log = []
  const other = plot.add(makeItem(log))
  const item = plot.add(makeItem(log, { drag: (i) => (log.push(['drag', i.x]), i.x > 40 && plot.remove(item)) }))
  down(plot, 1, 20, 50)
  move(plot, 1, 30, 50)
  plot.remove(other)
  move(plot, 1, 45, 50)
  move(plot, 1, 48, 50)
  up(plot, 1, 48, 50)
  assert.deepEqual(log.map((l) => l[0]), ['drag', 'drag'])
})

test('escape puts an item back, with or without a cancel handler', () => {
  for (const own of [false, true]) {
    const plot = makePlot(), log = []
    plot.add(makeItem(log, own ? { cancel: (i) => log.push(['cancel', Math.round(i.x)]) } : {}))
    down(plot, 1, 20, 50)
    move(plot, 1, 40, 50)
    escape()
    up(plot, 1, 40, 50)
    assert.deepEqual(log, own ? [['drag', 40], ['cancel', 20]] : [['drag', 40], ['drag', 20], ['end', 20]])
  }
})
