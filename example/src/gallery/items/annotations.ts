import { Annotation, Arrow, Bracket, Callout, LineSegment, Scatter, TextLabel, Tooltip } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Text, arrows, callouts'
export const category = 'Annotations'
export const order = 212
export const description = 'Everything except the corner texts can be dragged: text boxes, the tips of callouts and the ends of lines and arrows.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  const plot = ctx.createPlot(host, { title: 'Annotations' })
  const xs = Array.from({ length: 200 }, (_, i) => i / 20)
  const f = (x: number) => Math.sin(x) * Math.exp(-x / 8)
  plot.add(new Scatter({ name: 'Signal', xs, ys: xs.map(f), marker: 'none', color: '#1f77b4', lineWidth: 2 }))

  const draggable = true
  plot.add(new Callout({ text: 'First maximum', tipX: 1.45, tipY: f(1.45), textX: 3, textY: 1.1, draggable }))
  plot.add(new Tooltip({ text: 'Minimum\n(speech bubble)', tipX: 4.6, tipY: f(4.6), textX: 6, textY: -0.85, draggable }))
  plot.add(new Bracket({ x1: 1.45, y1: 0.95, x2: 7.73, y2: 0.95, label: '1 period', draggable, size: 10 }))
  plot.add(new Arrow({ x1: 9, y1: 0.7, x2: 7.8, y2: f(7.8) + 0.04, color: '#d62728', draggable }))
  plot.add(new Arrow({ x1: 0.2, y1: -0.6, x2: 3, y2: -0.6, both: true, lineWidth: 3, color: '#2ca02c', draggable }))
  plot.add(new LineSegment({ x1: 0.2, y1: -0.9, x2: 3, y2: -0.75, linePattern: 'dash-dot', color: '#9467bd', draggable }))
  plot.add(new TextLabel({ x: 9, y: 0.7, text: 'second maximum', h: 'center', color: '#d62728', draggable }))
  plot.add(new TextLabel({
    x: 1.6, y: -0.3, text: 'rotated box', rotation: -20, h: 'center', v: 'middle', background: '#1f77b4', color: '#fff', radius: 4, draggable,
  }))

  plot.add(new Annotation({ text: 'upper-left' }))
  plot.add(new Annotation({ text: 'lower-right\nwith a border', alignment: 'lower-right', border: '#888', background: ctx.theme.plotBackground }))
  plot.add(new Annotation({ text: 'DRAFT', alignment: 'middle-center', font: '600 90px sans-serif', color: 'rgba(128,128,128,0.15)', layer: 'background' }))
}
