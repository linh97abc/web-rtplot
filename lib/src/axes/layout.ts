import type { Plot } from '../Plot.js'
import type { Plottable } from '../Plottable.js'
import { fontSize, measureText, type TextSize } from '../text/text.js'
import type { PlotTheme } from '../theme.js'
import type { Rect } from '../View.js'
import type { Axis, Edge } from './Axis.js'
import { createProjection, type Projection } from './scale.js'
import { defaultTicks, type TickSet } from './ticks.js'

/** Where one axis is drawn */
export interface AxisSlot {
  axis: Axis
  /** Distance from the edge of the plot area, in CSS pixels (> 0 when several axes share an edge) */
  offset: number
  /** Width (left/right) or height (top/bottom) in CSS pixels; 0 if the axis is hidden */
  size: number
  ticks: TickSet
}

/** Positions of everything for one drawing of a plot at a given size. Pixels are device pixels unless noted. */
export interface Layout {
  width: number
  height: number
  dpr: number
  theme: PlotTheme
  /** The plot area */
  plot: Rect
  slots: AxisSlot[]
  panels: Map<Plottable, Rect>
}

export interface Margins {
  left: number
  right: number
  top: number
  bottom: number
}

/** Space around the plot area without any extra axes (CSS px); also the smallest size of the first axis on an edge */
const BASE = { left: 62, right: 24, top: 10, bottom: 34 }
/** Space added for an axis label */
const LABEL_SIZE = 14
/** Smallest size of a further axis on an edge */
const MIN_SIZE = { left: 40, right: 40, top: 28, bottom: 28 }
/** Space around panels and next to edges without an axis */
const GAP = 10
/** Font size the sizes above are made for */
const FONT_SIZE = 11

export const TICK_LENGTH = 4
/** Distance between the axis line and the tick labels: next to the axis, and above/below it */
export const TICK_PAD_X = 6
export const TICK_PAD_Y = 7.5
/** Vertical position of the tick note ("×10⁶"): below the labels of a horizontal axis, above the end of a vertical one */
export const NOTE_GAP_X = 3
export const NOTE_GAP_Y = 7

export const titleFont = (plot: Plot, th: PlotTheme) => plot.titleStyle.font ?? th.titleFont ?? '600 12px system-ui, sans-serif'
export const subtitleFont = (th: PlotTheme) => th.subtitleFont ?? th.font

export const tickFont = (a: Axis, th: PlotTheme) => a.tickFont ?? th.font
export const labelFont = (a: Axis, th: PlotTheme) => a.labelFont ?? th.font

/** Size of the box around a rotated text */
export function rotatedSize({ width: w, height: h }: TextSize, degrees: number): TextSize {
  if (!degrees) return { width: w, height: h }
  const s = Math.abs(Math.sin((degrees * Math.PI) / 180)), c = Math.abs(Math.cos((degrees * Math.PI) / 180))
  return { width: w * c + h * s, height: w * s + h * c }
}

/** Pixel mapping of an axis within a layout */
export function projectAxis(axis: Axis, layout: Layout): Projection {
  const { x, y, w, h } = layout.plot
  let p0 = axis.horizontal ? x : y + h
  let p1 = axis.horizontal ? x + w : y
  if (axis.inverted) [p0, p1] = [p1, p0]
  return createProjection(axis.scale, axis.min, axis.max, p0, p1)
}

function ticksFor(axis: Axis, lengthCss: number, th: PlotTheme): TickSet {
  const gen = axis.ticks ?? defaultTicks(axis.scale)
  const font = tickFont(axis, th)
  const angle = (axis.tickRotation * Math.PI) / 180
  const sin = Math.abs(Math.sin(angle)), cos = Math.abs(Math.cos(angle))
  return gen.generate({
    min: axis.min, max: axis.max, scale: axis.scale,
    length: lengthCss, horizontal: axis.horizontal,
    measure: (t) => {
      if (!axis.tickLabels || !axis.visible) return { width: 0, height: 0 }
      const s = measureText(t, font)
      // parallel slanted texts may overlap in x or y, as long as they stay apart across the reading direction
      return axis.tickRotation === 0 ? s
        : { width: Math.min(s.width / cos, s.height / sin), height: Math.min(s.height / cos, s.width / sin) }
    },
  })
}

/** Largest width and height of the tick labels, in CSS pixels */
function labelExtent(axis: Axis, ticks: TickSet, th: PlotTheme): TextSize {
  let width = 0, height = 0
  if (axis.tickLabels) for (const t of ticks.ticks) {
    if (!t.label) continue
    const s = rotatedSize(measureText(t.label, tickFont(axis, th)), axis.tickRotation)
    width = Math.max(width, s.width)
    height = Math.max(height, s.height)
  }
  return { width, height }
}

const stepUp = (v: number, step: number) => Math.ceil(v / step) * step

/** Size of an axis in CSS pixels. `first` = next to the plot area. */
function axisSize(axis: Axis, ticks: TickSet, first: boolean, th: PlotTheme): number {
  if (!axis.visible) return 0
  if (axis.size !== null) return axis.size
  const e = axis.edge
  const labels = labelExtent(axis, ticks, th)
  const labelRow = axis.label ? LABEL_SIZE + Math.max(0, measureText(axis.label, labelFont(axis, th)).height - FONT_SIZE) : 0
  const bare = axis.tickMarks ? TICK_LENGTH + 4 : GAP
  const min = !axis.tickLabels ? bare : first && (e === 'left' || e === 'bottom') ? BASE[e] : MIN_SIZE[e]
  // grow in steps, so the plot area does not move with every small change of the labels
  if (axis.horizontal) {
    const note = axis.tickLabels && ticks.note ? NOTE_GAP_X + fontSize(tickFont(axis, th)) : 0
    const needed = labels.height > 0 ? TICK_PAD_Y + labels.height + note + 4 : 0
    // rotated labels change their height all the time
    return Math.max(min, stepUp(needed, axis.tickRotation ? 8 : 1)) + labelRow
  }
  // the note above the axis has to fit as well, or it would be cut off at the edge of the plot
  const note = axis.tickLabels && ticks.note ? measureText(ticks.note, tickFont(axis, th)).width : 0
  const widest = Math.max(labels.width, note)
  const needed = widest > 0 ? stepUp(widest + TICK_PAD_X + 6, 8) : 0
  return Math.max(min + labelRow, needed + (labelRow && labelRow + 6))
}

/** `width` × `height` in device pixels */
export function computeLayout(plot: Plot, width: number, height: number, dpr: number, theme: PlotTheme): Layout {
  for (const a of plot.axes) a.validate() // tick generators rely on valid limits
  const horizontal = plot.axes.filter((a) => a.horizontal), vertical = plot.axes.filter((a) => !a.horizontal)
  const slots = new Map<Axis, AxisSlot>()
  const none: TickSet = { ticks: [], format: String }
  for (const axis of plot.axes) slots.set(axis, { axis, offset: 0, size: 0, ticks: none })

  let panels: { p: Plottable; edge: Edge; size: number }[] = []
  let panelTotal: Margins = { left: 0, right: 0, top: 0, bottom: 0 }
  /** Ask for the sizes of the panels next to a plot area of w × h CSS pixels; returns whether something changed */
  const askPanels = (w: number, h: number, growOnly: boolean): boolean => {
    const before = panels
    panels = []
    panelTotal = { left: 0, right: 0, top: 0, bottom: 0 }
    for (const p of plot.series) {
      const req = p.visible ? p.panel?.({ width: Math.max(10, w), height: Math.max(10, h), theme }) : null
      if (!req) continue
      const last = growOnly ? before.find((o) => o.p === p)?.size ?? 0 : 0
      panels.push({ p, edge: req.edge, size: Math.max(req.size, last) })
      panelTotal[req.edge] += panels[panels.length - 1].size + GAP
    }
    return panels.length !== before.length || panels.some((n, i) => n.edge !== before[i].edge || n.size !== before[i].size)
  }

  const total: Margins = { left: 0, right: 0, top: 0, bottom: 0 } // size of the axes on each edge
  /** Set size and offset of all axes on two edges; returns whether something changed */
  const place = (axes: Axis[]): boolean => {
    const sum: Margins = { left: 0, right: 0, top: 0, bottom: 0 }
    let changed = false
    for (const axis of axes) {
      const slot = slots.get(axis)!, e = axis.edge
      const size = axisSize(axis, slot.ticks, sum[e] === 0, theme)
      changed ||= size !== slot.size
      slot.offset = sum[e]
      slot.size = size
      sum[e] += size
    }
    for (const e of axes === horizontal ? ['top', 'bottom'] as const : ['left', 'right'] as const) total[e] = sum[e]
    return changed
  }
  const titleSize = (plot.title ? measureText(plot.title, titleFont(plot, theme)).height + 6 : 0) +
    (plot.subtitle ? measureText(plot.subtitle, subtitleFont(theme)).height + 4 : 0)
  /** Space the x labels need beyond the ends of the axis: half of a centered label, or all of a slanted one */
  let overhang = { left: 0, right: 0 }
  const margin = (e: Edge) => {
    const fixed = plot.margins?.[e]
    if (fixed !== undefined) return fixed
    const extra = panelTotal[e] > 0 ? panelTotal[e] + GAP : 0
    if (e === 'top') {
      const base = BASE.top + titleSize + total.top + panelTotal.top
      // room for a note above the end of a vertical axis
      const notes = vertical.some((a) => a.visible && a.tickLabels && slots.get(a)!.ticks.note)
      return notes ? Math.max(base, total.top + NOTE_GAP_Y + fontSize(theme.font) + 2) : base
    }
    if (e === 'bottom') return Math.max(GAP, total.bottom + extra)
    return Math.max(e === 'right' ? BASE.right : GAP, total[e] + extra, overhang[e])
  }
  const area: Rect = { x: 0, y: 0, w: 0, h: 0 }
  const measureHeight = () => {
    area.y = margin('top') * dpr
    area.h = Math.max(10, height - area.y - margin('bottom') * dpr)
  }
  const measureWidth = () => {
    area.x = margin('left') * dpr
    area.w = Math.max(10, width - area.x - margin('right') * dpr)
  }
  const yTicks = () => {
    for (const a of vertical) slots.get(a)!.ticks = ticksFor(a, area.h / dpr, theme)
    place(vertical)
  }
  const xTicks = () => {
    let left = 0, right = 0
    for (const a of horizontal) {
      const slot = slots.get(a)!
      slot.ticks = ticksFor(a, area.w / dpr, theme)
      if (!a.visible) continue
      const w = labelExtent(a, slot.ticks, theme).width
      const turned = a.tickRotation % 90 !== 0
      // clockwise labels start at the tick below the plot and end at the tick above it
      const toRight = turned && (a.tickRotation > 0) === (a.edge === 'bottom')
      left = Math.max(left, !turned ? w / 2 : toRight ? 8 : w)
      right = Math.max(right, !turned ? w / 2 : toRight ? w : 8)
    }
    overhang = { left: left > GAP ? stepUp(left + 2, 8) : 0, right: right > BASE.right - 2 ? stepUp(right + 2, 8) : 0 }
  }

  // The labels need a size to be chosen, and the size depends on the labels. Start with the usual height;
  // the second round only runs if the labels turn out to need another one.
  const arrange = () => {
    place(horizontal)
    for (let round = 0; round < 2; round++) {
      measureHeight()
      yTicks()
      measureWidth()
      xTicks()
      const w = area.w
      measureWidth()
      if (area.w !== w) xTicks()
      const top = area.y, h = area.h
      place(horizontal)
      measureHeight()
      if (area.y === top && area.h === h) break
      if (round === 1) yTicks()
    }
  }
  // Panels and plot area depend on each other as well: start with the usual margins, then go by the real plot area.
  // After that, panels may only grow, so this cannot go back and forth between two sizes.
  askPanels(width / dpr - BASE.left - BASE.right, height / dpr - BASE.top - BASE.bottom, false)
  arrange()
  if (panels.length > 0) {
    for (let round = 0; round < 3 && askPanels(area.w / dpr, area.h / dpr, round > 0); round++) arrange()
  }

  const panelRects = new Map<Plottable, Rect>()
  const used: Margins = { ...total }
  const { x: left, y: top, w, h } = area
  for (const { p, edge, size } of panels) {
    const o = (used[edge] + GAP) * dpr, s = size * dpr
    used[edge] += size + GAP
    panelRects.set(p,
      edge === 'left' ? { x: left - o - s, y: top, w: s, h }
      : edge === 'right' ? { x: left + w + o, y: top, w: s, h }
      : edge === 'top' ? { x: left, y: top - o - s, w, h: s }
      : { x: left, y: top + h + o, w, h: s })
  }
  return { width, height, dpr, theme, plot: area, slots: [...slots.values()], panels: panelRects }
}

/** What is at a point (device pixels): the plot area, one of the axes, or nothing */
export function regionAt(l: Layout, px: number, py: number): 'plot' | Axis | null {
  const { x, y, w, h } = l.plot
  const inX = px >= x && px <= x + w
  const inY = py >= y && py <= y + h
  if (inX && inY) return 'plot'
  for (const { axis, offset, size } of l.slots) {
    if (size === 0 || !(axis.horizontal ? inX : inY)) continue
    const d = axis.edge === 'left' ? x - px : axis.edge === 'right' ? px - x - w : axis.edge === 'top' ? y - py : py - y - h
    if (d > 0 && d >= offset * l.dpr && d <= (offset + size) * l.dpr) return axis
  }
  return null
}
