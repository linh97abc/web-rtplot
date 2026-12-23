import { CategoryTicks, ErrorBars, LollipopPlot } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Error bars and lollipops'
export const category = 'Statistics'
export const order = 430
export const description = 'Errors in x and y with different sizes on both sides, also on log axes; lollipop charts in both directions.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', grid: '1fr 1fr / 1fr 1fr' })
  const cell = () => host.appendChild(document.createElement('div'))
  const xs = [1, 2, 3, 4, 5, 6, 7, 8]

  const a = ctx.createPlot(cell(), { title: 'Asymmetric errors in x and y' })
  a.add(new ErrorBars({
    xs, ys: xs.map((x) => Math.sin(x) * 3 + x), xErrors: 0.25, yErrors: { low: 0.4, high: xs.map((x) => 0.3 + x / 8) },
    pointSize: 4, color: '#1f77b4',
  }))

  const b = ctx.createPlot(cell(), { title: 'Log axes; the lowest error reaches below 0', xAxis: { scale: 'log10' }, yAxis: { scale: 'log10' } })
  const f = xs.map((x) => 10 ** (x / 2))
  b.add(new ErrorBars({ xs: f, ys: f.map((x) => 5000 / x), yErrors: f.map((x, i) => (i === 7 ? 1 : 1500 / x)), pointSize: 4, color: '#d62728' }))

  const c = ctx.createPlot(cell(), { title: 'Lollipop' })
  const m = Array.from({ length: 30 }, (_, i) => i)
  c.add(new LollipopPlot({ values: m.map((i) => Math.cos(i / 3) * Math.exp(-i / 15)), color: '#2ca02c' }))

  const d = ctx.createPlot(cell(), { title: 'Horizontal lollipop' })
  d.yAxis.ticks = new CategoryTicks(['Oslo', 'Lyon', 'Porto', 'Hanoi', 'Quito'])
  d.add(new LollipopPlot({ values: [709, 522, 232, 8054, 1978], horizontal: true, color: '#9467bd', pointSize: 7, lineWidth: 3 }))
}
