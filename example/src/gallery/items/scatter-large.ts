import { Crosshair, Scatter } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'A million points'
export const category = 'Scatter'
export const order = 203
export const description = 'Unsorted points as semi-transparent markers. The crosshair jumps to the point nearest to the mouse.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  const select = document.createElement('select')
  for (const n of [10_000, 100_000, 1_000_000]) select.add(new Option(`${n.toLocaleString('en-US')} points`, String(n)))
  select.value = '100000'
  const info = document.createElement('span')
  info.className = 'muted'
  ctx.toolbar.append(select, info)

  const plot = ctx.createPlot(host, { title: 'Unsorted scatter' })
  const cloud = plot.add(new Scatter({ name: 'Cloud', xs: [], ys: [], lineWidth: 0, markerSize: 3, color: 'rgba(31,119,180,0.35)' }))
  const cross = plot.add(new Crosshair({ followMouse: true, snapTo: cloud, color: '#d62728' }))

  const fill = () => {
    const n = +select.value
    const xs = new Float64Array(n), ys = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      // three round clouds
      const c = i % 3, r = Math.sqrt(-2 * Math.log(1 - Math.random())), a = Math.random() * 2 * Math.PI
      xs[i] = [-4, 0, 4][c] + r * Math.cos(a)
      ys[i] = [0, 3, -1][c] + r * Math.sin(a) * [1, 0.5, 1.5][c]
    }
    cloud.setData(xs, ys)
    plot.autoScale()
  }
  select.onchange = fill
  fill()
  plot.onRender(() => {
    const t = cross.target
    info.textContent = `${plot.stats.renderMs.toFixed(1)} ms` + (t ? ` · point ${t.index}: (${t.x.toFixed(3)}, ${t.y.toFixed(3)})` : '')
  })
}
