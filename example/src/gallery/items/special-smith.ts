import { Marker, Scatter, SmithChart, TextLabel } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Smith chart'
export const category = 'Polar and special axes'
export const order = 630
export const description = 'Impedances on the plane of the reflection coefficient. Drag the red marker to read the impedance at any position.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  const off = { visible: false, grid: false }
  const plot = ctx.createPlot(host, { title: 'Matching a load', xAxis: off, yAxis: off, frame: false })
  const smith = plot.add(new SmithChart({ resistanceColor: 'rgba(31,119,180,0.45)', reactanceColor: 'rgba(214,39,40,0.35)' }))

  // from the load to the center: first a series inductor, then a parallel capacitor
  const load = { r: 0.2, x: -0.5 }, reactance = 0.4
  const r: number[] = [], x: number[] = []
  for (let k = 0; k <= 50; k++) {
    r.push(load.r)
    x.push(load.x + ((reactance - load.x) * k) / 50)
  }
  const y0 = -reactance / (load.r ** 2 + reactance ** 2) // susceptance; the conductance is 1
  for (let k = 0; k <= 50; k++) {
    const b = y0 * (1 - k / 50)
    r.push(1 / (1 + b * b))
    x.push(-b / (1 + b * b))
  }
  plot.add(new Scatter({ name: 'Path', ...smith.toXYArrays(r, x), marker: 'none', lineWidth: 2.5, color: '#2ca02c' }))

  const at = smith.toXY(load.r, load.x)
  const label = plot.add(new TextLabel({ ...at, text: '', color: '#d62728', font: '600 13px system-ui, sans-serif', offsetX: 10, offsetY: -6 }))
  const show = (px: number, py: number) => {
    const z = smith.fromXY(px, py)
    label.text = `${z.resistance.toFixed(2)} ${z.reactance < 0 ? '-' : '+'} j${Math.abs(z.reactance).toFixed(2)}`
    label.x = px
    label.y = py
  }
  plot.add(new Marker({ ...at, color: '#d62728', size: 12, draggable: true, onDrag: show }))
  show(at.x, at.y)
}
