import assert from 'node:assert/strict'
import test from 'node:test'

// just enough of a browser for parseColor and measureText
const context = {
  fillStyle: '', font: '',
  measureText: (t) => ({ width: t.length * 6, fontBoundingBoxAscent: 11, fontBoundingBoxDescent: 3 }),
}
globalThis.document = { createElement: () => ({ getContext: () => context }) }
const { SvgRenderer } = await import('../dist/export/SvgRenderer.js')

const text = (o) => ({
  text: 'a', x: 10, y: 20, color: '#000000', font: "600 12px 'My Font', sans-serif", h: 'left', v: 'top', rotation: 0,
  background: '', border: '', borderWidth: 0, padding: 0, radius: 0, lineHeight: 1, clip: false, ...o,
})
const draw = (fn, scale = 1) => {
  const r = new SvgRenderer()
  r.resize(100, 50)
  r.begin('#ffffff')
  fn(r)
  r.end()
  return r.toString(100 / scale, 50 / scale)
}

test('svg: text is escaped, with separate font attributes', () => {
  const s = draw((r) => r.text(text({ text: '<b> & "q"\u0001', rotation: 30 }), 1))
  assert.match(s, /&lt;b&gt; &amp; &quot;q&quot;<\/text>/)
  assert.match(s, /font-family="'My Font', sans-serif" font-size="12" font-weight="600"/)
  assert.match(s, /translate\(10 20\) rotate\(30\)/)
  assert.ok(!s.includes('\u0001'))
})

test('svg: lines and box of a text are placed like in CSS', () => {
  const s = draw((r) => r.text(text({ text: 'ab\nabcd', h: 'center', v: 'middle', padding: 4, border: '#ff0000', borderWidth: 1, background: '#00ff00', lineHeight: 1.5 }), 2), 2)
  // 4 × 6 + 2 × 5 wide, 2 × 18 + 2 × 5 high
  assert.match(s, /<rect x="-17" y="-23" width="34" height="46"/)
  // baseline: 5 px inset, then ascent 11 and descent 3 centered in a line of 18
  assert.match(s, /<text x="0" y="-5" .*?text-anchor="middle"/)
  assert.match(s, /<text x="0" y="13"/)
  assert.match(s, /scale\(2\)/)
  assert.match(s, /width="50" height="25" viewBox="0 0 100 50"/)
})

test('svg: gaps, transparency, per-item colors, and nothing outside the clip area', () => {
  const s = draw((r) => {
    r.clip({ x: 10, y: 10, w: 50, h: 30 })
    r.polyline(new Float32Array([0, 1, 2, 3, 4, NaN, 5, 6]), 4, 'rgba(255,0,0,0.5)', 2, [4, 2])
    r.rects(new Float32Array([0, 0, 5, 5, 20, 20, 5, 5, 30, 20, 5, 5]), 3, new Uint8Array([1, 1, 1, 255, 0, 0, 255, 255, 0, 255, 0, 255]))
    r.clip(null)
  })
  assert.match(s, /d="M0 1L2 3M5 6" fill="none" stroke="#ff0000" stroke-opacity="0.5" stroke-width="2" stroke-dasharray="4 2"/)
  assert.match(s, /d="M20 20h5v5h-5z" fill="#0000ff"/)
  assert.match(s, /d="M30 20h5v5h-5z" fill="#00ff00"/)
  assert.ok(!s.includes('#010101'))
  assert.equal(s.split('<g').length, s.split('</g>').length)
  const [, id] = s.match(/clipPath id="([^"]+)"/)
  assert.ok(s.includes(`url(#${id})`))
})
