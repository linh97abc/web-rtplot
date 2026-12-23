import type { MarkerGeometry } from './markers.js'
import { rasterCanvas, type Raster } from './Raster.js'
import type { Dash, ItemColor, Renderer } from './Renderer.js'
import { stampMarkers } from './stampMarkers.js'

function itemColor(c: Exclude<ItemColor, string>, i: number): string {
  const k = i * 4
  return `rgba(${c[k]},${c[k + 1]},${c[k + 2]},${c[k + 3] / 255})`
}

/** Canvas 2D backend: the fallback when WebGL is unavailable, also used for export and to compare performance. */
export class Canvas2DRenderer implements Renderer {
  readonly kind = 'canvas2d' as const
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private clipped = false

  constructor(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) throw new Error('Canvas 2D is not available')
    this.canvas = canvas
    this.ctx = ctx
  }

  resize(width: number, height: number) {
    if (this.canvas.width !== width) this.canvas.width = width
    if (this.canvas.height !== height) this.canvas.height = height
  }

  begin(background: string) {
    const ctx = this.ctx
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = background
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height)
  }

  fillRect(x: number, y: number, w: number, h: number, color: string) {
    this.ctx.fillStyle = color
    this.ctx.fillRect(x, y, w, h)
  }

  segments(d: Float32Array, count: number, color: string, width: number, dash?: Dash) {
    const ctx = this.ctx
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.beginPath()
    for (let i = 0; i < count; i++) {
      const k = i * 4
      ctx.moveTo(d[k], d[k + 1])
      ctx.lineTo(d[k + 2], d[k + 3])
    }
    if (dash) ctx.setLineDash(dash as number[])
    ctx.stroke()
    if (dash) ctx.setLineDash([])
  }

  polyline(d: Float32Array, count: number, color: string, width: number, dash?: Dash) {
    const ctx = this.ctx
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.lineJoin = 'bevel'
    ctx.beginPath()
    let pen = false
    for (let i = 0; i < count; i++) {
      const x = d[i * 2], y = d[i * 2 + 1]
      if (y !== y) { pen = false; continue }
      if (pen) ctx.lineTo(x, y)
      else { ctx.moveTo(x, y); pen = true }
    }
    if (dash) ctx.setLineDash(dash as number[])
    ctx.stroke()
    if (dash) ctx.setLineDash([])
  }

  rects(d: Float32Array, count: number, color: ItemColor) {
    const ctx = this.ctx
    if (typeof color !== 'string') {
      for (let i = 0; i < count; i++) {
        const k = i * 4
        ctx.fillStyle = itemColor(color, i)
        ctx.fillRect(d[k], d[k + 1], d[k + 2], d[k + 3])
      }
      return
    }
    ctx.fillStyle = color
    ctx.beginPath()
    for (let i = 0; i < count; i++) {
      const k = i * 4
      ctx.rect(d[k], d[k + 1], d[k + 2], d[k + 3])
    }
    ctx.fill()
  }

  dots(d: Float32Array, count: number, color: ItemColor, radius: number | ArrayLike<number>) {
    const ctx = this.ctx
    const single = typeof color === 'string'
    if (single) {
      ctx.fillStyle = color
      ctx.beginPath()
    }
    for (let i = 0; i < count; i++) {
      const x = d[i * 2], y = d[i * 2 + 1]
      const r = typeof radius === 'number' ? radius : radius[i]
      if (x !== x || y !== y || !(r > 0)) continue // arc() throws for a negative radius
      if (!single) {
        ctx.fillStyle = itemColor(color, i)
        ctx.beginPath()
      }
      ctx.moveTo(x + r, y)
      ctx.arc(x, y, r, 0, Math.PI * 2)
      if (!single) ctx.fill()
    }
    if (single) ctx.fill()
  }

  polygon(d: Float32Array, count: number, color: string) {
    if (count < 3) return
    const ctx = this.ctx
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(d[0], d[1])
    for (let i = 1; i < count; i++) ctx.lineTo(d[i * 2], d[i * 2 + 1])
    ctx.closePath()
    ctx.fill()
  }

  strip(d: Float32Array, count: number, color: string) {
    const ctx = this.ctx
    ctx.fillStyle = color
    ctx.beginPath()
    const bad = (i: number) => {
      const s = d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2] + d[i * 4 + 3]
      return s !== s
    }
    for (let a = 0; a < count; a++) {
      if (bad(a)) continue
      let b = a
      while (b + 1 < count && !bad(b + 1)) b++
      // along the first line, then back along the second
      ctx.moveTo(d[a * 4], d[a * 4 + 1])
      for (let i = a + 1; i <= b; i++) ctx.lineTo(d[i * 4], d[i * 4 + 1])
      for (let i = b; i >= a; i--) ctx.lineTo(d[i * 4 + 2], d[i * 4 + 3])
      ctx.closePath()
      a = b
    }
    ctx.fill()
  }

  image(img: Raster, x: number, y: number, w: number, h: number, smooth: boolean, opacity = 1) {
    const ctx = this.ctx
    ctx.save()
    ctx.imageSmoothingEnabled = smooth
    ctx.globalAlpha = opacity
    ctx.translate(x, y)
    ctx.scale(w < 0 ? -1 : 1, h < 0 ? -1 : 1)
    ctx.drawImage(rasterCanvas(img), 0, 0, Math.abs(w), Math.abs(h))
    ctx.restore()
  }

  markers(d: Float32Array, count: number, shape: MarkerGeometry, color: ItemColor, size: number | ArrayLike<number>, lineWidth: number): boolean {
    if (count < 300) return false // a few are drawn as paths
    stampMarkers(this.ctx, (c) => new Canvas2DRenderer(c), this.canvas.width, this.canvas.height, d, count, shape, color, size, lineWidth)
    return true
  }

  clip(rect: { x: number; y: number; w: number; h: number } | null) {
    const ctx = this.ctx
    if (this.clipped) {
      ctx.restore()
      this.clipped = false
    }
    if (rect) {
      ctx.save()
      ctx.beginPath()
      ctx.rect(rect.x, rect.y, rect.w, rect.h)
      ctx.clip()
      this.clipped = true
    }
  }

  end() {
    this.clip(null)
  }

  destroy() {}
}
