import { SignalSeries } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Vertical signals'
export const category = 'Signals'
export const order = 510
export const description =
  'Positions run along the Y axis, here a depth that grows downwards. Zoom and pan the depth: the X axis fits the visible part. All three plots hold 500,000 samples.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)' })
  const n = 500_000
  const depth = new Float64Array(n), gamma = new Float32Array(n), density = new Float32Array(n)
  let g = 60
  for (let i = 0; i < n; i++) {
    depth[i] = i === 0 ? 0 : depth[i - 1] + Math.random() * 0.006
    g += (Math.random() - 0.5) * 0.9 - (g - 60) * 0.0002
    gamma[i] = g + (Math.random() - 0.5) * 6
    density[i] = 2.2 + 0.2 * Math.sin(depth[i] / 40) + (Math.random() - 0.5) * 0.05
  }
  const cell = () => host.appendChild(document.createElement('div'))
  const yAxis = { inverted: true, label: 'Depth (m)' }

  const a = ctx.createPlot(cell(), { title: 'Uneven steps', xLabel: 'Gamma ray (API)', yAxis })
  a.add(new SignalSeries({ name: 'Gamma', color: '#2ca02c', xs: depth, ys: gamma, vertical: true }))
  const b = ctx.createPlot(cell(), { title: 'Even steps, inverted X axis', xLabel: 'Density (g/cm³)', yAxis, xAxis: { inverted: true } })
  b.add(new SignalSeries({ name: 'Density', color: '#d62728', ys: density, sampleRate: n / 1500, vertical: true }))
  const c = ctx.createPlot(cell(), { title: 'Y axis pointing up, dashed', xLabel: 'Sine', yLabel: 'Position' })
  c.add(new SignalSeries({
    name: 'Sine', color: '#9467bd', ys: Float32Array.from({ length: n }, (_, i) => Math.sin(i / 30_000)), vertical: true, linePattern: 'dashed', lineWidth: 2,
  }))
}
