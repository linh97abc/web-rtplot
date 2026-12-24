import { LineSegment, PolarAxis, Scatter, type PolarArrays } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Live polar scan'
export const category = 'Polar and special axes'
export const order = 605
export const description = '20,000 distances per turn, new ones written on every frame. Zoom and pan while it runs, double-click to go back.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  const off = { visible: false, grid: false }
  const plot = ctx.createPlot(host, { title: 'Live polar scan', xAxis: off, yAxis: off, frame: false })
  const axis = plot.add(new PolarAxis({ radius: 10, rotation: 90, clockwise: true, spokes: 12 }))

  const n = 20_000
  const angles = Float64Array.from({ length: n }, (_, i) => (i / n) * 360)
  const radii = new Float64Array(n).fill(NaN)
  // written again on every frame, without allocating
  const at: PolarArrays = axis.toArrays(angles, radii)
  const scan = plot.add(new Scatter({ ...at, color: '#2ca02c', lineWidth: 0, markerSize: 2.5 }))
  const beam = plot.add(new LineSegment({ x1: 0, y1: 0, x2: 0, y2: 0, color: '#2ca02c', lineWidth: 2, autoscale: false }))

  const distance = (angle: number, t: number) => {
    const a = (angle * Math.PI) / 180
    const wall = 8 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)) * 1.3)
    const d = (((angle - t * 12) % 360) + 360) % 360 // somebody walking around
    return (d < 14 ? 4 + 0.5 * Math.cos(((d - 7) / 7) * 1.5) : wall) + (Math.random() - 0.5) * 0.15
  }
  let i = 0, frame = 0, last = performance.now()
  const step = (now: number) => {
    // one turn takes 3 seconds
    for (let k = Math.min(n, Math.round(((now - last) / 3000) * n)); k > 0; k--) {
      radii[i] = distance(angles[i], now / 1000)
      i = (i + 1) % n
    }
    last = now
    axis.toArrays(angles, radii, at)
    scan.update()
    const tip = axis.toXY(angles[i], axis.radius)
    beam.x2 = tip.x
    beam.y2 = tip.y
    frame = requestAnimationFrame(step)
  }
  frame = requestAnimationFrame(step)
  return () => cancelAnimationFrame(frame)
}
