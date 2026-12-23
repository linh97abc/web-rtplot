import { HoverTooltip, SignalSeries } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Hover, click, nearest point'
export const category = 'Interaction'
export const order = 300
export const description =
  'Move the mouse near a line to see the value of the closest sample. Click anywhere to log the coordinates on every axis.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  const n = 400
  const speed = new Float64Array(n), power = new Float64Array(n), torque = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const t = i / 40
    speed[i] = 1500 + 900 * Math.sin(t * 0.9) + 60 * Math.sin(t * 11)
    torque[i] = 180 + 70 * Math.cos(t * 1.3)
    power[i] = (speed[i] * torque[i] * 2 * Math.PI) / 60 / 1000
  }
  const plot = ctx.createPlot(host, { title: 'Test bench', xLabel: 'Time (s)', yLabel: 'Speed (rpm)', yAxis: { color: '#1f77b4' } })
  const right = plot.addAxis({ edge: 'right', label: 'Power (kW)', color: '#d62728' })
  plot.add(new SignalSeries({ name: 'Speed', color: '#1f77b4', ys: speed, sampleRate: 40, lineWidth: 2 }))
  plot.add(new SignalSeries({ name: 'Power', color: '#d62728', ys: power, sampleRate: 40, lineWidth: 2, yAxis: right }))

  const status = ctx.toolbar.appendChild(document.createElement('span'))
  status.className = 'muted'
  status.textContent = 'Click in the plot'

  // the ready-made tooltip; pass { format } for your own text
  new HoverTooltip(plot, { radius: 25 })

  plot.on('click', (e) => {
    if (e.region !== 'plot') return
    const near = e.nearest({ radius: 25 })
    status.textContent = `Clicked at ${e.x.toFixed(2)} s, ${e.y.toFixed(0)} rpm, ${e.value(right).toFixed(1)} kW` +
      (near ? `: near sample ${near.index} of ${near.item.name}` : '')
  })
}
