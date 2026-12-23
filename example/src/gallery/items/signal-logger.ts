import { DataLogger } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Data logger'
export const category = 'Signals'
export const order = 530
export const description =
  'Growing data with a time for every sample, arriving at irregular intervals. Nothing is dropped. Switch how the X axis follows; panning pauses it, double-click resumes.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  const plot = ctx.createPlot(host, { title: 'DataLogger', xLabel: 'Time (s)' })
  const a = plot.add(new DataLogger({ name: 'Irregular samples', color: '#1f77b4' }))
  const b = plot.add(new DataLogger({ name: 'Slow sensor', color: '#d62728', lineWidth: 2, markerShape: 'square', markerSize: 6 }))

  let t = 0, y = 0, next = 0
  /** Simulate up to time `end`: bursts of samples with pauses between them */
  const produce = (end: number) => {
    const xs: number[] = [], ys: number[] = []
    while (t < end) {
      t += Math.random() < 0.002 ? 0.5 * Math.random() : 0.001 * Math.random()
      y += (Math.random() - 0.5) * 0.1 - y * 0.0005
      xs.push(t)
      ys.push(y)
    }
    a.push(ys, xs)
    for (; next < t; next += 1) b.push(3 + Math.sin(next / 5), next)
  }
  produce(20)

  const info = document.createElement('span')
  const select = document.createElement('select')
  const modes: Record<string, () => void> = {
    'Full: show everything': () => a.viewFull(),
    'Jump: 10 s window': () => a.viewJump(10),
    'Slide: 10 s window': () => a.viewSlide(10),
  }
  for (const name of Object.keys(modes)) select.add(new Option(name))
  select.onchange = () => modes[select.value]()
  modes[select.value]()
  const more = document.createElement('button')
  more.textContent = 'Add 10 minutes at once'
  let base = performance.now() - t * 1000
  more.onclick = () => {
    produce(t + 600)
    base = performance.now() - t * 1000
  }
  const clear = document.createElement('button')
  clear.textContent = 'Clear'
  clear.onclick = () => {
    a.clear()
    b.clear()
    t = next = 0
    base = performance.now()
  }
  ctx.toolbar.append(select, more, clear, info)

  const timer = window.setInterval(() => {
    produce((performance.now() - base) / 1000)
    info.textContent = `${a.count.toLocaleString('en-US')} samples · ${plot.stats.renderMs.toFixed(1)} ms per frame`
  }, 50)
  return () => clearInterval(timer)
}
