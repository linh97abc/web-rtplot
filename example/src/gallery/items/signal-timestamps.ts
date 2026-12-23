import { DateTimeTicks, SignalSeries, StreamSeries } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Unix timestamps, Float64 values'
export const category = 'Signals'
export const order = 550
export const description =
  'x = Unix time in milliseconds. Zoom in down to microseconds: the samples stay in place. The lower plot streams values around 1,000,000,000 that differ only after the decimal point, which needs float64.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateRows: '1fr 1fr' })
  const cell = () => host.appendChild(document.createElement('div'))

  // one million samples, 10 per ms, ending now
  const n = 1_000_000, t0 = Date.now() - n / 10
  const xs = Float64Array.from({ length: n }, (_, i) => t0 + i / 10 + Math.random() * 0.05)
  const ys = Float32Array.from({ length: n }, (_, i) => Math.sin(i / 2000) + 0.3 * Math.sin(i / 3))
  const fixed = ctx.createPlot(cell(), { title: '10 kHz with timestamps', xAxis: { ticks: new DateTimeTicks() } })
  fixed.add(new SignalSeries({ name: 'Signal', color: '#1f77b4', xs, ys }))

  const live = ctx.createPlot(cell(), { title: 'Live, one timestamp per sample', xAxis: { ticks: new DateTimeTicks() } })
  const stream = live.add(new StreamSeries({ name: 'Counter', color: '#d62728', capacity: 100_000, float64: true }))
  stream.viewScroll(10_000)
  let t = Date.now() - 10_000
  const produce = () => {
    const x: number[] = [], y: number[] = []
    while (t < Date.now()) {
      t += 0.5 + Math.random() * 4
      x.push(t)
      y.push(1e9 + Math.sin(t / 700) * 0.5)
    }
    stream.push(y, x)
  }
  produce()
  const timer = setInterval(produce, 30)
  return () => clearInterval(timer)
}
