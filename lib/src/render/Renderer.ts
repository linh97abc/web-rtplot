import type { MarkerGeometry } from './markers.js'
import type { Raster } from './Raster.js'

/** One color for everything (CSS), or one per item as RGBA bytes (4 per item, not premultiplied) */
export type ItemColor = string | Uint8Array | Uint8ClampedArray

/** Lengths of dash, gap, dash, gap... in pixels */
export type Dash = readonly number[]

/**
 * Drawing abstraction. All coordinates are device pixels, with the origin at the top-left of the canvas.
 * WebGLRenderer is the default, Canvas2DRenderer the fallback.
 * Text is not drawn here but passed to a TextSurface (on screen: HTML elements), so all backends look the same.
 * Arrays passed in are reused by the caller, so a renderer must copy what it wants to keep.
 * One call with one semi-transparent color paints every pixel at most once, also where its shapes overlap
 * (joints of a line, crossing lines). With one color per item, overlapping items add up.
 */
export interface Renderer {
  /** 'webgl', 'canvas2d', or another name for export backends */
  readonly kind: string
  /** Called when the canvas size changes */
  resize(width: number, height: number): void
  /** Start a frame: clear everything to the background color */
  begin(background: string): void
  fillRect(x: number, y: number, w: number, h: number, color: string): void
  /**
   * Separate line segments, array [x0, y0, x1, y1, ...], `count` = number of segments.
   * Used for the grid, tick marks and frame.
   */
  segments(data: Float32Array, count: number, color: string, width: number, dash?: Dash): void
  /** Polyline [x0, y0, x1, y1, ...], `count` = number of points. NaN in y → break the line. */
  polyline(data: Float32Array, count: number, color: string, width: number, dash?: Dash): void
  /** Multiple rectangles [x, y, w, h, ...] with w, h ≥ 0, `count` = number of rectangles. */
  rects(data: Float32Array, count: number, color: ItemColor): void
  /** Round dots at the points [x, y, ...]; `radius` is one number or one per dot */
  dots(data: Float32Array, count: number, color: ItemColor, radius: number | ArrayLike<number>): void
  /**
   * Filled polygon [x, y, ...], `count` = number of corners; closed automatically, may be concave.
   * The outline must not cross itself, and there are no holes. For areas under long lines use strip().
   */
  polygon(data: Float32Array, count: number, color: string): void
  /**
   * Filled area between two lines, [xa, ya, xb, yb, ...]: `count` pairs of points, one on each line.
   * The lines may cross. NaN in a pair → gap.
   */
  strip(data: Float32Array, count: number, color: string): void
  /** Bitmap stretched over a rectangle; negative w or h mirrors it. `smooth` = interpolate between pixels. */
  image(img: Raster, x: number, y: number, w: number, h: number, smooth: boolean, opacity?: number): void
  /**
   * Optional: many markers of one shape at once; use drawMarkers(), which falls back to the methods above
   * if this one is missing or returns false. `size` = diameter. Overlapping markers always add up.
   */
  markers?(data: Float32Array, count: number, shape: MarkerGeometry, color: ItemColor, size: number | ArrayLike<number>, lineWidth: number): boolean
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

/** Colors that stay as they are, like oklch(), lab() and color(): paint a pixel and look at it */
function paintedColor(ctx: CanvasRenderingContext2D, css: string): [number, number, number, number] {
  // a pixel stores the color multiplied by its opacity, which leaves few steps: paint it opaque if possible
  const alpha = css.match(/\s*\/\s*([\d.e+-]+)(%?)\s*\)$/)
  if (alpha) ctx.fillStyle = css.slice(0, alpha.index) + ')'
  ctx.clearRect(0, 0, 1, 1)
  ctx.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
  return [r / 255, g / 255, b / 255, alpha ? Math.max(0, Math.min(1, +alpha[1] / (alpha[2] ? 100 : 1))) : a / 255]
}

export function parseColor(css: string): [number, number, number, number] {
  const hit = colorCache.get(css)
  if (hit) return hit
  let rgba: [number, number, number, number] = [0, 0, 0, 1]
  // let the browser normalize most formats (color names, hsl, rgb...) to #rrggbb or rgba(...)
  if (!colorCtx) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    colorCtx = canvas.getContext('2d', { willReadFrequently: true })
  }
  if (colorCtx) {
    colorCtx.fillStyle = '#000'
    colorCtx.fillStyle = css
    const n = String(colorCtx.fillStyle)
    if (n[0] === '#') {
      rgba = [parseInt(n.slice(1, 3), 16) / 255, parseInt(n.slice(3, 5), 16) / 255, parseInt(n.slice(5, 7), 16) / 255, 1]
    } else if (n.startsWith('rgb')) {
      const m = n.match(/[\d.]+/g)
      if (m) rgba = [+m[0] / 255, +m[1] / 255, +m[2] / 255, m[3] !== undefined ? +m[3] : 1]
    } else if (n.includes('(')) {
      rgba = paintedColor(colorCtx, n)
    }
  }
  colorCache.set(css, rgba)
  return rgba
}
