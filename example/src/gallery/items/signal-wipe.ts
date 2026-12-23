import { StreamSeries } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Streaming: wipe and scroll'
export const category = 'Signals'
export const order = 540
export const description =
  'The same stream twice. Top: like an ECG monitor, new samples overwrite the old ones from left to right. Bottom: the window scrolls with the data.'

/** One heartbeat, phase 0..1 */
function beat(p: number) {
  const bump = (center: number, width: number, height: number) => height * Math.exp(-(((p - center) / width) ** 2))
  return bump(0.2, 0.03, 0.15) + bump(0.29, 0.008, -0.12) + bump(0.31, 0.01, 1.2) + bump(0.335, 0.01, -0.3) + bump(0.55, 0.05, 0.3)
}

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateRows: '1fr 1fr' })
  const cell = () => host.appendChild(document.createElement('div'))
  const rate = 1000, window_ = 5
  const wipe = ctx.createPlot(cell(), { title: 'Wipe', yLabel: 'mV' })
    .add(new StreamSeries({ name: 'ECG', color: '#2ca02c', capacity: rate * 20, sampleRate: rate, lineWidth: 1.5 }))
  const scroll = ctx.createPlot(cell(), { title: 'Scroll', yLabel: 'mV', xLabel: 'Time (s)' })
    .add(new StreamSeries({ name: 'ECG', color: '#2ca02c', capacity: rate * 20, sampleRate: rate, lineWidth: 1.5 }))
  wipe.viewWipe(window_, { gap: 0.04 })
  scroll.viewScroll(window_)

  let produced = 0
  const start = performance.now() - 8000 // begin with some history
  const produce = () => {
    const end = Math.floor(((performance.now() - start) / 1000) * rate)
    const ys = new Float32Array(end - produced)
    for (let i = 0; i < ys.length; i++) ys[i] = beat((((produced + i) / rate) * 1.2) % 1) + (Math.random() - 0.5) * 0.04
    produced = end
    wipe.push(ys)
    scroll.push(ys)
  }
  produce()
  const timer = setInterval(produce, 16)
  return () => clearInterval(timer)
}
