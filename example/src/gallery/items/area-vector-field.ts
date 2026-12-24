import { ColorBar, Colormaps, VectorField, type ArrowAnchor, type ColormapName } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Live vector field'
export const category = 'Areas and matrices'
export const order = 453
export const description =
  'Every arrow changes in every frame, up to 250,000 of them. The color stands for the length. Zoom in for more room between the arrows. Use WebGL for the large grids.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  const plot = ctx.createPlot(host, { title: 'Moving vortices', xLabel: 'x', yLabel: 'y' })
  const grid = (columns: number, rows: number) => ({
    xs: Float64Array.from({ length: columns }, (_, i) => (i / (columns - 1)) * 10),
    ys: Float64Array.from({ length: rows }, (_, i) => (i / (rows - 1)) * 6),
    u: new Float32Array(columns * rows),
    v: new Float32Array(columns * rows),
  })
  let data = grid(50, 30)
  // a fixed range keeps colors and lengths comparable between frames
  const field = plot.add(new VectorField({ ...data, range: [0, 3] }))
  plot.add(new ColorBar({ source: field, title: 'Speed (m/s)' }))

  const option = (label: string, names: readonly string[], value: string, fn: (v: string) => void) => {
    const l = ctx.toolbar.appendChild(document.createElement('label'))
    l.append(label + ' ')
    const s = l.appendChild(document.createElement('select'))
    for (const n of names) s.add(new Option(n))
    s.value = value
    s.onchange = () => fn(s.value)
  }
  option('Grid', ['25 × 15', '50 × 30', '100 × 60', '200 × 120', '400 × 250', '640 × 400'], '50 × 30', (v) => {
    const [columns, rows] = v.split(' × ').map(Number)
    data = grid(columns, rows)
    compute(performance.now() / 1000)
    field.setData(data)
  })
  option('Colormap', Object.keys(Colormaps), 'viridis', (v) => (field.colormap = v as ColormapName))
  option('Anchor', ['tail', 'center', 'tip'] satisfies ArrowAnchor[], 'center', (v) => {
    field.anchor = v as ArrowAnchor
    field.update()
  })
  option('Length', ['by value', 'all alike', 'data units'], 'by value', (v) => {
    field.scale = v === 'data units' ? 0.1 : null
    field.minLength = v === 'all alike' ? 1000 : 0
    field.update()
  })
  const status = ctx.toolbar.appendChild(document.createElement('span'))

  /** Four vortices circling around each other */
  const compute = (t: number) => {
    const { xs, ys, u, v } = data
    u.fill(0.6)
    v.fill(0)
    for (let k = 0; k < 4; k++) {
      const a = t * 0.4 + (k * Math.PI) / 2, cx = 5 + 3 * Math.cos(a), cy = 3 + 1.7 * Math.sin(a), spin = k % 2 ? -2.5 : 2.5
      for (let r = 0, i = 0; r < ys.length; r++) {
        const dy = ys[r] - cy
        for (let c = 0; c < xs.length; c++, i++) {
          const dx = xs[c] - cx, s = spin / (0.35 + dx * dx + dy * dy)
          u[i] -= dy * s
          v[i] += dx * s
        }
      }
    }
  }
  let frame = 0, ms = 0, shown = 0
  const step = (now: number) => {
    compute(now / 1000)
    field.update()
    ms += (plot.stats.renderMs - ms) * 0.1
    if (plot.stats.drawnPoints > 0 && now - shown > 250) {
      status.textContent = `${plot.stats.drawnPoints.toLocaleString('en')} arrows, ${ms.toFixed(1)} ms per frame`
      shown = now
    }
    frame = requestAnimationFrame(step)
  }
  step(performance.now())
  return () => cancelAnimationFrame(frame)
}
