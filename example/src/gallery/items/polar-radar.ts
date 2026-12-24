import { Legend, Radar } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Radar'
export const category = 'Polar and special axes'
export const order = 610
export const description = 'Each series is a closed shape with one corner per spoke. The one on the right changes all the time.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateColumns: '1fr 1fr' })
  const off = { visible: false, grid: false }
  const make = (title: string, radar: Radar) => {
    const plot = ctx.createPlot(host.appendChild(document.createElement('div')), { title, xAxis: off, yAxis: off, frame: false })
    plot.add(new Legend({ edge: 'bottom' }))
    return plot.add(radar)
  }
  const drivers = make('Straight grid', new Radar({
    series: [
      { name: 'Sebastian', values: [78, 83, 84, 76, 43], color: '#1f77b4' },
      { name: 'Fernando', values: [100, 50, 70, 60, 90], color: '#ff7f0e' },
    ],
    labels: ['Wins', 'Poles', 'Podiums', 'Points', 'DNFs'],
  }))

  const n = 8
  const live = make('Round grid, live', new Radar({
    series: [
      { name: 'Now', values: new Float64Array(n), color: '#2ca02c' },
      { name: 'Limit', values: new Array(n).fill(80), color: '#d62728', fillColor: '', linePattern: 'dashed' },
    ],
    labels: Array.from({ length: n }, (_, i) => `Motor ${i + 1}`),
    radius: 100, // fixed, so the scale stays the same
    grid: 'round',
    axis: { circles: [20, 40, 60, 80, 100] },
  }))
  const values = live.series[0].values as Float64Array

  const straight = document.createElement('input')
  straight.type = 'checkbox'
  straight.checked = true
  straight.onchange = () => {
    drivers.grid = straight.checked ? 'straight' : 'round'
    drivers.update()
  }
  const label = document.createElement('label')
  label.append(straight, ' Straight grid on the left')
  ctx.toolbar.append(label)

  let frame = 0
  const step = (now: number) => {
    const t = now / 1000
    for (let i = 0; i < n; i++) values[i] = 55 + 20 * Math.sin(t * (0.7 + i * 0.13) + i) + 12 * Math.sin(t * 2.3 + i * 2)
    live.update()
    frame = requestAnimationFrame(step)
  }
  frame = requestAnimationFrame(step)
  return () => cancelAnimationFrame(frame)
}
