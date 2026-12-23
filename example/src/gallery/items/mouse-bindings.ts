import { SignalSeries, type Bindings, type InteractionOptions } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Mouse, touch and keyboard'
export const category = 'Interaction'
export const order = 310
export const description =
  'Choose what the mouse does. On a touch screen: one finger pans, two fingers zoom, double-tap auto-scales.'

const presets: Record<string, { hint: string; options: InteractionOptions }> = {
  Default: { hint: 'Left: pan · right: zoom · middle or Alt + left: box · wheel: zoom X', options: {} },
  'Left button = box zoom': {
    hint: 'Left: box zoom · Shift + left: pan · wheel: zoom both',
    options: { bindings: { left: 'box', 'shift+left': 'pan', wheel: 'zoom' } },
  },
  'Horizontal only': {
    hint: 'Pan and zoom along X only, box covers the full height',
    options: { bindings: { left: 'panX', right: 'zoomX', middle: 'boxX', 'alt+left': 'boxX', 'ctrl+wheel': 'zoomX', 'shift+wheel': 'panX' } },
  },
  'Page scrolls': {
    hint: 'The wheel scrolls the page unless Ctrl is held; on touch screens only two fingers move the plot',
    options: { bindings: { wheel: null, 'shift+wheel': null, 'ctrl+wheel': 'zoom' }, touch: 'pinch' },
  },
  Off: { hint: 'The plot does not react at all', options: { enabled: false, coordinates: false, cursor: 'default' } },
}

export function setup(host: HTMLElement, ctx: GalleryContext) {
  const n = 100_000
  const ys = new Float32Array(n)
  let v = 0
  for (let i = 0; i < n; i++) ys[i] = (v += Math.random() - 0.5) + 20 * Math.sin(i / 4000)
  const plot = ctx.createPlot(host, { title: 'Random walk', xLabel: 'Time (s)' })
  plot.add(new SignalSeries({ name: 'Signal', color: '#1f77b4', ys, sampleRate: 1000 }))

  const defaults: Required<InteractionOptions> = { ...plot.interaction.options, bindings: { ...plot.interaction.options.bindings } as Bindings }
  const select = ctx.toolbar.appendChild(document.createElement('select'))
  for (const name of Object.keys(presets)) select.add(new Option(name))
  const label = ctx.toolbar.appendChild(document.createElement('label'))
  const keys = label.appendChild(document.createElement('input'))
  keys.type = 'checkbox'
  label.append(' Keyboard (click the plot, then arrows, + − 0)')
  const hint = ctx.toolbar.appendChild(document.createElement('span'))
  hint.className = 'muted'

  const apply = () => {
    const p = presets[select.value]
    plot.interaction.configure(defaults)
    plot.interaction.configure({ ...p.options, keyboard: keys.checked })
    hint.textContent = p.hint
  }
  select.onchange = keys.onchange = apply
  apply()
}
