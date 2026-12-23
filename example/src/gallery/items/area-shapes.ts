import { Arc, Circle, Ellipse, ImageRect, Polygon, Raster, Rectangle, Sector, SquareUnits } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Shapes and images'
export const category = 'Areas and matrices'
export const order = 475
export const description = 'Everything is placed in data coordinates. Both axes have the same scale here (SquareUnits), so circles are round.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  const plot = ctx.createPlot(host, { title: 'Shapes' })
  plot.rules.push(new SquareUnits())
  plot.add(new Rectangle({ x: [0, 3], y: [0, 2], color: '#1f77b4' }))
  plot.add(new Rectangle({ x: [0.5, 3.5], y: [0.5, 2.5], color: '#1f77b4', fillColor: '', linePattern: 'dashed' }))
  plot.add(new Circle({ x: 6, y: 1.2, radius: 1.2, color: '#ff7f0e' }))
  plot.add(new Ellipse({ x: 9.5, y: 1.2, radiusX: 1.6, radiusY: 0.7, rotation: 30, color: '#2ca02c', lineWidth: 3 }))
  plot.add(new Polygon({ points: [[0, 4], [1.5, 7], [3, 4], [1.5, 5]], color: '#d62728' }))
  plot.add(new Sector({ x: 6, y: 5, radiusX: 1.5, startAngle: 30, sweepAngle: 300, color: '#9467bd' }))
  plot.add(new Sector({ x: 9.5, y: 5, radiusX: 1.6, innerRadius: 0.6, startAngle: 0, sweepAngle: 200, color: '#8c564b' }))
  plot.add(new Arc({ x: 9.5, y: 5, radiusX: 1.6, startAngle: 215, sweepAngle: 130, color: '#8c564b', lineWidth: 4 }))

  const c = document.createElement('canvas')
  c.width = 240
  c.height = 160
  const g = c.getContext('2d')!
  const sky = g.createLinearGradient(0, 0, 0, 160)
  sky.addColorStop(0, '#2b5fa8')
  sky.addColorStop(1, '#f7c58a')
  g.fillStyle = sky
  g.fillRect(0, 0, 240, 160)
  g.fillStyle = '#fff3c4'
  g.beginPath()
  g.arc(180, 60, 20, 0, 7)
  g.fill()
  g.fillStyle = '#23402b'
  g.beginPath()
  g.moveTo(0, 160)
  g.lineTo(70, 70)
  g.lineTo(130, 130)
  g.lineTo(170, 100)
  g.lineTo(240, 160)
  g.fill()
  plot.add(new ImageRect({ image: Raster.from(c, 240, 160), x: [12, 16.5], y: [0.5, 3.5] }))
  plot.add(new ImageRect({ image: c, x: [16.5, 12], y: [4, 7], opacity: 0.5 })) // mirrored
}
