import { Arrow, Colormaps, PolarAxis, Scatter, type PolarAxisOptions } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Polar axis'
export const category = 'Polar and special axes'
export const order = 600
export const description = 'Circles and spokes that other items are placed on. axis.toXY() converts an angle and a radius to x and y; move the mouse to see the way back.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateColumns: '1fr 1fr', gridTemplateRows: '1fr 1fr' })
  const off = { visible: false, grid: false }
  const status = document.createElement('span')
  status.className = 'muted'
  ctx.toolbar.append(status)
  const make = (title: string, opts?: PolarAxisOptions) => {
    const plot = ctx.createPlot(host.appendChild(document.createElement('div')), { title, xAxis: off, yAxis: off, frame: false })
    const axis = plot.add(new PolarAxis(opts))
    plot.canvas.addEventListener('mousemove', (e) => {
      const { x, y } = plot.pxToData(e.offsetX, e.offsetY)
      const p = axis.toPolar(x, y)
      status.textContent = `${title}: ${p.angle.toFixed(1)}°, radius ${p.radius.toFixed(2)}`
    })
    return { plot, axis }
  }

  const angles = Array.from({ length: 37 }, (_, i) => i * 10)
  const spiral = ({ plot, axis }: ReturnType<typeof make>) => plot.add(new Scatter({
    ...axis.toArrays(angles, angles.map((a) => a / 360)), lineWidth: 0, markerSize: 9, colors: angles.map((a) => Colormaps.turbo.color(a / 360)),
  }))
  spiral(make('Default'))
  // 0° at the top, clockwise
  spiral(make('Compass', {
    rotation: 90, clockwise: true, circles: 4, circleLabelAngle: 45, spokes: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'],
  }))

  const arrows = make('Arrows', { radius: 30, linePattern: 'dotted', color: '#888888', fillColor: 'rgba(31,119,180,0.08)' })
  for (const [angle, radius, color] of [[15, 10, '#1f77b4'], [120, 20, '#ff7f0e'], [240, 30, '#2ca02c']] as const) {
    const tip = arrows.axis.toXY(angle, radius)
    arrows.plot.add(new Arrow({ x1: 0, y1: 0, x2: tip.x, y2: tip.y, color, lineWidth: 4 }))
  }

  const styled = make('Every line has its own style', { radius: 20, circleLabelAngle: 72, spokeLength: 1.1 }).axis
  styled.setCircles([5, 10, 15, 20], ['A', 'B', 'C', 'D'])
  styled.setSpokes(['alpha', 'beta', 'gamma', 'delta', 'epsilon'])
  styled.circles.forEach((c, i) => Object.assign(c, { lineColor: Colormaps.viridis.color(0.2 + i / 5), lineWidth: 2, linePattern: 'dashed' }))
  const colors = ['#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd']
  styled.spokes.forEach((s, i) => Object.assign(s, { lineColor: colors[i], lineWidth: 4, labelColor: colors[i], labelFont: '600 15px system-ui, sans-serif' }))
}
