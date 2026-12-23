import { ColorBar, Colormaps, ContourLines, Heatmap, type ColormapName } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Heatmap and contour lines'
export const category = 'Areas and matrices'
export const order = 450
export const description =
  'Left: contour lines on top of a heatmap, with a color bar. The white hole is NaN. Right: cell labels appear once the cells are large enough (zoom in).'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateColumns: '3fr 2fr' })
  const left = host.appendChild(document.createElement('div'))
  const right = host.appendChild(document.createElement('div'))

  const columns = 120, rows = 80
  const values = Float64Array.from({ length: columns * rows }, (_, i) => {
    const x = ((i % columns) / columns) * 6 - 3, y = 2 - (Math.floor(i / columns) / rows) * 4
    if (Math.hypot(x + 2.2, y - 1.3) < 0.25) return NaN
    return 3 * (1 - x) ** 2 * Math.exp(-(x ** 2) - (y + 1) ** 2) - 10 * (x / 5 - x ** 3 - y ** 5) * Math.exp(-(x ** 2) - y ** 2) - Math.exp(-((x + 1) ** 2) - y ** 2) / 3
  })
  const p = ctx.createPlot(left, { title: 'Peaks', xLabel: 'x', yLabel: 'y' })
  const map = p.add(new Heatmap({ values, columns, x: [-3, 3], y: [-2, 2], colormap: 'viridis' }))
  const lines = p.add(new ContourLines({ values, columns, xs: map.xs, ys: map.ys, levels: 12, color: '#ffffff', labels: true }))
  p.add(new ColorBar({ source: map, title: 'Height (m)' }))

  const n = 12
  const q = ctx.createPlot(right, { title: 'Correlation', yAxis: { inverted: true } })
  const table = Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => (r === c ? 1 : Math.sin(r * c + r + c) * 0.9)))
  const corr = q.add(new Heatmap({ values: table, flipVertically: true, colormap: 'blueRed', range: [-1, 1], cellLabels: (v) => v.toFixed(1) }))
  q.add(new ColorBar({ source: corr, edge: 'bottom', thickness: 12 }))

  const select = ctx.toolbar.appendChild(document.createElement('select'))
  for (const name of Object.keys(Colormaps)) select.add(new Option(name))
  select.value = 'viridis'
  select.onchange = () => (map.colormap = select.value as ColormapName)
  const check = (label: string, on: boolean, fn: (v: boolean) => void) => {
    const l = ctx.toolbar.appendChild(document.createElement('label'))
    const c = l.appendChild(document.createElement('input'))
    c.type = 'checkbox'
    c.checked = on
    c.onchange = () => fn(c.checked)
    l.append(' ' + label)
  }
  check('Smooth', false, (v) => (map.smooth = v))
  check('Contour lines', true, (v) => (lines.visible = v))
  check('8 steps', false, (v) => (map.colormap = v ? Colormaps[select.value as ColormapName].steps(8) : (select.value as ColormapName)))
}
