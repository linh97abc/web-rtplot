import assert from 'node:assert/strict'
import test from 'node:test'

// no canvas: widths come from the fallback, 0.6 × the font size per character
globalThis.document ??= { createElement: () => ({ getContext: () => null }), fonts: null }
const { boxCorner } = await import('../dist/text/TextLayer.js')

const base = { text: 'abc', font: '11px x', lineHeight: 1, padding: 2, borderWidth: 1, h: 'left', v: 'top', x: 100.3, y: 50.7 }
const W = 3 * 11 * 0.6 + 6, H = 11 + 6

/** Exact corner, for rotation by cos/sin */
function corner(c, dpr, cos, sin) {
  const ox = -{ left: 0, center: 0.5, right: 1 }[c.h] * W * dpr, oy = -{ top: 0, middle: 0.5, bottom: 1 }[c.v] * H * dpr
  return [c.x + ox * cos - oy * sin, c.y + ox * sin + oy * cos]
}

test('boxCorner: whole device pixels, at most half a pixel from the exact place', () => {
  for (const dpr of [1, 1.25, 2]) {
    for (const [rotation, cos, sin] of [[0, 1, 0], [90, 0, 1], [-90, 0, -1], [180, -1, 0]]) {
      for (const h of ['left', 'center', 'right']) for (const v of ['top', 'middle', 'bottom']) {
        const c = { ...base, rotation, h, v }
        const [x, y] = boxCorner(c, dpr), [ex, ey] = corner(c, dpr, cos, sin)
        assert.ok(Number.isInteger(x) && Number.isInteger(y))
        assert.ok(Math.abs(x - ex) <= 0.5 + 1e-9 && Math.abs(y - ey) <= 0.5 + 1e-9)
      }
    }
  }
})

test('boxCorner: slanted text is placed exactly', () => {
  const c = { ...base, rotation: 30, h: 'center', v: 'bottom' }
  const [x, y] = boxCorner(c, 1), [ex, ey] = corner(c, 1, Math.cos(Math.PI / 6), 0.5)
  assert.ok(Math.abs(x - ex) < 1e-9 && Math.abs(y - ey) < 1e-9)
})
