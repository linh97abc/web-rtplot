import { LinearTicks, SignalSeries, type TickNotation } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Large and close numbers'
export const category = 'Axes'
export const order = 120
export const description =
  'Long numbers are shortened with a multiplier or an offset at the end of the axis; the coordinates at the mouse stay complete.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateColumns: '1fr 1fr', gridTemplateRows: '1fr 1fr' })
  const add = (title: string, x0: number, x1: number, y0: number, y1: number, notation?: TickNotation) => {
    const n = 500, ys = new Float64Array(n)
    for (let i = 0; i < n; i++) ys[i] = y0 + (y1 - y0) * (0.5 + 0.5 * Math.sin(i / 30) * Math.cos(i / 170))
    const plot = ctx.createPlot(host.appendChild(document.createElement('div')), {
      title,
      xAxis: { ticks: new LinearTicks({ notation }) },
      yAxis: { ticks: new LinearTicks({ notation }) },
    })
    plot.add(new SignalSeries({ color: '#1f77b4', ys, sampleRate: (n - 1) / (x1 - x0), xOffset: x0 }))
  }
  add('Unix seconds on x, millions on y', 1766230100, 1766230160, 1.2e6, 4.8e6)
  add('Tiny values, and values close to each other', 0, 3e-7, 1.0000001, 1.0000004)
  add("notation: 'plain'", 1766230100, 1766230160, 1.2e6, 4.8e6, 'plain')
  add("notation: 'scientific'", 0, 5e7, 1.2e6, 4.8e6, 'scientific')
}
