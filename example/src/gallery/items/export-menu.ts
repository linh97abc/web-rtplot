import { ContextMenu, SignalSeries, lightTheme, type ExportOptions } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Image export, context menu'
export const category = 'Interaction'
export const order = 320
export const description =
  'Right-click the plot for the menu (a right drag still zooms). Below: the plot exported as PNG and as SVG, with the options chosen above.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateRows: '1.2fr 1fr' })
  const stage = host.appendChild(document.createElement('div'))
  const row = host.appendChild(document.createElement('div'))
  Object.assign(row.style, { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', padding: '8px', minHeight: '0', background: '#8883' })

  const n = 200_000
  const ys = new Float32Array(n)
  for (let i = 0; i < n; i++) ys[i] = Math.exp(-i / 90_000) * Math.sin(i / 3000) + (Math.random() - 0.5) * 0.15
  const plot = ctx.createPlot(stage, { title: 'Decay <200 000 points> & noise', xLabel: 'Time (s)', yLabel: 'Amplitude' })
  plot.add(new SignalSeries({ name: 'Decay', color: '#2ca02c', ys, sampleRate: 10_000 }))

  const menu = new ContextMenu(plot)
  menu.add('-', {
    label: 'Grid',
    checked: (p) => p.xAxis.grid,
    action: (p) => {
      p.xAxis.grid = p.yAxis.grid = !p.xAxis.grid
      p.invalidate()
    },
  }, {
    label: 'Start X axis here',
    enabled: (_, e) => e.region === 'plot',
    action: (p, e) => p.setXLimits(e.x, p.xMax),
  })

  const box = (text: string) => {
    const label = ctx.toolbar.appendChild(document.createElement('label'))
    const input = label.appendChild(document.createElement('input'))
    input.type = 'checkbox'
    label.append(' ' + text)
    input.onchange = () => refresh()
    return input
  }
  const light = box('Light theme'), transparent = box('Transparent'), small = box('480 × 270')
  const info = document.createElement('span')
  info.className = 'muted'

  const png = row.appendChild(new Image()), svg = row.appendChild(new Image())
  for (const i of [png, svg]) Object.assign(i.style, { width: '100%', height: '100%', objectFit: 'contain', minHeight: '0' })
  const options = (): ExportOptions => ({
    ...(light.checked && { theme: { ...lightTheme, font: ctx.theme.font, titleFont: ctx.theme.titleFont } }),
    ...(small.checked && { width: 480, height: 270 }),
    transparent: transparent.checked,
  })
  const urls: string[] = []
  const show = (img: HTMLImageElement, data: Blob) => {
    urls.push(URL.createObjectURL(data))
    img.src = urls.at(-1)!
  }
  async function refresh() {
    const image = await plot.toBlob({ ...options(), scale: 2 })
    const source = new Blob([plot.toSvg(options())], { type: 'image/svg+xml' })
    show(png, image)
    show(svg, source)
    info.textContent = `PNG ${(image.size / 1024).toFixed(0)} kB · SVG ${(source.size / 1024).toFixed(0)} kB`
  }
  const button = (text: string, fn: () => void) => {
    const b = ctx.toolbar.appendChild(document.createElement('button'))
    b.textContent = text
    b.onclick = fn
  }
  button('Export again', refresh)
  button('Save PNG', () => plot.saveImage(undefined, options()))
  button('Save SVG', () => plot.saveSvg(undefined, options()))
  ctx.toolbar.append(info)
  // after the first draw, once the axes fit the data
  const first = plot.onRender(() => {
    first()
    void document.fonts.ready.then(refresh)
  })
  return () => urls.forEach((u) => URL.revokeObjectURL(u))
}
