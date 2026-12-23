import { FloatBuffer, parseColor, type ItemColor, type Renderer } from './Renderer.js'

export type MarkerShape =
  | 'circle' | 'square' | 'diamond' | 'triangle-up' | 'triangle-down' | 'triangle-left' | 'triangle-right'
  | 'open-circle' | 'open-square' | 'open-diamond'
  | 'open-triangle-up' | 'open-triangle-down' | 'open-triangle-left' | 'open-triangle-right'
  | 'cross' | 'plus' | 'asterisk' | 'hash' | 'tri-up' | 'tri-down' | 'vertical-bar' | 'horizontal-bar'
  | 'circle-dot' | 'circle-plus' | 'circle-cross'

/** What a marker shape consists of. Coordinates are multiples of the radius (half the marker size), y down. */
export interface MarkerGeometry {
  body: 'none' | 'circle' | 'square' | 'diamond' | 'triangle'
  /** Only the outline of the body */
  open: boolean
  /** Direction a triangle points to: 0 up, 1 down, 2 left, 3 right */
  turn: number
  /** Strokes [x0, y0, x1, y1], at most 4 */
  strokes: readonly (readonly [number, number, number, number])[]
  /** Filled dot in the center */
  dot: boolean
}

/** Half the side of a square, and the distance from the center to the corners of the others: about equal areas */
export const SQUARE = 0.886, DIAMOND = 1.25, TRIANGLE = 1.25
/** Radius of the center dot */
export const DOT = 0.35
/** No shape reaches further than this from its center, apart from the stroke width */
export const EXTENT = 1.25

const D = Math.SQRT1_2, S = Math.sqrt(3) / 2
const PLUS = [[-1, 0, 1, 0], [0, -1, 0, 1]] as const
const CROSS = [[-D, -D, D, D], [-D, D, D, -D]] as const

const body = (body: MarkerGeometry['body'], open = false, turn = 0): MarkerGeometry => ({ body, open, turn, strokes: [], dot: false })
const lines = (strokes: MarkerGeometry['strokes']): MarkerGeometry => ({ body: 'none', open: false, turn: 0, strokes, dot: false })

const GEOMETRY: Record<MarkerShape, MarkerGeometry> = {
  'circle': body('circle'),
  'square': body('square'),
  'diamond': body('diamond'),
  'triangle-up': body('triangle', false, 0),
  'triangle-down': body('triangle', false, 1),
  'triangle-left': body('triangle', false, 2),
  'triangle-right': body('triangle', false, 3),
  'open-circle': body('circle', true),
  'open-square': body('square', true),
  'open-diamond': body('diamond', true),
  'open-triangle-up': body('triangle', true, 0),
  'open-triangle-down': body('triangle', true, 1),
  'open-triangle-left': body('triangle', true, 2),
  'open-triangle-right': body('triangle', true, 3),
  'cross': lines(CROSS),
  'plus': lines(PLUS),
  'asterisk': lines([[0, -1, 0, 1], [-S, -0.5, S, 0.5], [-S, 0.5, S, -0.5]]),
  'hash': lines([[-0.35, -1, -0.35, 1], [0.35, -1, 0.35, 1], [-1, -0.35, 1, -0.35], [-1, 0.35, 1, 0.35]]),
  'tri-up': lines([[0, 0, 0, -1], [0, 0, -S, 0.5], [0, 0, S, 0.5]]),
  'tri-down': lines([[0, 0, 0, 1], [0, 0, -S, -0.5], [0, 0, S, -0.5]]),
  'vertical-bar': lines([[0, -1, 0, 1]]),
  'horizontal-bar': lines([[-1, 0, 1, 0]]),
  'circle-dot': { ...body('circle', true), dot: true },
  'circle-plus': { ...body('circle', true), strokes: PLUS },
  'circle-cross': { ...body('circle', true), strokes: CROSS },
}

export const MARKER_SHAPES = Object.keys(GEOMETRY) as MarkerShape[]

/** Unknown names give a circle */
export function markerGeometry(shape: string): MarkerGeometry {
  return GEOMETRY[shape as MarkerShape] ?? GEOMETRY.circle
}

/** Corners of the body for a radius of 1, or null for a circle */
export function markerCorners(g: MarkerGeometry): [number, number][] | null {
  if (g.body === 'square') return [[-SQUARE, -SQUARE], [SQUARE, -SQUARE], [SQUARE, SQUARE], [-SQUARE, SQUARE]]
  if (g.body === 'diamond') return [[-DIAMOND, 0], [0, -DIAMOND], [DIAMOND, 0], [0, DIAMOND]]
  if (g.body !== 'triangle') return null
  const T = TRIANGLE
  const up: [number, number][] = [[-T * S, T / 2], [0, -T], [T * S, T / 2]]
  return up.map(([x, y]) => (g.turn === 0 ? [x, y] : g.turn === 1 ? [x, -y] : g.turn === 2 ? [y, x] : [-y, x]))
}

const buf = new FloatBuffer(1024)
const kept = new FloatBuffer(1024)

/**
 * Draw one marker shape at many points [x, y, ...] (device pixels, without NaN).
 * `size` = diameter in device pixels, one number or one per marker (≤ 0 or NaN = not drawn); `lineWidth` applies to open shapes and strokes.
 * Where semi-transparent markers overlap they add up, so dense areas look darker.
 */
export function drawMarkers(
  r: Renderer, shape: string, data: Float32Array, count: number, color: ItemColor, size: number | ArrayLike<number>, lineWidth: number,
) {
  if (typeof size === 'number') {
    if (!(size > 0)) return
  } else {
    const sizes = size
    let n = 0
    while (n < count && sizes[n] > 0) n++
    if (n < count) {
      const keep: number[] = []
      for (let i = 0; i < count; i++) if (sizes[i] > 0) keep.push(i)
      const all = data, colors = color
      data = Float32Array.from({ length: keep.length * 2 }, (_, k) => all[keep[k >> 1] * 2 + (k & 1)])
      if (typeof colors !== 'string') color = Uint8Array.from({ length: keep.length * 4 }, (_, k) => colors[keep[k >> 2] * 4 + (k & 3)])
      size = Float32Array.from(keep, (i) => sizes[i])
      count = keep.length
    }
  }
  if (count <= 0) return
  const g = markerGeometry(shape)
  if (r.markers?.(data, count, g, color, size, lineWidth)) return
  // ---- backends without markers(): build them from the other primitives ----
  if (typeof color !== 'string') {
    drawColored(r, g, data, count, color, size, lineWidth)
    return
  }
  const [cr, cg, cb, ca] = parseColor(color)
  if (ca < 1 && count > 1) {
    const each = new Uint8Array(count * 4)
    for (let i = 0; i < count; i++) each.set([cr * 255, cg * 255, cb * 255, ca * 255], i * 4)
    drawColored(r, g, data, count, each, size, lineWidth)
    return
  }
  if (count > 2000 && typeof size === 'number') {
    count = thinOut(data, count, Math.max(0.5, size / 8))
    data = kept.data
  }
  drawShapes(r, g, data, 0, count, color, size, lineWidth)
}

/** Keep one of all points in the same `cell` × `cell` pixels (in `kept`): the others would be hidden behind it */
function thinOut(d: Float32Array, count: number, cell: number): number {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (let i = 0; i < count; i++) {
    const x = d[i * 2], y = d[i * 2 + 1]
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  const w = Math.floor((x1 - x0) / cell) + 1, h = Math.floor((y1 - y0) / cell) + 1
  const seen = w * h < 5e7 ? new Uint8Array(w * h) : null
  kept.reset()
  // the last point of a cell is drawn on top, so go backwards
  for (let i = count - 1; i >= 0; i--) {
    const x = d[i * 2], y = d[i * 2 + 1]
    if (seen) {
      const k = Math.floor((y - y0) / cell) * w + Math.floor((x - x0) / cell)
      if (seen[k]) continue
      seen[k] = 1
    }
    kept.push2(x, y)
  }
  return kept.length / 2
}

function drawColored(
  r: Renderer, g: MarkerGeometry, d: Float32Array, count: number, colors: Exclude<ItemColor, string>, size: number | ArrayLike<number>, lineWidth: number,
) {
  if (g.body === 'circle' && !g.open) {
    r.dots(d, count, colors, typeof size === 'number' ? size / 2 : Float32Array.from({ length: count }, (_, i) => size[i] / 2))
    return
  }
  if (g.body === 'square' && !g.open) {
    r.rects(squares(d, 0, count, size), count, colors)
    return
  }
  for (let i = 0; i < count; i++) {
    const k = i * 4
    drawShapes(r, g, d, i, i + 1, `rgba(${colors[k]},${colors[k + 1]},${colors[k + 2]},${colors[k + 3] / 255})`, size, lineWidth)
  }
}

function squares(d: Float32Array, a: number, b: number, size: number | ArrayLike<number>) {
  buf.reset()
  for (let i = a; i < b; i++) {
    const q = (typeof size === 'number' ? size : size[i]) / 2 * SQUARE
    buf.push4(d[i * 2] - q, d[i * 2 + 1] - q, 2 * q, 2 * q)
  }
  return buf.data
}

/** Markers a..b in one color, built from the other primitives */
export function drawShapes(r: Renderer, g: MarkerGeometry, d: Float32Array, a: number, b: number, color: string, size: number | ArrayLike<number>, lineWidth: number) {
  const radius = (i: number) => (typeof size === 'number' ? size : size[i]) / 2
  const dots = (k: number) => {
    const rr = typeof size === 'number' ? (size / 2) * k : Float32Array.from({ length: b - a }, (_, i) => radius(a + i) * k)
    r.dots(d.subarray(a * 2, b * 2), b - a, color, rr)
  }
  const corners = markerCorners(g)
  if (g.open) {
    buf.reset()
    for (let i = a; i < b; i++) {
      const cx = d[i * 2], cy = d[i * 2 + 1], q = radius(i)
      const n = corners ? corners.length : Math.max(16, Math.min(64, Math.ceil(6 * Math.sqrt(q))))
      // one step further than closed, so the first corner gets a join as well
      for (let k = 0; k <= n + 1; k++) {
        const t = ((k % n) / n) * 2 * Math.PI
        const [x, y] = corners ? corners[k % n] : [Math.cos(t), Math.sin(t)]
        buf.push2(cx + x * q, cy + y * q)
      }
      buf.push2(NaN, NaN)
    }
    r.polyline(buf.data, buf.length / 2, color, lineWidth)
  } else if (g.body === 'circle') dots(1)
  else if (g.body === 'square') r.rects(squares(d, a, b, size), b - a, color)
  else if (corners) {
    // all of them in one strip, separated by gaps: left corner → top/bottom → right corner
    const [p, q, s, t] = g.body === 'diamond' ? corners : g.turn < 2
      ? [corners[0], corners[1], corners[2], [corners[1][0], corners[0][1]]]
      : [corners[0], corners[1], corners[2], [corners[0][0], corners[1][1]]]
    buf.reset()
    for (let i = a; i < b; i++) {
      const cx = d[i * 2], cy = d[i * 2 + 1], k = radius(i)
      buf.push4(cx + p[0] * k, cy + p[1] * k, cx + p[0] * k, cy + p[1] * k)
      buf.push4(cx + q[0] * k, cy + q[1] * k, cx + t[0] * k, cy + t[1] * k)
      buf.push4(cx + s[0] * k, cy + s[1] * k, cx + s[0] * k, cy + s[1] * k)
      buf.push4(NaN, NaN, NaN, NaN)
    }
    r.strip(buf.data, buf.length / 4, color)
  }
  if (g.strokes.length > 0) {
    buf.reset()
    for (let i = a; i < b; i++) {
      const cx = d[i * 2], cy = d[i * 2 + 1], k = radius(i)
      for (const s of g.strokes) buf.push4(cx + s[0] * k, cy + s[1] * k, cx + s[2] * k, cy + s[3] * k)
    }
    r.segments(buf.data, buf.length / 4, color, lineWidth)
  }
  if (g.dot) dots(DOT)
}
