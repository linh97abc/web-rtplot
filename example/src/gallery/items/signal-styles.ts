import { SignalSeries, type LinePattern, type MarkerShape } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Line patterns and markers'
export const category = 'Signals'
export const order = 520
export const description =
  'Markers appear once the samples are far enough apart: zoom out and back in with the wheel. The dashed lines on the right hold 200,000 points each.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateColumns: '1fr 1fr' })
  const left = host.appendChild(document.createElement('div'))
  const right = host.appendChild(document.createElement('div'))

  const shapes: MarkerShape[] = ['circle', 'square', 'diamond', 'triangle-up', 'open-circle', 'cross', 'plus']
  const markers = ctx.createPlot(left, { title: 'Marker shapes and sizes' })
  shapes.forEach((markerShape, k) =>
    markers.add(new SignalSeries({
      name: markerShape, ys: Array.from({ length: 300 }, (_, i) => Math.sin(i / 3 + k / 2)), yOffset: -3 * k, markerShape, markerSize: 6 + k,
    })),
  )
  markers.setXLimits(0, 25)

  const patterns: LinePattern[] = ['solid', 'dashed', 'densely-dashed', 'dotted', 'dash-dot', [20, 5, 5, 5]]
  const lines = ctx.createPlot(right, { title: 'Line patterns' })
  patterns.forEach((linePattern, k) =>
    lines.add(new SignalSeries({
      name: String(linePattern), ys: Float32Array.from({ length: 200_000 }, (_, i) => Math.sin(i / 15_000 + k / 3)), yOffset: -1.5 * k, linePattern, lineWidth: 1 + k / 3,
    })),
  )
}
