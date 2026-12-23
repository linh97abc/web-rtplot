import assert from 'node:assert/strict'
import test from 'node:test'
import { Axis } from '../dist/axes/Axis.js'
import { defaultBindings, findBinding, mergeBindings, splitAction } from '../dist/interaction/bindings.js'
import { nearestPoint } from '../dist/interaction/nearest.js'
import { limitBounds, limitSpan, lockLimits } from '../dist/interaction/rules.js'

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} ≈ ${b}`)
const keys = (...m) => ({ ctrlKey: m.includes('ctrl'), shiftKey: m.includes('shift'), altKey: m.includes('alt'), metaKey: m.includes('meta') })
const axis = (min, max, opts) => Object.assign(new Axis({ edge: 'bottom', ...opts }), { min, max, auto: false })
const limits = (a, min, max) => {
  near(a.min, min)
  near(a.max, max)
}

test('bindings: the trigger with the most matching modifiers wins, otherwise the plain one', () => {
  const find = (t, ...m) => findBinding(defaultBindings, t, keys(...m)).action
  assert.equal(find('left'), 'pan')
  assert.equal(find('left', 'shift'), 'pan')
  assert.equal(find('left', 'alt'), 'box')
  assert.equal(find('left', 'alt', 'shift'), 'box')
  assert.equal(find('right', 'alt'), 'zoom')
  assert.equal(find('wheel', 'alt'), 'zoomIndependent')
  assert.equal(find('wheel', 'shift'), 'zoomDependent')
  assert.equal(find('wheel', 'ctrl', 'shift'), 'zoom')
})

test('bindings: changes, null and spelling', () => {
  const b = mergeBindings(defaultBindings, { wheel: null, 'Shift + Ctrl+left': 'select' })
  assert.equal(findBinding(b, 'wheel', keys()).action, null)
  assert.equal(findBinding(b, 'wheel', keys('ctrl')).action, 'zoom')
  assert.equal(findBinding(b, 'left', keys('ctrl', 'shift')).action, 'select')
  assert.equal(findBinding(b, 'left', keys('ctrl', 'shift')).plain, false)
  assert.equal(findBinding(b, 'left', keys('ctrl')).plain, true)
  assert.equal(defaultBindings.wheel, 'zoomIndependent')
  assert.throws(() => mergeBindings(b, { lmb: 'pan' }), /lmb/)
  assert.throws(() => mergeBindings(b, { 'strg+left': 'pan' }), /strg/)
  assert.deepEqual(splitAction('panY'), { kind: 'pan', x: false, y: true })
  assert.deepEqual(splitAction('zoomIndependent'), { kind: 'zoom', x: true, y: false })
  assert.deepEqual(splitAction('zoomIndependent', true), { kind: 'zoom', x: false, y: true })
  assert.deepEqual(splitAction('zoomDependent', true), { kind: 'zoom', x: true, y: false })
  assert.deepEqual(splitAction('zoomX', true), { kind: 'zoom', x: true, y: false })
  assert.deepEqual(splitAction('box'), { kind: 'box', x: true, y: true })
})

test('limitBounds shifts the view back inside and shrinks it only when it is too large', () => {
  const a = axis(-5, 15)
  const rule = limitBounds(a, { min: 0, max: 100 })
  rule.apply()
  limits(a, 0, 20)
  Object.assign(a, { min: 90, max: 110 })
  rule.apply()
  limits(a, 80, 100)
  Object.assign(a, { min: -50, max: 300 })
  rule.apply()
  limits(a, 0, 100)
  const open = axis(-5, 15)
  limitBounds(open, { min: 0 }).apply()
  limits(open, 0, 20)
  const log = axis(0.1, 10, { scale: 'log10' })
  limitBounds(log, { min: 1, max: 1e6 }).apply()
  limits(log, 1, 100)
})

test('limitSpan stops zooming without moving the point under the mouse', () => {
  const a = axis(0, 100)
  const rule = limitSpan(a, { min: 10, max: 200 })
  rule.apply()
  // zoom in by 20 around 25: too far, ends at a span of 10 around 25
  Object.assign(a, a.zoomed(a, 25, 0.05))
  rule.apply()
  limits(a, 22.5, 32.5)
  Object.assign(a, a.zoomed(a, 25, 0.5))
  rule.apply()
  limits(a, 22.5, 32.5)
  Object.assign(a, a.zoomed(a, 25, 100))
  rule.apply()
  limits(a, 25 - 50, 25 + 150)
})

test('lockLimits', () => {
  const a = axis(1, 2)
  const rule = lockLimits(a)
  Object.assign(a, { min: 5, max: 9, auto: true })
  rule.apply()
  limits(a, 1, 2)
  assert.equal(a.auto, false)
})

test('nearestPoint: closest item within the radius, the topmost on a tie, in CSS pixels', () => {
  const item = (px, distance, o = {}) => ({ visible: true, layer: 'data', zIndex: 0, clip: true, nearest: () => ({ index: 1, x: 0, y: 0, px, py: 20, distance }), ...o })
  const plot = (...series) => ({ series, viewOf: () => null, layout: { dpr: 2, plot: { x: 0, y: 0, w: 100, h: 100 } } })
  const a = item(10, 20), b = item(12, 20), hidden = item(1, 0, { visible: false }), outside = item(300, 0)
  assert.equal(nearestPoint(plot(a, b, hidden, outside), 0, 0).item, b)
  assert.equal(nearestPoint(plot({ ...a, zIndex: 1 }, b), 0, 0).px, 5)
  assert.equal(nearestPoint(plot(a, b), 0, 0, { filter: (i) => i === a }).item, a)
  assert.equal(nearestPoint(plot(a, b), 0, 0).distance, 10)
  assert.equal(nearestPoint(plot(a, b), 0, 0, { radius: 9 }), null)
})
