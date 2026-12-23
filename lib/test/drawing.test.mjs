import assert from 'node:assert/strict'
import test from 'node:test'
import { triangulate } from '../dist/render/triangulate.js'
import { dashPolyline } from '../dist/render/dash.js'

const area = (d, a, b, c) =>
  Math.abs((d[b * 2] - d[a * 2]) * (d[c * 2 + 1] - d[a * 2 + 1]) - (d[b * 2 + 1] - d[a * 2 + 1]) * (d[c * 2] - d[a * 2])) / 2
const total = (pts) => {
  const d = new Float32Array(pts.flat()), t = triangulate(d, pts.length)
  let s = 0
  for (let i = 0; i < t.length; i += 3) s += area(d, t[i], t[i + 1], t[i + 2])
  return s
}

test('triangulate covers exactly the area of the polygon', () => {
  assert.equal(total([[0, 0], [4, 0], [4, 4], [0, 4]]), 16)
  const L = [[0, 0], [4, 0], [4, 1], [1, 1], [1, 4], [0, 4]]
  assert.equal(total(L), 7)
  assert.equal(total([...L].reverse()), 7)
  assert.equal(total([[0, 0], [0, 0], [4, 0], [2, 1], [4, 4], [0, 4], [0, 0]]), 12)
  assert.equal(total([[0, 0], [1, 1]]), 0)
})

test('dashes continue around corners and skip what is outside the canvas', () => {
  const out = []
  const run = (pts, pattern) => {
    out.length = 0
    dashPolyline(new Float32Array(pts.flat()), pts.length, pattern, 100, 100, 0, (...s) => out.push(s))
    return out
  }
  assert.deepEqual(run([[0, 0], [10, 0]], [4, 2]), [[0, 0, 4, 0], [6, 0, 10, 0]])
  assert.deepEqual(run([[0, 0], [3, 0], [3, 5]], [4, 2]), [[0, 0, 3, 0], [3, 0, 3, 1], [3, 3, 3, 5]])
  assert.ok(run([[-1e6, 50], [1e6, 50]], [5, 5]).length <= 12)
})
