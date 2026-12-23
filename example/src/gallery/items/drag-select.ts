import { BasePlottable, HoverTooltip, type DragHandle, type NearestHit, type PlottableStyle, type Range, type Renderer, type View } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Drag and select points'
export const category = 'Interaction'
export const order = 340
export const description =
  'Drag a point to move it; Escape while dragging puts it back. Shift + drag a rectangle to select points, then drag one of them to move them all.'

/** What an item has to provide: hit() to be dragged, pointsIn() to be selected, nearest() for tooltips */
class EditablePoints extends BasePlottable {
  readonly points: { x: number; y: number }[]
  selected = new Set<number>()

  constructor(points: { x: number; y: number }[], style: PlottableStyle) {
    super(style)
    this.points = points
    this.paddingX = this.paddingY = 0.1
  }

  private range(k: 'x' | 'y'): Range {
    const v = this.points.map((p) => p[k])
    return [Math.min(...v), Math.max(...v)]
  }
  getXRange() { return this.range('x') }
  getYRange() { return this.range('y') }

  draw(r: Renderer, v: View) {
    const px = new Float32Array(this.points.flatMap((p) => [v.xToPx(p.x), v.yToPx(p.y)]))
    r.polyline(px, this.points.length, this.color, 1.5 * v.dpr)
    const n = this.points.length
    const pick = (on: boolean) => this.points.flatMap((_, i) => (this.selected.has(i) === on ? [px[i * 2], px[i * 2 + 1]] : []))
    r.dots(px, n, v.theme.plotBackground, 7 * v.dpr)
    for (const [on, color] of [[false, this.color], [true, '#ff7f0e']] as const) {
      const d = pick(on)
      r.dots(new Float32Array(d), d.length / 2, color, 5.5 * v.dpr)
    }
  }

  nearest(px: number, py: number, v: View): NearestHit | null {
    let best: NearestHit | null = null
    this.points.forEach(({ x, y }, index) => {
      const sx = v.xToPx(x), sy = v.yToPx(y), distance = Math.hypot(sx - px, sy - py)
      if (!best || distance < best.distance) best = { index, x, y, px: sx, py: sy, distance }
    })
    return best
  }

  pointsIn(x: Range, y: Range): number[] {
    return this.points.flatMap((p, i) => (p.x >= x[0] && p.x <= x[1] && p.y >= y[0] && p.y <= y[1] ? [i] : []))
  }

  hit(px: number, py: number, v: View): DragHandle | null {
    const near = this.nearest(px, py, v)
    if (!near || near.distance > 9 * v.dpr) return null
    const moving = this.selected.has(near.index) ? [...this.selected] : [near.index]
    const before = moving.map((i) => ({ ...this.points[i] }))
    const move = (dx: number, dy: number) => moving.forEach((i, k) => (this.points[i] = { x: before[k].x + dx, y: before[k].y + dy }))
    return {
      cursor: 'move',
      drag: (e) => move(e.x - e.startX, e.y - e.startY),
      cancel: () => move(0, 0),
    }
  }
}

export function setup(host: HTMLElement, ctx: GalleryContext) {
  const plot = ctx.createPlot(host, { title: 'Editable curve', interaction: { bindings: { 'shift+left': 'select' } } })
  const points = Array.from({ length: 16 }, (_, i) => ({ x: i, y: Math.sin(i / 2) * 4 + (i % 3) }))
  const curve = plot.add(new EditablePoints(points, { name: 'Curve', color: '#1f77b4' }))
  // keep the axes still while points are moved
  plot.autoScale()
  plot.setXLimits(plot.xMin, plot.xMax)
  plot.setYLimits(plot.yMin, plot.yMax)

  const status = ctx.toolbar.appendChild(document.createElement('span'))
  status.className = 'muted'
  status.textContent = 'Nothing selected'
  plot.on('select', (e) => {
    curve.selected = new Set(e.items.find((i) => i.item === curve)?.indices)
    status.textContent = curve.selected.size ? `Selected: ${[...curve.selected].join(', ')}` : 'Nothing selected'
    plot.invalidate()
  })
  new HoverTooltip(plot, { highlight: false, format: (h) => `#${h.index}: ${h.x.toFixed(2)}, ${h.y.toFixed(2)}` })
}
