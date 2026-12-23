import { BarPlot, CategoryTicks, groupedBars, stackedBars } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Grouped, stacked and range bars'
export const category = 'Statistics'
export const order = 401
export const description = 'Several series per category, side by side or on top of each other, vertical and horizontal, and bars that do not start at 0.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', grid: '1fr 1fr / 1fr 1fr' })
  const cell = () => host.appendChild(document.createElement('div'))
  const quarters = new CategoryTicks(['Q1', 'Q2', 'Q3', 'Q4'])
  const series = [
    { name: 'Hardware', values: [20, 34, 30, 35], color: '#1f77b4' },
    { name: 'Software', values: [25, 32, 34, 20], color: '#ff7f0e' },
    { name: 'Services', values: [12, 18, 9, 22], color: '#2ca02c' },
  ]

  const a = ctx.createPlot(cell(), { title: 'Grouped' })
  a.xAxis.ticks = quarters
  for (const b of groupedBars({ series: series.map((s) => ({ ...s, labels: true })), gap: 0.05 })) a.add(b)

  const b = ctx.createPlot(cell(), { title: 'Stacked' })
  b.xAxis.ticks = quarters
  for (const s of stackedBars({ series: series.map((s) => ({ ...s, labels: true })) })) b.add(s)

  const c = ctx.createPlot(cell(), { title: 'Stacked, horizontal, both signs', yAxis: { inverted: true } })
  c.yAxis.ticks = quarters
  for (const s of stackedBars({
    horizontal: true,
    series: [
      { name: 'Income', values: [30, 42, 38, 51], color: '#2ca02c', labels: true },
      { name: 'Costs', values: [-22, -25, -31, -28], color: '#d62728', labels: true },
      { name: 'Tax', values: [-4, -8, -3, -10], color: '#ff7f0e', labels: true },
    ],
  })) c.add(s)

  const d = ctx.createPlot(cell(), { title: 'Range bars', xLabel: 'Week', yAxis: { inverted: true } })
  d.yAxis.ticks = new CategoryTicks(['Design', 'Prototype', 'Test', 'Release'])
  d.add(new BarPlot({
    horizontal: true, bases: [1, 3, 5.5, 8], values: [4, 7, 8.5, 9], barWidth: 0.5,
    colors: ['#1f77b4', '#ff7f0e', '#2ca02c', '#9467bd'], labels: (_, i) => ['Anna', 'Ben', 'Chris', 'all'][i], labelPosition: 'center',
  }))
}
