import { HorizontalLine, HorizontalSpan, Legend, SignalSeries, VerticalLine, VerticalSpan } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Lines and spans'
export const category = 'Annotations'
export const order = 210
export const description = 'Drag the lines, the span or the edges of the span. The orange line moves in steps of 0.1.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  const info = document.createElement('span')
  info.className = 'muted'
  ctx.toolbar.append(info)
  const plot = ctx.createPlot(host, { title: 'Draggable lines and spans', xLabel: 'Time (s)' })
  const ys = Float32Array.from({ length: 5000 }, (_, i) => Math.sin(i / 200) + (Math.random() - 0.5) * 0.2)
  plot.add(new SignalSeries({ name: 'Signal', ys, sampleRate: 1000 }))

  plot.add(new VerticalSpan({ name: 'Tolerance (fixed)', y1: -0.5, y2: 0.5, color: '#2ca02c' }))
  const show = (a: number, b: number) => (info.textContent = `Selected: ${a.toFixed(3)} s to ${b.toFixed(3)} s (${((b - a) * 1000).toFixed(0)} ms)`)
  plot.add(new HorizontalSpan({ name: 'Selection', x1: 1, x2: 1.8, color: '#9467bd', lineWidth: 1, linePattern: 'dashed', draggable: true, onDrag: show }))
  show(1, 1.8)

  plot.add(new HorizontalLine({
    name: 'Threshold', y: 0.8, color: '#ff7f0e', label: (y) => y.toFixed(1), draggable: true, snap: (y) => Math.round(y * 10) / 10,
  }))
  plot.add(new HorizontalLine({ y: -1.4, color: '#d62728', linePattern: 'dashed', label: 'Lower limit', labelPosition: 'start' }))
  plot.add(new VerticalLine({ name: 'Cursor', x: 3, color: '#d62728', label: (x) => `${x.toFixed(3)} s`, draggable: true }))
  plot.add(new VerticalLine({ x: 4, color: '#8c564b', linePattern: 'dotted', label: 'Event', labelPosition: 'end', from: -1, to: 1.3 }))
  plot.add(new HorizontalLine({ y: 50, color: '#7f7f7f', autoscale: false })) // out of view: auto-scale ignores it
  plot.add(new Legend())
}
