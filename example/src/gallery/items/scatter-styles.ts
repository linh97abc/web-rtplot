import { Legend, Scatter } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Lines and markers'
export const category = 'Scatter'
export const order = 200
export const description =
  'Points in any order: lines, markers, patterns, gaps (NaN), one color and size per point. Click a legend entry to hide it.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  const plot = ctx.createPlot(host, { title: 'Scatter styles' })
  const n = 25
  const xs = Array.from({ length: n }, (_, i) => i / 2)
  const wave = (offset: number, phase: number) => xs.map((x) => offset + Math.sin(x + phase) * 0.8)

  plot.add(new Scatter({ name: 'Line and markers', xs, ys: wave(8, 0) }))
  plot.add(new Scatter({ name: 'Only a line', xs, ys: wave(6.5, 0.5), marker: 'none', lineWidth: 2, linePattern: 'dashed' }))
  plot.add(new Scatter({ name: 'Only markers', xs, ys: wave(5, 1), lineWidth: 0, marker: 'open-diamond', markerSize: 9 }))
  plot.add(new Scatter({
    name: 'Gaps', xs, ys: wave(3.5, 1.5).map((y, i) => (i % 9 === 6 ? NaN : y)), marker: 'square', linePattern: 'dash-dot',
  }))

  // not a function of x: a spiral, semi-transparent
  const t = Array.from({ length: 160 }, (_, i) => i / 10)
  plot.add(new Scatter({
    name: 'Any order (spiral)', xs: t.map((a) => 17 + a * 0.22 * Math.cos(a)), ys: t.map((a) => 5.5 + a * 0.22 * Math.sin(a)),
    lineWidth: 5, marker: 'none', color: 'rgba(148,103,189,0.4)',
  }))

  // colors and sizes per point
  const m = 40
  plot.add(new Scatter({
    name: 'Colors and sizes',
    xs: Array.from({ length: m }, (_, i) => (i / m) * 21), ys: Array.from({ length: m }, (_, i) => 1 + Math.cos(i / 3) * 0.7),
    lineWidth: 0,
    colors: Array.from({ length: m }, (_, i) => `hsla(${i * 9}, 70%, 50%, 0.7)`),
    sizes: Array.from({ length: m }, (_, i) => 4 + (i % 10) * 2),
  }))
  plot.add(new Legend({ alignment: 'lower-right' }))
}
