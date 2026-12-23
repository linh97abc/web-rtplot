import { ColorBar, ContourLines, Marker } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Contour from points'
export const category = 'Areas and matrices'
export const order = 452
export const description = 'Contour lines through 400 measurements at random places, colored by level.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  const xs: number[] = [], ys: number[] = [], zs: number[] = []
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < 400; i++) {
    const x = random() * 10, y = random() * 6
    xs.push(x)
    ys.push(y)
    zs.push(20 + 8 * Math.sin(x * 0.9) * Math.cos(y * 0.8) + x * 0.5)
  }
  const plot = ctx.createPlot(host, { title: 'Temperature', xLabel: 'East (km)', yLabel: 'North (km)' })
  const lines = plot.add(new ContourLines({ xs, ys, zs, levels: 15, colormap: 'coolwarm', lineWidth: 2, labels: (v) => `${v}°` }))
  for (let i = 0; i < xs.length; i++) plot.add(new Marker({ x: xs[i], y: ys[i], size: 3, color: '#8888' }))
  plot.add(new ColorBar({ source: lines, title: '°C', edge: 'left' }))
}
