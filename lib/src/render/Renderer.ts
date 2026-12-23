/**
 * Drawing abstraction. All coordinates are device pixels, with the origin at the top-left of the canvas.
 * There are 2 implementations: WebGLRenderer (default) and Canvas2DRenderer (fallback / comparison).
 * Text is not drawn here but with HTML elements (see TextLayer), so both backends look the same.
 */
export interface Renderer {
  readonly kind: 'webgl' | 'canvas2d'
  /** Called when the canvas size changes */
  resize(width: number, height: number): void
  /** Start a frame: clear everything to the background color */
  begin(background: string): void
  fillRect(x: number, y: number, w: number, h: number, color: string): void
  /**
   * Separate line segments, array [x0, y0, x1, y1, ...], `count` = number of segments.
   * Used for the grid, tick marks and frame.
   */
  segments(data: Float32Array, count: number, color: string, width: number): void
  /** Polyline [x0, y0, x1, y1, ...], `count` = number of points. NaN in y → break the line. */
  polyline(data: Float32Array, count: number, color: string, width: number): void
  /** Multiple rectangles [x, y, w, h, ...], `count` = number of rectangles. */
  rects(data: Float32Array, count: number, color: string): void
  /** Round dots at the points [x, y, ...] */
  dots(data: Float32Array, count: number, color: string, radius: number): void
  /** Limit the drawing area (null = no limit) */
  clip(rect: { x: number; y: number; w: number; h: number } | null): void
  /** End the frame */
  end(): void
  destroy(): void
}

/** Growable Float32 array, reused between frames to avoid allocations */
export class FloatBuffer {
  data: Float32Array
  length = 0

  constructor(initial = 4096) {
    this.data = new Float32Array(initial)
  }

  reset() {
    this.length = 0
  }

  /** Make sure there is room for `n` more numbers */
  reserve(n: number) {
    if (this.length + n <= this.data.length) return
    let cap = this.data.length * 2
    while (cap < this.length + n) cap *= 2
    const d = new Float32Array(cap)
    d.set(this.data.subarray(0, this.length))
    this.data = d
  }

  push2(a: number, b: number) {
    if (this.length + 2 > this.data.length) this.reserve(2)
    const d = this.data, i = this.length
    d[i] = a
    d[i + 1] = b
    this.length = i + 2
  }

  push4(a: number, b: number, c: number, e: number) {
    if (this.length + 4 > this.data.length) this.reserve(4)
    const d = this.data, i = this.length
    d[i] = a
    d[i + 1] = b
    d[i + 2] = c
    d[i + 3] = e
    this.length = i + 4
  }
}

// ---- CSS color → RGBA (0..1), cached ----
const colorCache = new Map<string, [number, number, number, number]>()
let colorCtx: CanvasRenderingContext2D | null = null

export function parseColor(css: string): [number, number, number, number] {
  const hit = colorCache.get(css)
  if (hit) return hit
  let rgba: [number, number, number, number] = [0, 0, 0, 1]
  // let the browser normalize every format (color names, hsl, rgb...) to #rrggbb or rgba(...)
  if (!colorCtx) colorCtx = document.createElement('canvas').getContext('2d')
  if (colorCtx) {
    colorCtx.fillStyle = '#000'
    colorCtx.fillStyle = css
    const n = String(colorCtx.fillStyle)
    if (n[0] === '#') {
      rgba = [parseInt(n.slice(1, 3), 16) / 255, parseInt(n.slice(3, 5), 16) / 255, parseInt(n.slice(5, 7), 16) / 255, 1]
    } else {
      const m = n.match(/[\d.]+/g)
      if (m) rgba = [+m[0] / 255, +m[1] / 255, +m[2] / 255, m[3] !== undefined ? +m[3] : 1]
    }
  }
  colorCache.set(css, rgba)
  return rgba
}
