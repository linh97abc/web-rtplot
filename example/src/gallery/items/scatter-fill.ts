import { HorizontalLine, Legend, Scatter } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Filled area'
export const category = 'Scatter'
export const order = 202
export const description = 'Fill the area between a line and a value, with one color or with different colors above and below it.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  host.style.cssText += 'display:grid;grid-template-rows:1fr 1fr'
  const rows = [0, 1].map(() => host.appendChild(document.createElement('div')))
  const xs = Array.from({ length: 101 }, (_, i) => i / 5)

  const p1 = ctx.createPlot(rows[0], { title: 'Above and below a limit' })
  p1.add(new Scatter({
    name: 'Temperature', xs, ys: xs.map((x) => 20 + 6 * Math.sin(x / 2) + 2 * Math.sin(x * 2)), marker: 'none', color: '#7f7f7f',
    fillTo: 21, fillAbove: 'rgba(214,39,40,0.35)', fillBelow: 'rgba(31,119,180,0.35)',
  }))
  p1.add(new HorizontalLine({ y: 21, color: '#7f7f7f', linePattern: 'dotted', label: 'limit', labelPosition: 'end' }))
  p1.add(new Legend())

  const p2 = ctx.createPlot(rows[1], { title: 'Filled to 0' })
  p2.add(new Scatter({ name: 'Smooth', xs: xs.filter((_, i) => i % 10 === 0), ys: [2, 5, 3, 6, 4, 7, 3, 5, 6, 2, 4], connect: 'smooth', overshoot: false, fillTo: 0 }))
  p2.add(new Scatter({
    name: 'Steps with a gap', xs: xs.filter((_, i) => i % 10 === 0), ys: [1, 2, 1.5, 3, NaN, 2, 1, 2.5, 2, 1, 1.5], connect: 'step-after', fillTo: 0, marker: 'none',
  }))
  p2.add(new Legend({ alignment: 'upper-center', orientation: 'horizontal' }))
}
