import { Marker, MARKER_SHAPES, Scatter, TextLabel } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Marker shapes'
export const category = 'Scatter'
export const order = 204
export const description = 'All shapes in several sizes, and overlapping semi-transparent ones. The large markers on the right can be dragged.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  const plot = ctx.createPlot(host, { title: 'Marker shapes', xPadding: [0.16, 0.03], yAxis: { inverted: true, visible: false, grid: false }, xAxis: { visible: false, grid: false } })
  MARKER_SHAPES.forEach((shape, i) => {
    const row = i % 12, x = Math.floor(i / 12) * 9
    plot.add(new TextLabel({ x, y: row, text: shape, h: 'right', v: 'middle', offsetX: -14 }))
    const xs = [0, 1, 2, 3], color = `hsl(${i * 15}, 65%, 45%)`
    plot.add(new Scatter({ xs: xs.map((k) => x + k), ys: xs.map(() => row), marker: shape, lineWidth: 0, sizes: [5, 9, 14, 22], color }))
    plot.add(new Scatter({ xs: [x + 4, x + 4.25, x + 4.5], ys: [row, row, row], marker: shape, lineWidth: 0, markerSize: 18, color: `hsla(${i * 15}, 65%, 45%, 0.4)` }))
  })
  for (const [k, shape] of (['circle', 'diamond', 'circle-cross'] as const).entries()) {
    plot.add(new Marker({ x: 16.5, y: 2 + k * 3.5, shape, size: 34, lineWidth: 3, draggable: true }))
  }
}
