import { FillY, FunctionPlot, Legend, stackedAreas } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Filled areas and functions'
export const category = 'Areas and matrices'
export const order = 460
export const description = 'Fill to a baseline with two colors, between two curves, stacked areas, and functions that stay exact at any zoom.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateColumns: '1fr 1fr', gridTemplateRows: '1fr 1fr' })
  const cell = () => host.appendChild(document.createElement('div'))
  const n = 60
  const xs = Array.from({ length: n }, (_, i) => i / 5)

  const a = ctx.createPlot(cell(), { title: 'Above and below zero' })
  a.add(new FillY({ name: 'Balance', xs, y1: xs.map((x) => Math.sin(x) * 3 + Math.sin(x * 3.7)), color: '#888888', fillColor: 'rgba(44,160,44,0.5)', fillColorBelow: 'rgba(214,39,40,0.5)' }))

  const b = ctx.createPlot(cell(), { title: 'Between two curves (100 000 points)' })
  const m = 100_000
  const mid = Float64Array.from({ length: m }, (_, i) => Math.sin(i / 9000) + i / m)
  const noise = Float64Array.from({ length: m }, () => 0.2 + Math.random() * 0.15)
  b.add(new FillY({ name: 'Range', color: '#1f77b4', sampleRate: 1000, y1: mid.map((v, i) => v + noise[i]), y2: mid.map((v, i) => v - noise[i]) }))
  b.add(new Legend())

  const c = ctx.createPlot(cell(), { title: 'Stacked' })
  for (const f of stackedAreas(xs, [
    { name: 'Coal', color: '#7f7f7f', ys: xs.map((x) => 5 + Math.sin(x / 2)) },
    { name: 'Wind', color: '#17becf', ys: xs.map((x) => 3 + 2 * Math.sin(x)) },
    { name: 'Solar', color: '#ff7f0e', ys: xs.map((x) => Math.max(0, 4 * Math.sin(x / 1.9))) },
  ])) c.add(f)
  c.add(new Legend({ alignment: 'upper-left' }))

  const d = ctx.createPlot(cell(), { title: 'Functions' })
  d.add(new FunctionPlot({ name: 'sin(1/x)', color: '#d62728', fn: (x) => Math.sin(1 / x) }))
  d.add(new FunctionPlot({ name: 'x² − 1', color: '#1f77b4', fn: (x) => x * x - 1, linePattern: 'dashed' }))
  d.add(new FillY({ name: 'Area', color: '#9467bd', x: [-0.5, 0.5], y1: (x) => Math.cos(x * 3), y2: (x) => x * x - 1, lineWidth: 0 }))
  d.setXLimits(-1.5, 1.5)
  d.add(new Legend({ alignment: 'lower-right' }))
}
