import { drawShapes, EXTENT, type MarkerGeometry } from './markers.js'
import { parseColor, type ItemColor, type Renderer } from './Renderer.js'

/**
 * Many markers on a 2D canvas. Filling a path per marker takes seconds for 100 000 of them, so they are blended
 * here into one bitmap instead: each marker is a small coverage mask, rendered once per size and position
 * within a pixel (in quarters).
 */

interface Mask {
  size: number
  coverage: Float32Array
}

const PHASES = 4
let layer = new Float32Array(0) // premultiplied RGBA, 0..1
let bitmap: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null = null
let maskRenderer: { renderer: Renderer; ctx: CanvasRenderingContext2D } | null = null

function makeMask(create: (c: HTMLCanvasElement) => Renderer, shape: MarkerGeometry, size: number, lineWidth: number, fx: number, fy: number): Mask {
  if (!maskRenderer) {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!
    maskRenderer = { renderer: create(canvas), ctx }
  }
  const { renderer, ctx } = maskRenderer
  const half = Math.ceil((size * EXTENT) / 2 + lineWidth) + 1, n = 2 * half + 1
  renderer.resize(n, n)
  renderer.begin('#000')
  drawShapes(renderer, shape, Float32Array.of(half + fx, half + fy), 0, 1, '#fff', size, lineWidth)
  const px = ctx.getImageData(0, 0, n, n).data
  const coverage = new Float32Array(n * n)
  for (let i = 0; i < coverage.length; i++) coverage[i] = px[i * 4] / 255
  return { size: n, coverage }
}

/** `create` makes a renderer for a canvas; `width` × `height` = size of the target */
export function stampMarkers(
  target: CanvasRenderingContext2D, create: (c: HTMLCanvasElement) => Renderer, width: number, height: number,
  d: Float32Array, count: number, shape: MarkerGeometry, color: ItemColor, size: number | ArrayLike<number>, lineWidth: number,
) {
  // the part of the canvas that is covered
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, largest = 0
  for (let i = 0; i < count; i++) {
    const x = d[i * 2], y = d[i * 2 + 1]
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
    const s = typeof size === 'number' ? size : size[i]
    if (s > largest) largest = s
  }
  const m = largest * EXTENT + lineWidth + 3
  x0 = Math.max(0, Math.floor(x0 - m))
  y0 = Math.max(0, Math.floor(y0 - m))
  const w = Math.min(width, Math.ceil(x1 + m)) - x0, h = Math.min(height, Math.ceil(y1 + m)) - y0
  if (!(w > 0 && h > 0)) return
  if (layer.length < w * h * 4) layer = new Float32Array(w * h * 4)
  else layer.fill(0, 0, w * h * 4)

  const masks = new Map<number, Mask>()
  let [r, g, b, a] = typeof color === 'string' ? parseColor(color) : [0, 0, 0, 0]
  for (let i = 0; i < count; i++) {
    const exact = typeof size === 'number' ? size : size[i]
    if (!(exact > 0)) continue
    const x = d[i * 2] - x0, y = d[i * 2 + 1] - y0
    const ix = Math.floor(x), iy = Math.floor(y)
    const px = Math.floor((x - ix) * PHASES), py = Math.floor((y - iy) * PHASES)
    const s = Math.round(exact * 4)
    const key = (s * PHASES + px) * PHASES + py
    let mask = masks.get(key)
    if (!mask) {
      mask = makeMask(create, shape, typeof size === 'number' ? size : s / 4, lineWidth, (px + 0.5) / PHASES, (py + 0.5) / PHASES)
      masks.set(key, mask)
    }
    if (typeof color !== 'string') {
      r = color[i * 4] / 255
      g = color[i * 4 + 1] / 255
      b = color[i * 4 + 2] / 255
      a = color[i * 4 + 3] / 255
    }
    const n = mask.size, cover = mask.coverage, left = ix - (n >> 1), top = iy - (n >> 1)
    for (let v = Math.max(0, -top); v < n && top + v < h; v++) {
      for (let u = Math.max(0, -left); u < n && left + u < w; u++) {
        const alpha = cover[v * n + u] * a
        if (alpha === 0) continue
        const k = ((top + v) * w + left + u) * 4, keep = 1 - alpha
        layer[k] = layer[k] * keep + r * alpha
        layer[k + 1] = layer[k + 1] * keep + g * alpha
        layer[k + 2] = layer[k + 2] * keep + b * alpha
        layer[k + 3] = layer[k + 3] * keep + alpha
      }
    }
  }

  const img = new ImageData(w, h), out = img.data
  for (let k = 0; k < w * h * 4; k += 4) {
    const alpha = layer[k + 3]
    if (alpha === 0) continue
    out[k] = (layer[k] / alpha) * 255
    out[k + 1] = (layer[k + 1] / alpha) * 255
    out[k + 2] = (layer[k + 2] / alpha) * 255
    out[k + 3] = alpha * 255
  }
  if (!bitmap) {
    const canvas = document.createElement('canvas')
    bitmap = { canvas, ctx: canvas.getContext('2d')! }
  }
  bitmap.canvas.width = w // also clears it
  bitmap.canvas.height = h
  bitmap.ctx.putImageData(img, 0, 0)
  target.drawImage(bitmap.canvas, x0, y0)
}
