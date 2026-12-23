import { BarPlot, CategoryTicks } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Bar chart'
export const category = 'Statistics'
export const order = 400
export const description =
  'Value labels, category names, error bars, hatching, one color per bar, and a log axis. Bars stand on the axis when auto-scaled (double-click).'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', grid: '1fr 1fr / 1fr 1fr' })
  const cell = () => host.appendChild(document.createElement('div'))
  const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']

  const a = ctx.createPlot(cell(), { title: 'Labels on top', yLabel: 'Orders' })
  a.xAxis.ticks = new CategoryTicks(names)
  a.add(new BarPlot({ name: 'Orders', values: [12, 19, 7, 15, 22], color: '#1f77b4', labels: true }))

  const b = ctx.createPlot(cell(), { title: 'Error bars, formatted labels inside' })
  b.xAxis.ticks = new CategoryTicks(names)
  b.add(new BarPlot({
    values: [4.2, 5.1, 3.7, 6.3, 5.8], errors: { low: 0.4, high: [0.6, 0.3, 0.8, 0.5, 0.7] },
    color: '#2ca02c', labels: (v) => `${v.toFixed(1)} V`, labelPosition: 'center',
  }))

  const c = ctx.createPlot(cell(), { title: 'Color per bar, border, hatch, values of both signs' })
  c.add(new BarPlot({
    values: [3, -2, 5, -4, 1.5], colors: ['#1f77b4', '#d62728'], borderColor: ctx.dark ? '#ddd' : '#222',
    hatch: 'diagonal', labels: true,
  }))

  const d = ctx.createPlot(cell(), { title: 'Log axis', yAxis: { scale: 'log10' } })
  d.add(new BarPlot({ values: [2, 35, 410, 5200, 61000], color: '#9467bd', labels: true, hatch: 'cross' }))
}
