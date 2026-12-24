import { Legend, Scatter, TriangularAxis } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Triangular axis'
export const category = 'Polar and special axes'
export const order = 640
export const description = 'Compositions of three parts. The tick marks point along the grid lines of their edge; values grow clockwise or counterclockwise.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gridAutoRows: '1fr' })
  const off = { visible: false, grid: false }
  // sand, silt and clay of some soil samples, in percent
  const samples = [
    { name: 'Clay soils', color: '#d62728', clay: [55, 62, 48, 70, 58], silt: [25, 20, 32, 15, 30], sand: [20, 18, 20, 15, 12] },
    { name: 'Loams', color: '#ff7f0e', clay: [18, 22, 15, 25, 20], silt: [40, 36, 45, 38, 30], sand: [42, 42, 40, 37, 50] },
    { name: 'Sands', color: '#1f77b4', clay: [4, 6, 3, 8, 5], silt: [6, 10, 4, 8, 14], sand: [90, 84, 93, 84, 81] },
  ]
  const percent = (f: number) => `${Math.round(f * 100)}`

  const colored = ctx.createPlot(host.appendChild(document.createElement('div')), { title: 'Clockwise, a color for each edge', xAxis: off, yAxis: off, frame: false })
  const a = colored.add(new TriangularAxis({
    bottom: { title: 'Sand (%)', color: '#1f77b4', gridColor: 'rgba(31,119,180,0.35)' },
    left: { title: 'Clay (%)', color: '#d62728', gridColor: 'rgba(214,39,40,0.35)' },
    right: { title: 'Silt (%)', color: '#2ca02c', gridColor: 'rgba(44,160,44,0.35)' },
    format: percent,
  }))

  const plain = ctx.createPlot(host.appendChild(document.createElement('div')), { title: 'Counterclockwise, filled', xAxis: off, yAxis: off, frame: false })
  const b = plain.add(new TriangularAxis({
    bottom: 'Sand (%)', left: 'Silt (%)', right: 'Clay (%)', clockwise: false,
    format: percent, fillColor: 'rgba(255,200,0,0.08)', gridPattern: 'dotted', gridColor: ctx.theme.axis,
  }))

  for (const { name, color, clay, silt, sand } of samples) {
    const style = { name, color, lineWidth: 0, markerSize: 9 }
    colored.add(new Scatter({ ...style, ...a.toXYArrays(sand, clay, silt) }))
    plain.add(new Scatter({ ...style, ...b.toXYArrays(sand, silt, clay) }))
  }
  for (const plot of [colored, plain]) plot.add(new Legend({ edge: 'bottom' }))
}
