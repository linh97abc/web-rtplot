import { ErrorBars, KdePlot, RegressionLine, type Kernel } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Density estimate and regression'
export const category = 'Statistics'
export const order = 440
export const description = 'Kernel density estimates with a choice of kernel and bandwidth, and a straight line fitted to points, on linear and log axes.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', grid: '1fr 1fr / 1fr 1fr' })
  const cell = () => host.appendChild(document.createElement('div'))
  const values = Float64Array.from({ length: 400 }, (_, i) => (i % 3 ? 2 : 6) + (Math.random() + Math.random() + Math.random() - 1.5) * 1.6)

  const a = ctx.createPlot(cell(), { title: 'Automatic bandwidth', yLabel: 'Density' })
  const kde = a.add(new KdePlot({ values, color: '#1f77b4' }))
  const select = document.createElement('select')
  for (const k of ['gaussian', 'epanechnikov', 'uniform', 'triangular', 'quartic', 'triweight', 'cosine']) select.add(new Option(k))
  select.onchange = () => kde.setValues(values, { kernel: select.value as Kernel })
  ctx.toolbar.append('Kernel (first plot)', select)

  const b = ctx.createPlot(cell(), { title: 'Bandwidths 0.1 and 1, horizontal' })
  b.add(new KdePlot({ values, bandwidth: 0.1, horizontal: true, color: '#ff7f0e', points: 500 }))
  b.add(new KdePlot({ values, bandwidth: 1, horizontal: true, color: '#2ca02c' }))

  const xs = Float64Array.from({ length: 60 }, () => 1 + Math.random() * 99)
  const ys = xs.map((x) => 12 + 0.8 * x + (Math.random() - 0.5) * 25)
  const c = ctx.createPlot(cell())
  const d = ctx.createPlot(cell(), { title: 'The same line on log axes', xAxis: { scale: 'log10' }, yAxis: { scale: 'log10' } })
  for (const p of [c, d]) {
    p.add(new ErrorBars({ xs, ys, pointSize: 3, color: '#1f77b4' }))
    const line = p.add(new RegressionLine({ xs, ys, extend: true, color: '#d62728' }))
    if (p === c) p.title = `${line.fit.formula()}   (r² = ${line.fit.rSquared.toFixed(3)})`
  }
}
