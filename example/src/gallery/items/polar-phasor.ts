import { Legend, Phasor, PolarAxis, type PhasorPoint } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Phasor'
export const category = 'Polar and special axes'
export const order = 615
export const description = 'Arrows from the center of a polar axis. On the right, voltages and currents of three phases, turning.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateColumns: '1fr 1fr' })
  const off = { visible: false, grid: false }
  const make = (title: string, axis: PolarAxis) => {
    const plot = ctx.createPlot(host.appendChild(document.createElement('div')), { title, xAxis: off, yAxis: off, frame: false })
    plot.add(axis)
    return plot
  }

  const fixed = new PolarAxis({ radius: 30 })
  const plot = make('Two groups', fixed)
  plot.add(new Phasor({ name: 'First', axis: fixed, color: '#1f77b4', points: [{ angle: 15, radius: 10 }, { angle: 120, radius: 20 }, { angle: 240, radius: 30 }] }))
  plot.add(new Phasor({
    name: 'Second', axis: fixed, color: '#ff7f0e', labelFont: '600 13px system-ui, sans-serif',
    points: [{ angle: 35, radius: 20, label: 'Alpha' }, { angle: 140, radius: 25, label: 'Beta' }, { angle: 260, radius: 20, label: 'Gamma' }],
  }))

  plot.add(new Legend({ edge: 'bottom' }))

  const axis = new PolarAxis({ radius: 300, circles: [100, 200, 300] })
  const live = make('Three phases', axis)
  const phases = (label: string, radius: number): PhasorPoint[] =>
    ['#d62728', '#bcbd22', '#1f77b4'].map((color, i) => ({ angle: i * 120, radius, color, label: `${label}${i + 1}` }))
  const u = live.add(new Phasor({ axis, points: phases('U', 230), lineWidth: 3 }))
  const i = live.add(new Phasor({ axis, points: phases('I', 120) }))
  let frame = 0
  const step = (now: number) => {
    const t = now / 1000
    for (let k = 0; k < 3; k++) {
      u.points[k].angle = t * 20 + k * 120
      i.points[k].angle = t * 20 + k * 120 - 30 - 15 * Math.sin(t * 0.8)
      i.points[k].radius = 120 + 30 * Math.sin(t * 0.5 + k)
    }
    u.update()
    i.update()
    frame = requestAnimationFrame(step)
  }
  frame = requestAnimationFrame(step)
  return () => cancelAnimationFrame(frame)
}
