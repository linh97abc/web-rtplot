import { LogTicks, SignalSeries, type LogTicksOptions } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Log scale ticks'
export const category = 'Axes'
export const order = 130
export const description = 'Ticks on logarithmic axes: other bases, labels between the powers, and useful ticks when less than one decade is in view (zoom in).'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateColumns: '1fr 1fr', gridTemplateRows: '1fr 1fr' })
  const add = (title: string, from: number, to: number, x: LogTicksOptions, y: LogTicksOptions) => {
    const n = 400
    const xs = Float64Array.from({ length: n }, (_, i) => from * (to / from) ** (i / (n - 1)))
    const plot = ctx.createPlot(host.appendChild(document.createElement('div')), {
      title,
      xAxis: { scale: 'log10', ticks: new LogTicks(x), grid: { minor: true } },
      yAxis: { scale: 'log10', ticks: new LogTicks(y), grid: { minor: true } },
    })
    plot.add(new SignalSeries({ color: '#d62728', xs, ys: xs.map((v) => v ** 1.5 * (1 + 0.3 * Math.sin(Math.log(v) * 6))) }))
  }
  add('Powers as 10ⁿ', 1e-3, 1e6, { powers: true }, { powers: true })
  add('Base 2', 1, 4096, { base: 2 }, { base: 2, format: (v) => (v >= 1024 ? v / 1024 + ' KiB' : v + ' B') })
  add('Minor ticks labeled where they fit', 1, 1000, { minorLabels: true }, { minorLabels: true })
  add('Less than one decade', 20, 90, {}, {})
}
