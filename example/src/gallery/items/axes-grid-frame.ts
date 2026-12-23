import { LinearTicks, SignalSeries, type PlotOptions } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Grid, frame and title'
export const category = 'Axes'
export const order = 150
export const description = 'Grid styles, minor lines, filled bands, a grid on top of the data, frame lines per side, title options and a plot without anything around it.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gridTemplateRows: '1fr 1fr' })
  const ys = Float32Array.from({ length: 300 }, (_, i) => Math.sin(i / 20) + (i % 60) / 60)
  const add = (opts: PlotOptions, lineWidth = 2) => {
    const plot = ctx.createPlot(host.appendChild(document.createElement('div')), opts)
    plot.add(new SignalSeries({ color: '#1f77b4', ys, lineWidth }))
    return plot
  }
  const ticks = () => new LinearTicks({ minor: true })
  add({ title: 'Major and minor lines', xAxis: { ticks: ticks(), grid: { color: '#8888', minor: true } }, yAxis: { ticks: ticks(), grid: { color: '#8888', minor: { color: '#8884', dash: [2, 2] } } } })
  add({ title: 'Bands on X, dashed lines on Y', xAxis: { grid: { fill: ctx.dark ? '#ffffff10' : '#1f77b414' } }, yAxis: { grid: { color: '#d62728', width: 2, dash: [6, 4] } } })
  add({ title: 'Grid above the data, X only', xAxis: { grid: { above: true, color: '#d62728' } }, yAxis: { grid: false } }, 12)
  add({
    title: 'Title on the left', subtitle: 'with a subtitle, and only two frame lines',
    titleStyle: { align: 'left', font: '600 16px system-ui, sans-serif', color: '#1f77b4' },
    frame: { top: false, right: false },
  })
  add({ title: 'Thick frame', frame: { color: '#ff7f0e', width: 3 }, xAxis: { color: '#2ca02c' } })
  add({ frameless: true })
}
