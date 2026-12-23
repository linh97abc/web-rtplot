import type { Axis } from './axes/Axis.js'
import { drawAxes, drawGrid } from './axes/draw.js'
import { projectAxis, type Layout } from './axes/layout.js'
import type { Projection } from './axes/scale.js'
import type { Plot } from './Plot.js'
import type { Layer, Plottable } from './Plottable.js'
import type { Renderer } from './render/Renderer.js'
import { measureText, putText, type TextCommand, type TextSurface } from './text/text.js'
import type { View } from './View.js'

/** View of a plottable (or of a pair of axes) within a layout. Without `text`, View.text does nothing. */
export function createView(layout: Layout, xAxis: Axis, yAxis: Axis, p: Plottable | null, text?: TextSurface, cache?: Map<Axis, Projection>): View {
  const project = (a: Axis) => {
    let j = cache?.get(a)
    if (!j) {
      j = projectAxis(a, layout)
      cache?.set(a, j)
    }
    return j
  }
  const px = project(xAxis), py = project(yAxis)
  const { plot, dpr, theme } = layout
  const clip = p?.clip ?? true
  const offset = (a: Axis) => (layout.slots.find((s) => s.axis === a)?.offset ?? 0) * dpr
  return {
    xAxis, yAxis,
    xMin: xAxis.min, xMax: xAxis.max, yMin: yAxis.min, yMax: yAxis.max,
    left: plot.x, top: plot.y, width: plot.w, height: plot.h,
    dpr, theme,
    linearX: px.linear, linearY: py.linear,
    xAxisOffset: offset(xAxis), yAxisOffset: offset(yAxis),
    panel: (p && layout.panels.get(p)) ?? null,
    xToPx: px.toPx, yToPx: py.toPx, pxToX: px.fromPx, pxToY: py.fromPx,
    text: (str, x, y, style) => {
      if (text) putText(text, theme, str, x, y, style?.clip === undefined ? { ...style, clip } : style)
    },
    measureText: (str, font) => {
      const s = measureText(str, font ?? theme.font)
      return { width: s.width * dpr, height: s.height * dpr }
    },
  }
}

const LAYERS: readonly Layer[] = ['background', 'data', 'foreground']

/** Draw the whole plot, except for what belongs to the mouse (see Interaction.drawOverlay) */
export function drawScene(plot: Plot, r: Renderer, text: TextSurface, layout: Layout) {
  const th = layout.theme, area = layout.plot
  r.begin(th.background)
  r.fillRect(area.x, area.y, area.w, area.h, th.plotBackground)
  const cache = new Map<Axis, Projection>()
  // texts of plottables outside the plot area (e.g. the value of a line on its axis) go above the tick labels
  const late: TextCommand[] = []
  const texts: TextSurface = { text: (c) => (c.clip ? text.text(c) : late.push(c)) }
  for (const layer of LAYERS) {
    const items = plot.series.filter((p) => p.visible && p.layer === layer)
    items.sort((a, b) => a.zIndex - b.zIndex)
    for (const p of items) {
      r.clip(p.clip ? area : null)
      p.draw(r, createView(layout, p.xAxis ?? plot.xAxis, p.yAxis ?? plot.yAxis, p, texts, cache))
    }
    r.clip(null)
    if (layer !== 'foreground') drawGrid(r, layout, layer === 'data')
  }
  drawAxes(r, text, layout, plot)
  for (const c of late) text.text(c)
  r.end()
}
