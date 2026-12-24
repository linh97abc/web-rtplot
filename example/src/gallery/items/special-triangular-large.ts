import { HoverTooltip, Scatter, TriangularAxis } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'A million compositions'
export const category = 'Polar and special axes'
export const order = 641
export const description = 'Many points on a triangular axis. Zoom in with the wheel: the grid gets finer. Move the mouse over a point to see its composition.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  const select = document.createElement('select')
  for (const n of [10_000, 100_000, 1_000_000]) select.add(new Option(`${n.toLocaleString('en-US')} points`, String(n)))
  select.value = '1000000'
  const info = document.createElement('span')
  info.className = 'muted'
  ctx.toolbar.append(select, info)

  const off = { visible: false, grid: false }
  const plot = ctx.createPlot(host, { title: 'Gas mixtures', xAxis: off, yAxis: off, frame: false })
  const axis = plot.add(new TriangularAxis({ bottom: 'Methane', left: 'Nitrogen', right: 'Oxygen' }))
  const cloud = plot.add(new Scatter({ name: 'Samples', xs: [], ys: [], lineWidth: 0, markerSize: 2, color: 'rgba(31,119,180,0.25)' }))
  new HoverTooltip(plot, {
    format: ({ x, y }) => {
      const f = axis.fromXY(x, y)
      return `Methane ${(f.bottom * 100).toFixed(2)} %\nNitrogen ${(f.left * 100).toFixed(2)} %\nOxygen ${(f.right * 100).toFixed(2)} %`
    },
  })

  const fill = () => {
    const n = +select.value
    const parts = [new Float32Array(n), new Float32Array(n), new Float32Array(n)]
    const centers = [[4, 2, 1], [1, 5, 2], [1.5, 1.5, 4]]
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) {
        // the parts need not add up to 1
        const g = Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(Math.random() * 2 * Math.PI)
        parts[k][i] = centers[i % 3][k] * Math.exp(0.35 * g)
      }
    }
    const { xs, ys } = axis.toXYArrays(parts[0], parts[1], parts[2])
    cloud.setData(xs, ys)
  }
  select.onchange = fill
  fill()
  plot.onRender(() => { info.textContent = `${plot.stats.renderMs.toFixed(1)} ms` })
}
