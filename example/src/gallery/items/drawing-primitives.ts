import { BasePlottable, FloatBuffer, Raster, type Range, type Renderer, type View } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Custom plottable'
export const category = 'Extending'
export const order = 900
export const description =
  'A plottable written in the demo: polygons, filled areas, images, dashed lines, per-item colors and text, all in data coordinates.'

class Primitives extends BasePlottable {
  private buf = new FloatBuffer(256)
  private img = new Raster(8, 8)

  constructor() {
    super({ name: 'Primitives', color: '#1f77b4' })
    for (let i = 0; i < 64; i++) this.img.data.set([i * 4, 120, 255 - i * 4, 255], i * 4)
    this.img.data.set([255, 0, 0, 255], 0) // top-left pixel is red
  }

  getXRange(): Range { return [0, 12] }
  getYRange(): Range { return [0, 10] }

  draw(r: Renderer, v: View) {
    const b = this.buf
    const point = (x: number, y: number) => b.push2(v.xToPx(x), v.yToPx(y))

    // concave polygon: a star
    b.reset()
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * 2 * Math.PI, q = i % 2 ? 0.6 : 1.5
      point(2 + q * Math.sin(a), 8 + q * Math.cos(a))
    }
    r.polygon(b.data, 10, 'rgba(255,127,14,0.6)')
    point(2, 9.5)
    r.polyline(b.data, 11, '#ff7f0e', 1.5 * v.dpr)

    // area between two lines that cross each other
    b.reset()
    const n = 60
    for (let i = 0; i <= n; i++) {
      const x = 4.5 + (i / n) * 7
      point(x, 8 + Math.sin(x * 2))
      point(x, 8 + 0.6 * Math.cos(x * 2))
    }
    r.strip(b.data, n + 1, 'rgba(44,160,44,0.4)')

    // the same bitmap with sharp and smooth pixels
    for (const [x0, smooth] of [[0.5, false], [3.5, true]] as const) {
      const x = v.xToPx(x0), y = v.yToPx(5.5)
      r.image(this.img, x, y, v.xToPx(x0 + 2.5) - x, v.yToPx(3) - y, smooth)
      v.text(smooth ? 'smooth' : 'nearest', x, y - 3 * v.dpr, { v: 'bottom' })
    }

    // dash patterns
    for (const [i, dash] of [[8, 4], [2, 3], [12, 3, 2, 3]].entries()) {
      b.reset()
      point(6.5, 5.3 - i * 0.6)
      point(9, 5.6 - i * 0.6)
      point(11.5, 5.3 - i * 0.6)
      r.polyline(b.data, 3, this.color, 2 * v.dpr, dash.map((k) => k * v.dpr))
    }

    // one color and radius per dot, one color per bar
    b.reset()
    const colors = new Uint8Array(12 * 4), radii: number[] = []
    for (let i = 0; i < 12; i++) {
      point(1 + i * 0.9, 1.8)
      colors.set([20 * i, 100, 255 - 20 * i, 200], i * 4)
      radii.push((2 + i) * v.dpr)
    }
    r.dots(b.data, 12, colors, radii)
    b.reset()
    const base = v.yToPx(0)
    for (let i = 0; i < 12; i++) {
      const x = v.xToPx(0.8 + i * 0.9), y = v.yToPx(0.2 + (i % 4) * 0.25)
      b.push4(x, y, v.xToPx(1.2 + i * 0.9) - x, base - y)
    }
    r.rects(b.data, 12, colors)

    // text
    v.text('Several lines,\ncentered, in a box', v.xToPx(9), v.yToPx(3), {
      h: 'center', v: 'middle', background: 'rgba(255,240,200,0.9)', color: '#333', border: '#c90', padding: 5, radius: 4,
    })
    v.text('rotated 30°', v.xToPx(2), v.yToPx(8), { h: 'center', v: 'middle', rotation: 30 })
    v.text('cut off at the edge of the plot', v.xToPx(12), v.yToPx(6.3), { h: 'center' })
  }
}

export function setup(host: HTMLElement, ctx: GalleryContext) {
  const plot = ctx.createPlot(host, { title: 'Drawing primitives' })
  plot.add(new Primitives())
}
