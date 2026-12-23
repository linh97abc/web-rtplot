import type { Plot } from '../Plot.js'
import { FloatBuffer, parseColor, type Renderer } from '../render/Renderer.js'
import { measureText, putText, type HAlign, type TextStyle, type TextSurface } from '../text/text.js'
import type { PlotTheme } from '../theme.js'
import type { Edge, GridLineStyle } from './Axis.js'
import {
  NOTE_GAP_X, NOTE_GAP_Y, TICK_LENGTH, TICK_PAD_X, TICK_PAD_Y,
  labelFont, projectAxis, rotatedSize, subtitleFont, tickFont, titleFont, type AxisSlot, type Layout,
} from './layout.js'

/** Lines around the plot area */
export interface FrameStyle extends Partial<Record<Edge, boolean>> {
  /** Default: the axis color of the theme */
  color?: string
  /** CSS pixels (default 1) */
  width?: number
}

export interface TitleStyle {
  color?: string
  /** CSS font; default: the title font of the theme */
  font?: string
  /** Position over the plot area (default 'center') */
  align?: HAlign
}

const seg = new FloatBuffer(512)

const MINOR_TICK_LENGTH = 2

/** Pixel of each tick, on the center of a pixel so 1 px lines stay sharp */
function tickPixels(slot: AxisSlot, l: Layout): number[] {
  const p = projectAxis(slot.axis, l)
  return slot.ticks.ticks.map((t) => Math.round(p.toPx(t.value)) + 0.5)
}

/** The same color at half opacity */
function faded(css: string): string {
  const [r, g, b, a] = parseColor(css).map((v, i) => (i < 3 ? Math.round(v * 255) : v))
  return `rgba(${r},${g},${b},${a / 2})`
}

/** Grid lines (and bands) of the axes that want them below or above the data */
export function drawGrid(r: Renderer, l: Layout, above: boolean) {
  const { x, y, w, h } = l.plot
  const slots = l.slots.filter(({ axis }) => axis.grid && (axis.gridStyle.above ?? false) === above)
  if (slots.length === 0) return
  const pixels = new Map(slots.map((s) => [s, tickPixels(s, l)]))

  const lines = (slot: AxisSlot, major: boolean) => {
    const px = pixels.get(slot)!
    slot.ticks.ticks.forEach((t, i) => {
      if (t.major !== major) return
      if (slot.axis.horizontal) seg.push4(px[i], y, px[i], y + h)
      else seg.push4(x, px[i], x + w, px[i])
    })
  }
  const styled = (slot: AxisSlot, major: boolean, st: GridLineStyle, color: string) => {
    seg.reset()
    lines(slot, major)
    const width = st.width === undefined ? 1 : Math.max(1, Math.round(st.width * l.dpr))
    // lines of an even number of pixels are sharp on the border between two pixels
    if (width % 2 === 0) for (let i = slot.axis.horizontal ? 0 : 1; i < seg.length; i += 2) seg.data[i] -= 0.5
    r.segments(seg.data, seg.length / 4, st.color ?? color, width, st.dash?.map((v) => v * l.dpr))
  }

  for (const slot of slots) drawBands(r, l, slot)
  for (const slot of slots) {
    const minor = slot.axis.gridStyle.minor
    if (minor) styled(slot, false, minor === true ? {} : minor, l.theme.gridMinor ?? faded(l.theme.grid))
  }
  // lines of the default style go into one call
  const plain = slots.filter(({ axis: { gridStyle: g } }) => !g.color && !g.width && !g.dash)
  for (const slot of slots) if (!plain.includes(slot)) styled(slot, true, slot.axis.gridStyle, l.theme.grid)
  seg.reset()
  for (const slot of plain) lines(slot, true)
  r.segments(seg.data, seg.length / 4, l.theme.grid, 1)
}

/** Fill the spaces between major ticks alternately */
function drawBands(r: Renderer, l: Layout, slot: AxisSlot) {
  const { axis, ticks } = slot
  const fill = axis.gridStyle.fill
  if (!fill) return
  const colors = typeof fill === 'string' ? [fill, ''] : fill
  const { x, y, w, h } = l.plot
  const project = projectAxis(axis, l)
  const major = ticks.ticks.filter((t) => t.major)
  if (major.length === 0) return
  const first = major[0].index ?? 0
  // band i starts at tick i; the one before the first tick starts at the edge of the plot
  const starts = [{ value: axis.min, index: first - 1 }, ...major.map((t, i) => ({ value: t.value, index: t.index ?? i }))]
  starts.forEach((s, i) => {
    const color = colors[((s.index % 2) + 2) % 2]
    if (!color) return
    const a = Math.round(project.toPx(s.value)), b = Math.round(project.toPx(starts[i + 1]?.value ?? axis.max))
    const from = Math.min(a, b), size = Math.abs(b - a)
    if (size > 0) axis.horizontal ? r.fillRect(from, y, size, h, color) : r.fillRect(x, from, w, size, color)
  })
}

function drawFrame(r: Renderer, l: Layout, frame: boolean | FrameStyle) {
  if (frame === false) return
  const f: FrameStyle = frame === true ? {} : frame
  const { x, y, w, h } = l.plot, width = (f.width ?? 1) * l.dpr
  const L = x + width / 2, T = y + width / 2
  const R = x + w - width / 2, B = y + h - width / 2
  // sides without a neighbor reach to the very corner
  const on = (e: Edge) => f[e] !== false
  seg.reset()
  if (on('top')) seg.push4(on('left') ? L : x, T, on('right') ? R : x + w, T)
  if (on('right')) seg.push4(R, on('top') ? T : y, R, on('bottom') ? B : y + h)
  if (on('bottom')) seg.push4(on('right') ? R : x + w, B, on('left') ? L : x, B)
  if (on('left')) seg.push4(L, on('bottom') ? B : y + h, L, on('top') ? T : y)
  if (seg.length > 0) r.segments(seg.data, seg.length / 4, f.color ?? l.theme.axis, width)
}

/** Frame around the plot area, axis lines, tick marks, tick labels, axis labels and title */
export function drawAxes(r: Renderer, text: TextSurface, l: Layout, plot: Plot) {
  const { x, y, w, h } = l.plot
  const th = l.theme, d = l.dpr
  const { frame } = plot
  drawFrame(r, l, frame)

  /** Thickness of the axes on top, which notes of vertical axes have to stay clear of */
  const above = l.slots.reduce((s, { axis, size }) => s + (axis.edge === 'top' ? size : 0), 0)
  for (const slot of l.slots) {
    const { axis } = slot
    if (slot.size === 0) continue
    const px = tickPixels(slot, l)
    const color = axis.color ?? th.text, font = tickFont(axis, th)
    // position of the axis line, and the direction pointing away from the plot area
    const dir = axis.edge === 'left' || axis.edge === 'top' ? -1 : 1
    const at = (axis.edge === 'left' ? x : axis.edge === 'right' ? x + w : axis.edge === 'top' ? y : y + h) + dir * slot.offset * d
    const outer = at + dir * slot.size * d
    seg.reset()
    const framed = frame === true || (frame !== false && frame[axis.edge] !== false)
    if (slot.offset > 0 || (axis.color && framed)) {
      // whole pixels: on top of the frame, or just outside of the previous axis
      const c = at + (slot.offset > 0 ? dir : -dir) * 0.5 * d
      if (axis.horizontal) seg.push4(x, c, x + w, c)
      else seg.push4(c, y, c, y + h)
    }
    slot.ticks.ticks.forEach((t, i) => {
      const p = px[i]
      if (axis.tickMarks) {
        const end = at + dir * (t.major ? TICK_LENGTH : MINOR_TICK_LENGTH) * d
        if (axis.horizontal) seg.push4(p, at, p, end)
        else seg.push4(at, p, end, p)
      }
      if (t.label && axis.tickLabels) drawTickLabel(text, th, slot, t.label, p, at, dir, d)
    })
    r.segments(seg.data, seg.length / 4, axis.color ?? th.axis, d)

    if (slot.ticks.note && axis.tickLabels) {
      const st: TextStyle = { color, font }
      if (axis.horizontal) {
        const low = measureLabels(slot, th) * d
        putText(text, th, slot.ticks.note, x + w, at + dir * (TICK_PAD_Y + NOTE_GAP_X) * d + dir * low, { ...st, h: 'right', v: dir > 0 ? 'top' : 'bottom' })
      } else {
        // the first axis is close to the labels of the axes on top
        const up = slot.offset > 0 ? 0 : above
        putText(text, th, slot.ticks.note, at + dir * TICK_PAD_X * d, y - (up + NOTE_GAP_Y) * d, { ...st, h: dir > 0 ? 'left' : 'right', v: 'bottom' })
      }
    }
    if (axis.label) {
      const st: TextStyle = { color, font: labelFont(axis, th), h: 'center' }
      if (axis.horizontal) putText(text, th, axis.label, x + w / 2, outer - dir * 5.5 * d, { ...st, v: dir > 0 ? 'bottom' : 'top' })
      else {
        const half = measureText(axis.label, labelFont(axis, th)).height / 2
        putText(text, th, axis.label, outer - dir * (6.5 + half) * d, y + h / 2, { ...st, v: 'middle', rotation: dir > 0 ? 90 : -90 })
      }
    }
  }

  const { align = 'center', color } = plot.titleStyle
  const tx = align === 'left' ? x : align === 'right' ? x + w : x + w / 2
  let ty = 8
  if (plot.title) {
    const font = titleFont(plot, th)
    putText(text, th, plot.title, tx, ty * d, { h: align, v: 'top', color, font })
    ty += measureText(plot.title, font).height + 4
  }
  if (plot.subtitle) putText(text, th, plot.subtitle, tx, ty * d, { h: align, v: 'top', color, font: subtitleFont(th) })
}

/** Height of the row of tick labels in CSS pixels */
function measureLabels(slot: AxisSlot, th: PlotTheme): number {
  const { axis } = slot
  let height = 0
  for (const t of slot.ticks.ticks) {
    if (t.label) height = Math.max(height, rotatedSize(measureText(t.label, tickFont(axis, th)), axis.tickRotation).height)
  }
  return height
}

function drawTickLabel(text: TextSurface, th: PlotTheme, slot: AxisSlot, label: string, p: number, at: number, dir: number, d: number) {
  const { axis } = slot
  const st: TextStyle = { color: axis.color ?? th.text, font: tickFont(axis, th) }
  const pad = axis.horizontal ? TICK_PAD_Y : TICK_PAD_X
  const angle = axis.tickRotation
  if (!angle) {
    if (axis.horizontal) putText(text, th, label, p, at + dir * pad * d, { ...st, h: 'center', v: dir > 0 ? 'top' : 'bottom' })
    else putText(text, th, label, at + dir * pad * d, p, { ...st, h: dir > 0 ? 'left' : 'right', v: 'middle' })
    return
  }
  const size = measureText(label, st.font!)
  const rad = (angle * Math.PI) / 180, sin = Math.sin(rad), cos = Math.cos(rad)
  // Which end of the text is at the tick: the one that makes the text run away from the plot.
  // Text along the axis is centered instead.
  const away = axis.horizontal ? sin * dir : cos * dir
  const along = Math.abs(away) < 0.09
  const h: HAlign = along ? 'center' : away > 0 ? 'left' : 'right'
  const gap = pad + (axis.horizontal ? Math.abs(cos) : Math.abs(sin)) * size.height / 2
  const pos = at + dir * gap * d
  if (axis.horizontal) putText(text, th, label, p, pos, { ...st, h, v: 'middle', rotation: angle })
  else putText(text, th, label, pos, p, { ...st, h, v: 'middle', rotation: angle })
}
