import { Legend, Scatter, SmithChart } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Smith chart, live'
export const category = 'Polar and special axes'
export const order = 631
export const description = 'Two frequency sweeps of 5,000 points each, measured again for every frame. Zoom in: the grid stays sharp at any scale.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  const off = { visible: false, grid: false }
  const plot = ctx.createPlot(host, { title: 'Reflection of an antenna', xAxis: off, yAxis: off, frame: false })
  const smith = plot.add(new SmithChart())
  plot.add(new Legend({ edge: 'bottom' }))
  const info = document.createElement('span')
  info.className = 'muted'
  ctx.toolbar.append(info)

  const n = 5000
  const r = new Float64Array(n), x = new Float64Array(n)
  const sweeps = [{ name: 'S11', color: '#1f77b4', q: 6, load: 0.6 }, { name: 'S22', color: '#ff7f0e', q: 10, load: 1.8 }].map((s) => {
    const points = { xs: new Float64Array(n), ys: new Float64Array(n) }
    return { ...s, points, line: plot.add(new Scatter({ name: s.name, color: s.color, ...points, marker: 'none' })) }
  })

  const measure = (time: number) => {
    for (const { q, load, points, line } of sweeps) {
      // a resonance that drifts, with some noise
      const f0 = 1 + 0.12 * Math.sin(time / 900 + q), res = load * (1 + 0.25 * Math.sin(time / 1300))
      for (let i = 0; i < n; i++) {
        const f = 0.5 + i / n
        r[i] = res + 0.01 * (Math.random() - 0.5)
        x[i] = q * (f / f0 - f0 / f) * res + 0.01 * (Math.random() - 0.5)
      }
      smith.toXYArrays(r, x, points) // into the arrays the line already has
      line.update()
    }
    info.textContent = `${plot.stats.renderMs.toFixed(1)} ms`
    frame = requestAnimationFrame(measure)
  }
  let frame = requestAnimationFrame(measure)
  return () => cancelAnimationFrame(frame)
}
