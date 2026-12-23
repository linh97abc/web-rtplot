import { Histogram, HistogramPlot, KdePlot } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Histogram'
export const category = 'Statistics'
export const order = 410
export const description = 'Counts, probability density with a smooth curve, two overlaid histograms, and cumulative probability.'

function normal(n: number, mean: number, sd: number) {
  return Float64Array.from({ length: n }, () => mean + sd * Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random()))
}

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', grid: '1fr 1fr / 1fr 1fr' })
  const cell = () => host.appendChild(document.createElement('div'))
  const men = normal(5000, 178, 7), women = normal(4000, 165, 6.5)

  const a = ctx.createPlot(cell(), { title: 'Bins of 2 cm', xLabel: 'Height (cm)', yLabel: 'Count' })
  a.add(new HistogramPlot({ histogram: Histogram.withBinSize(2, men), color: '#1f77b4' }))

  const b = ctx.createPlot(cell(), { title: '30 bins, density with curve', yLabel: 'Density' })
  b.add(new HistogramPlot({ histogram: Histogram.withBinCount(30, men), mode: 'density', color: '#1f77b4', fillOpacity: 0.5 }))
  b.add(new KdePlot({ values: men, color: '#d62728', fillOpacity: 0 }))

  const c = ctx.createPlot(cell(), { title: 'Two populations', yLabel: 'Probability' })
  c.add(new HistogramPlot({ name: 'Women', histogram: Histogram.withBinSize(1, women), mode: 'probability', style: 'steps', color: '#ff7f0e' }))
  c.add(new HistogramPlot({ name: 'Men', histogram: Histogram.withBinSize(1, men), mode: 'probability', style: 'steps', color: '#1f77b4' }))

  const d = ctx.createPlot(cell(), { title: 'Cumulative probability', xLabel: 'Height (cm)' })
  d.add(new HistogramPlot({ histogram: Histogram.withBinSize(1, men), mode: 'cumulativeProbability', color: '#2ca02c' }))
}
