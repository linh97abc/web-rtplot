import { ScaleBar, SignalSeries, StreamSeries, siFormat } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Scale bar instead of axes'
export const category = 'Axes'
export const order = 171
export const description =
  'Top: a stream. Bottom: 10 million samples. Zoom and pan: the bars keep a round length in s and V. Double-click to go back.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateRows: '1fr 1fr' })
  const off = { visible: false, grid: false }
  const make = (title: string, bar: ScaleBar) => {
    const plot = ctx.createPlot(host.appendChild(document.createElement('div')), { title, xAxis: off, yAxis: off, frame: false })
    plot.add(bar)
    return plot
  }
  const bars = [0, 1].map(() => new ScaleBar({ xFormat: siFormat('s'), yFormat: siFormat('V') }))

  /** Spikes on top of a slow wave, in volts */
  const sample = (t: number) => {
    const p = (t * 1.7) % 1
    return 1e-3 * (Math.sin(t * 2) * 0.2 + (p < 0.02 ? 2 * Math.sin((p / 0.02) * Math.PI * 2) : 0) + (Math.random() - 0.5) * 0.15)
  }
  const rate = 10_000
  const stream = make('Streaming, 10 kHz', bars[0]).add(new StreamSeries({ capacity: rate * 60, sampleRate: rate, color: '#2ca02c' }))
  stream.viewScroll(5)
  let produced = 0
  const start = performance.now() - 6000 // begin with some history
  const produce = () => {
    const end = Math.floor(((performance.now() - start) / 1000) * rate)
    stream.push(Float32Array.from({ length: end - produced }, (_, i) => sample((produced + i) / rate)))
    produced = end
  }
  produce()
  const timer = setInterval(produce, 16)

  const n = 10_000_000, ys = new Float32Array(n)
  for (let i = 0; i < n; i++) ys[i] = sample(i / 1e5) * (1 + 0.5 * Math.sin(i / 1e6))
  make('10 million samples', bars[1]).add(new SignalSeries({ ys, sampleRate: 1e5, color: '#1f77b4' }))

  const option = <T extends string>(label: string, names: readonly T[], value: T, fn: (bar: ScaleBar, v: T) => void) => {
    const l = ctx.toolbar.appendChild(document.createElement('label'))
    l.append(label + ' ')
    const s = l.appendChild(document.createElement('select'))
    for (const name of names) s.add(new Option(name))
    s.value = value
    s.onchange = () => {
      for (const bar of bars) {
        fn(bar, s.value as T)
        bar.update()
      }
    }
  }
  option('Corner', ['lower-right', 'lower-left', 'upper-left', 'upper-right'], 'lower-right', (bar, v) => (bar.alignment = v))
  option('Bars', ['both', 'time', 'voltage'], 'both', (bar, v) => Object.assign(bar, { x: v !== 'voltage', y: v !== 'time' }))
  option('Length', ['automatic', '1 s, 1 mV'], 'automatic', (bar, v) => Object.assign(bar, v === 'automatic' ? { x: true, y: true } : { x: 1, y: 1e-3 }))
  return () => clearInterval(timer)
}
