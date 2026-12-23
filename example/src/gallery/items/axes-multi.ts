import { LinearTicks, LinkGroup, SignalSeries } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Many axes, linked axes'
export const category = 'Axes'
export const order = 160
export const description =
  'Several axes on every side. The green right axis of the upper plot is linked with the Y axis of the lower one, and so are the X axes: zoom them with the wheel.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateRows: '3fr 2fr' })
  const n = 1000, rate = 100
  const wave = (scale: number, f: number) => Float32Array.from({ length: n }, (_, i) => scale * Math.sin((i / rate) * f))
  const upper = ctx.createPlot(host.appendChild(document.createElement('div')), { title: 'Seven axes', xLabel: 'Time (s)', yLabel: 'Voltage (V)', yAxis: { color: '#1f77b4' } })
  const left2 = upper.addAxis({ edge: 'left', label: 'Current (mA)', color: '#ff7f0e' })
  const right1 = upper.addAxis({ edge: 'right', label: 'Pressure (Pa)', color: '#2ca02c' })
  const right2 = upper.addAxis({ edge: 'right', label: 'Flow (l/min)', color: '#d62728' })
  const right3 = upper.addAxis({ edge: 'right', color: '#9467bd', ticks: new LinearTicks({ notation: 'multiplier' }) })
  const above = upper.addAxis({ edge: 'top', label: 'Position (mm)', color: '#8c564b' })
  const above2 = upper.addAxis({ edge: 'top', label: 'Angle (°)' })
  upper.add(new SignalSeries({ name: 'Voltage', color: '#1f77b4', ys: wave(5, 2), sampleRate: rate }))
  upper.add(new SignalSeries({ name: 'Current', color: '#ff7f0e', ys: wave(120, 1.5), sampleRate: rate, yAxis: left2 }))
  upper.add(new SignalSeries({ name: 'Pressure', color: '#2ca02c', ys: wave(101325, 1), sampleRate: rate, yAxis: right1 }))
  upper.add(new SignalSeries({ name: 'Flow', color: '#d62728', ys: wave(0.02, 3), sampleRate: rate, yAxis: right2 }))
  upper.add(new SignalSeries({ name: 'Count', color: '#9467bd', ys: wave(4e8, 0.7), sampleRate: rate, yAxis: right3 }))
  above.setLimits(0, 250)
  above2.setLimits(-180, 180)

  const lower = ctx.createPlot(host.appendChild(document.createElement('div')), { title: 'Pressure', xLabel: 'Time (s)', yAxis: { color: '#2ca02c' } })
  lower.add(new SignalSeries({ name: 'Pressure', color: '#2ca02c', ys: wave(101325, 1), sampleRate: rate }))

  const link = new LinkGroup()
  link.add(upper, { x: true, y: right1 })
  link.add(lower, { x: true, y: true })
  return () => link.clear()
}
