import { Crosshair, Legend, Scatter } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Crosshair'
export const category = 'Annotations'
export const order = 211
export const description = 'Left: follows the mouse. Right: jumps to the nearest data point of any series. A fixed crosshair marks a position.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  host.style.cssText += 'display:grid;grid-template-columns:1fr 1fr'
  const cols = [0, 1].map(() => host.appendChild(document.createElement('div')))
  cols.forEach((el, k) => {
    const plot = ctx.createPlot(el, { title: k ? 'Nearest point' : 'Mouse position' })
    const xs = Array.from({ length: 40 }, (_, i) => i / 4)
    const a = plot.add(new Scatter({ name: 'sin', xs, ys: xs.map(Math.sin) }))
    const b = plot.add(new Scatter({ name: 'cos', xs, ys: xs.map(Math.cos) }))
    if (k) plot.add(new Crosshair({ followMouse: true, snapTo: [a, b], linePattern: 'dashed' }))
    else {
      plot.add(new Crosshair({ x: 2, y: 0.5, color: '#2ca02c', linePattern: 'dotted', formatY: (y) => `y ${y}` }))
      plot.add(new Crosshair({ followMouse: true, color: '#d62728' }))
    }
    plot.add(new Legend({ alignment: 'lower-left' }))
  })
}
