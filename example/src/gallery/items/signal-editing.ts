import { SignalSeries } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Editable signal'
export const category = 'Signals'
export const order = 500
export const description =
  'Two million points. "Edit a part" changes 20,000 samples in place and calls update(from, to), which only recomputes that part. Offset, scale and the visible index range can be changed at any time.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  const n = 2_000_000
  const ys = new Float32Array(n)
  for (let i = 0; i < n; i++) ys[i] = Math.sin(i / 60_000) + (Math.random() - 0.5) * 0.2

  const plot = ctx.createPlot(host, { title: '2 million editable samples', xLabel: 'Time (s)' })
  const original = plot.add(new SignalSeries({ name: 'Signal', color: '#1f77b4', ys, sampleRate: 1000 }))
  const shifted = plot.add(new SignalSeries({ name: 'Same data, scaled and shifted', color: '#ff7f0e', ys, sampleRate: 1000, yScale: 0.5, yOffset: 3 }))

  const info = document.createElement('span')
  const button = document.createElement('button')
  button.textContent = 'Edit a part'
  button.onclick = () => {
    const len = 20_000, from = Math.floor(Math.random() * (n - len))
    for (let i = from; i < from + len; i++) ys[i] += 1.5 * Math.sin(((i - from) / len) * Math.PI)
    const t0 = performance.now()
    original.update(from, from + len)
    shifted.update(from, from + len)
    info.textContent = `updated in ${(performance.now() - t0).toFixed(2)} ms`
  }
  const slider = (label: string, min: number, max: number, value: number, set: (v: number) => void) => {
    const l = document.createElement('label'), input = document.createElement('input')
    Object.assign(input, { type: 'range', min, max, step: (max - min) / 100, value })
    input.oninput = () => set(+input.value)
    l.append(label, input)
    return l
  }
  ctx.toolbar.append(
    button,
    slider('Offset', -5, 5, 3, (v) => (shifted.yOffset = v)),
    slider('Scale', -2, 2, 0.5, (v) => (shifted.yScale = v)),
    slider('Show up to', 0, 1, 1, (v) => (shifted.maxRenderIndex = Math.round(v * n) - 1)),
    info,
  )
}
