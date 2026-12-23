import { Histogram, HistogramPlot, type HistogramMode } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Live histogram'
export const category = 'Statistics'
export const order = 411
export const description = 'Values are added all the time; new bins appear at both ends when needed. Drag or zoom to stop auto-scaling, double-click to resume.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  const histogram = Histogram.withBinSize(0.25)
  const plot = ctx.createPlot(host, { title: 'Live histogram', xLabel: 'Value' })
  const bars = plot.add(new HistogramPlot({ histogram, color: '#17becf' }))

  const mode = document.createElement('select')
  for (const m of ['count', 'probability', 'density', 'cumulative', 'cumulativeProbability']) mode.add(new Option(m))
  mode.onchange = () => {
    bars.mode = mode.value as HistogramMode
    bars.update()
  }
  const clear = document.createElement('button')
  clear.textContent = 'Clear'
  clear.onclick = () => histogram.clear()
  const status = document.createElement('span')
  status.className = 'muted'
  ctx.toolbar.append(mode, clear, status)

  const chunk = new Float64Array(200)
  const timer = setInterval(() => {
    for (let i = 0; i < chunk.length; i++) {
      let sum = 0
      for (let k = 0; k < 6; k++) sum += Math.random() - 0.5
      chunk[i] = Math.random() < 0.3 ? 4 + sum : sum * 2
    }
    histogram.add(chunk)
    status.textContent = `${histogram.total.toLocaleString('en-US')} values in ${histogram.binCount} bins`
  }, 50)
  return () => clearInterval(timer)
}
