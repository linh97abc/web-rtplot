import { Legend, Scatter, type ConnectStyle } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Steps and curves'
export const category = 'Scatter'
export const order = 201
export const description =
  'How points are connected. A smooth curve may swing past the points; with overshoot: false it stays between neighbors. Drag any point.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  const plot = ctx.createPlot(host, { title: 'Connect styles' })
  const values = [1, 1, 1.2, 4, 4.1, 2, 2.2, 0.8, 0.8, 3.5]
  const add = (name: string, offset: number, connect: ConnectStyle, overshoot = true) =>
    plot.add(new Scatter({
      name, connect, overshoot, xs: values.map((_, i) => i), ys: [...values], yOffset: offset, lineWidth: 2, markerSize: 7, draggable: true,
    }))
  add('straight', 20, 'straight')
  add('step-after', 16, 'step-after')
  add('step-before', 12, 'step-before')
  add('step-center', 8, 'step-center')
  add('smooth', 4, 'smooth')
  add('smooth, no overshoot', 0, 'smooth', false)
  plot.add(new Legend({ edge: 'right', title: 'Connect' }))
}
