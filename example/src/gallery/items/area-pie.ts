import { Legend, Pie } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Pie and donut'
export const category = 'Areas and matrices'
export const order = 465
export const description = 'Pies stay round at any size of the plot. Click a slice to move it out.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateColumns: '1fr 1fr' })
  const slices = [
    { label: 'Chrome', value: 64, color: '#1f77b4' }, { label: 'Safari', value: 19, color: '#ff7f0e' },
    { label: 'Edge', value: 5, color: '#2ca02c' }, { label: 'Firefox', value: 3, color: '#d62728' }, { label: 'Other', value: 9, color: '#9467bd' },
  ]
  const off = { visible: false, grid: false }
  const make = (title: string, pie: Pie) => {
    const plot = ctx.createPlot(host.appendChild(document.createElement('div')), { title, xAxis: off, yAxis: off, frame: false })
    plot.add(pie)
    plot.canvas.addEventListener('click', (e) => {
      const v = plot.viewOf(pie)
      const i = pie.sliceAt(e.offsetX * v.dpr, e.offsetY * v.dpr, v)
      if (i < 0) return
      pie.slices[i].explode = pie.slices[i].explode ? 0 : 0.15
      pie.update()
    })
    return plot
  }
  make('Pie', new Pie({ slices: slices.map((s, i) => ({ ...s, explode: i === 1 ? 0.12 : 0 })), labels: (s, f) => `${s.label}\n${(f * 100).toFixed(0)}%`, labelDistance: 1.12 }))
  make('Donut', new Pie({ slices, donut: 0.55, rotation: 90, labels: 'percent', centerText: 'Browsers' })).add(new Legend({ edge: 'bottom' }))
}
