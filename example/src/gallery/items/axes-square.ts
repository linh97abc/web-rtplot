import { BasePlottable, SquareUnits, type Range, type Renderer, type View } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Square units'
export const category = 'Axes'
export const order = 170
export const description = 'On the right, one unit is equally long on both axes, whatever the size of the window: circles stay round while zooming.'

class Circles extends BasePlottable {
  getXRange(): Range { return [-3, 3] }
  getYRange(): Range { return [-3, 3] }
  draw(r: Renderer, v: View) {
    const n = 200, d = new Float32Array(n * 2)
    for (let radius = 1; radius <= 3; radius++) {
      for (let i = 0; i < n; i++) {
        const a = (i / (n - 1)) * 2 * Math.PI
        d[i * 2] = v.xToPx(radius * Math.cos(a))
        d[i * 2 + 1] = v.yToPx(radius * Math.sin(a))
      }
      r.polyline(d, n, this.color, 2 * v.dpr)
    }
  }
}

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateColumns: '1fr 1fr' })
  for (const square of [false, true]) {
    const plot = ctx.createPlot(host.appendChild(document.createElement('div')), { title: square ? 'SquareUnits rule' : 'Default' })
    if (square) plot.rules.push(new SquareUnits())
    plot.add(new Circles({ color: '#1f77b4' }))
  }
}
