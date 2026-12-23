import { ColorBar, Heatmap } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Live spectrogram'
export const category = 'Areas and matrices'
export const order = 451
export const description =
  'A new column of 256 values every 25 ms, moved in place with scrollColumn(). Below: the same values on a logarithmic frequency axis.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateRows: '1fr 1fr' })
  const rows = 256, columns = 600, dt = 0.025
  const values = new Float32Array(rows * columns).fill(NaN)
  // both heatmaps read the same array, so it is moved once and then only repainted by the second one
  const opts = { values, columns, y: [0, 8000] as [number, number], x: [-columns * dt, 0] as [number, number], flipVertically: true, colormap: 'inferno' as const, range: [-90, 0] as [number, number] }
  const maps = [false, true].map((log) => {
    const p = ctx.createPlot(host.appendChild(document.createElement('div')), {
      title: log ? 'Logarithmic frequency' : 'Spectrogram', xLabel: 'Time (s)', yLabel: 'Frequency (Hz)', yAxis: { scale: log ? 'log10' : 'linear' },
    })
    const map = p.add(new Heatmap(opts))
    p.add(new ColorBar({ source: map, title: 'dB' }))
    return map
  })

  let k = 0
  const column = new Float32Array(rows)
  const step = () => {
    const t = k++ * dt
    const tones = [2500 + 2000 * Math.sin(t * 0.7), 600 + 300 * Math.sin(t * 2.3), 6000 - ((t * 700) % 5000)]
    for (let i = 0; i < rows; i++) {
      const f = ((i + 0.5) / rows) * 8000
      let a = 3e-5 + 1e-4 * Math.random()
      for (const tone of tones) a += Math.exp(-(((f - tone) / 60) ** 2)) * (0.3 + 0.2 * Math.random())
      column[i] = 20 * Math.log10(Math.min(1, a))
    }
    maps[0].scrollColumn(column)
  }
  for (let i = 0; i < columns; i++) step()
  maps[1].update()
  const timer = setInterval(() => {
    step()
    maps[1].update()
  }, dt * 1000)
  return () => clearInterval(timer)
}
