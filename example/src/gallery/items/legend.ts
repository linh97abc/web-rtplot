import { HorizontalSpan, Legend, Scatter, type Alignment, type MarkerShape } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Legend'
export const category = 'Annotations'
export const order = 213
export const description = 'Inside or next to the plot, in columns or rows. Click an entry to show or hide the item.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  const plot = ctx.createPlot(host, { title: 'Legend', xLabel: 'x', yLabel: 'y' })
  const xs = Array.from({ length: 30 }, (_, i) => i / 3)
  const shapes: MarkerShape[] = ['circle', 'square', 'triangle-up', 'open-diamond', 'cross', 'asterisk']
  shapes.forEach((marker, k) => {
    plot.add(new Scatter({ name: `Series ${k + 1}`, xs, ys: xs.map((x) => Math.sin(x + k / 2) + k / 2), marker, markerSize: 7, linePattern: k % 2 ? 'dashed' : 'solid' }))
  })
  plot.add(new HorizontalSpan({ name: 'Range', x1: 2, x2: 4, color: '#ff7f0e', lineWidth: 1 }))
  const legend = plot.add(new Legend({ title: 'Items', items: [{ label: 'Manual entry', marker: { color: '#d62728', shape: 'circle-dot', size: 12 } }] }))

  const choose = (label: string, options: string[], apply: (value: string) => void) => {
    const l = document.createElement('label'), s = document.createElement('select')
    for (const o of options) s.add(new Option(o))
    s.onchange = () => {
      apply(s.value)
      plot.invalidate()
    }
    l.append(label, s)
    ctx.toolbar.append(l)
  }
  choose('Position', ['in the plot', 'left', 'right', 'top', 'bottom'], (v) => {
    legend.edge = v === 'in the plot' ? null : (v as 'left')
  })
  choose('Alignment', ['upper-right', 'upper-center', 'upper-left', 'middle-left', 'middle-center', 'middle-right', 'lower-left', 'lower-center', 'lower-right'], (v) => {
    legend.alignment = v as Alignment
  })
  choose('Orientation', ['automatic', 'vertical', 'horizontal'], (v) => {
    legend.orientation = v === 'automatic' ? null : (v as 'vertical')
  })
  choose('Maximum height', ['none', '80 px'], (v) => {
    legend.maxHeight = v === 'none' ? null : 80
  })
}
