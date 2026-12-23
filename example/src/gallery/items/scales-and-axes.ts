import { SignalSeries } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Log, inverted and right axis'
export const category = 'Axes'
export const order = 100
export const description =
  'Log X and Y on the left plot; on the right one an inverted Y axis plus a second Y axis. Drag or use the wheel over an axis to change only that axis.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateColumns: '1fr 1fr' })
  const left = host.appendChild(document.createElement('div'))
  const right = host.appendChild(document.createElement('div'))

  // frequency response of a resonant filter, plus noise
  const n = 200_000
  const f = new Float64Array(n), gain = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    f[i] = 1 + i * 0.5
    const w = f[i] / 1000
    gain[i] = (1 / Math.hypot(1 - w * w, 0.1 * w)) * (1 + 0.3 * (Math.random() - 0.5))
  }
  const bode = ctx.createPlot(left, {
    title: 'Log X, log Y (200 000 points)', xLabel: 'Frequency (Hz)', yLabel: 'Gain',
    xAxis: { scale: 'log10' }, yAxis: { scale: 'log10' },
  })
  bode.add(new SignalSeries({ name: 'Gain', color: '#1f77b4', xs: f, ys: gain }))

  const m = 2000
  const depth = new Float64Array(m), temperature = new Float64Array(m)
  for (let i = 0; i < m; i++) {
    const t = i / 100
    depth[i] = 30 * Math.sin(t / 3) ** 2
    temperature[i] = 24 - 0.4 * depth[i] + Math.sin(t * 5) * 0.3
  }
  const dive = ctx.createPlot(right, {
    title: 'Dive profile', xLabel: 'Time (min)', yLabel: 'Depth (m)',
    yAxis: { inverted: true, color: '#1f77b4' },
  })
  const tempAxis = dive.addAxis({ edge: 'right', label: 'Temperature (°C)', color: '#d62728' })
  dive.add(new SignalSeries({ name: 'Depth', color: '#1f77b4', ys: depth, sampleRate: 100 }))
  dive.add(new SignalSeries({ name: 'Temperature', color: '#d62728', ys: temperature, sampleRate: 100, yAxis: tempAxis }))
}
