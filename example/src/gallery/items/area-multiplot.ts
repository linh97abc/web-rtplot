import { FillY, Multiplot, SignalSeries } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Multiplot: shared X axis'
export const category = 'Multiplot'
export const order = 480
export const description =
  'Three plots with one X axis: they zoom and pan together, and their plot areas are lined up although the labels differ in width. Drag the line between two plots to resize them.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  const multi = new Multiplot(host, {
    rows: 3, columns: 1, rowHeights: [2, 1, 1], shareX: true, collapse: true,
    createPlot: ctx.createPlot, plot: (i) => ({ yLabel: ['Pressure (Pa)', 'Flow', 'Valve'][i], xLabel: 'Time (s)' }),
  })
  const [a, b, c] = multi.plots
  const n = 50_000
  a.add(new SignalSeries({ name: 'Pressure', color: '#1f77b4', sampleRate: 1000, ys: Float64Array.from({ length: n }, (_, i) => 101_325 + 900 * Math.sin(i / 3000) + 200 * Math.random()) }))
  // this one starts later and ends later: the shared axis covers both
  b.add(new SignalSeries({ name: 'Flow', color: '#ff7f0e', sampleRate: 1000, xOffset: 10, ys: Float64Array.from({ length: n }, (_, i) => Math.cos(i / 3000) + 0.1 * Math.random()) }))
  c.add(new FillY({ name: 'Valve', color: '#2ca02c', xs: Array.from({ length: 61 }, (_, i) => i), y1: Array.from({ length: 61 }, (_, i) => (i % 14 < 6 ? 1 : 0)) }))

  const button = ctx.toolbar.appendChild(document.createElement('button'))
  button.textContent = 'Save as PNG'
  button.onclick = () => multi.saveImage('multiplot.png', { scale: 2 })
  return () => multi.destroy()
}
