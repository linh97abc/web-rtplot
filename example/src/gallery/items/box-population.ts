import { BoxPlot, CategoryTicks, groupLayout, PopulationPlot } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Box and population plots'
export const category = 'Statistics'
export const order = 420
export const description = 'Boxes from quartile to quartile with whiskers and outliers, grouped or horizontal, and populations with every single value.'

function normal(n: number, mean: number, sd: number) {
  return Float64Array.from({ length: n }, () => mean + sd * Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random()))
}

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', grid: '1fr 1fr / 1fr 1fr' })
  const cell = () => host.appendChild(document.createElement('div'))
  const names = ['Day 1', 'Day 2', 'Day 3']

  const a = ctx.createPlot(cell(), { title: 'Two groups per day' })
  a.xAxis.ticks = new CategoryTicks(names)
  const g = groupLayout([0, 1, 2], 2, 0.8, 0.1)
  a.add(new BoxPlot({ name: 'Control', data: [30, 32, 31].map((m) => normal(150, m, 4)), positions: g.positionsOf(0), boxWidth: g.width, color: '#1f77b4' }))
  a.add(new BoxPlot({ name: 'Treated', data: [33, 41, 48].map((m) => normal(150, m, 5)), positions: g.positionsOf(1), boxWidth: g.width, color: '#ff7f0e' }))

  const b = ctx.createPlot(cell(), { title: 'Horizontal, mean marked, whiskers at min and max' })
  b.yAxis.ticks = new CategoryTicks(names)
  b.add(new BoxPlot({ data: [12, 15, 11].map((m) => normal(80, m, 2)), whisker: 'range', horizontal: true, showMean: true, color: '#2ca02c' }))

  const c = ctx.createPlot(cell(), { title: 'Populations: box next to the values' })
  c.xAxis.ticks = new CategoryTicks(names)
  c.add(new PopulationPlot({ data: [40, 52, 47].map((m) => normal(120, m, 6)), arrangement: 'beside', color: '#9467bd' }))

  const d = ctx.createPlot(cell(), { title: 'Populations: mean and standard deviation' })
  d.xAxis.ticks = new CategoryTicks(names)
  d.add(new PopulationPlot({ data: [40, 52, 47].map((m) => normal(60, m, 6)), summary: 'bar', color: '#d62728' }))
}
