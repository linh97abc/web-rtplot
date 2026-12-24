import { Coxcomb, Legend } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Coxcomb'
export const category = 'Polar and special axes'
export const order = 620
export const description = 'Slices of equal angle whose radius shows the value. Click a slice on the left to make it grow.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateColumns: '1fr 1fr' })
  const off = { visible: false, grid: false }
  const make = (title: string, coxcomb: Coxcomb) => {
    const plot = ctx.createPlot(host.appendChild(document.createElement('div')), { title, xAxis: off, yAxis: off, frame: false })
    return { plot, coxcomb: plot.add(coxcomb) }
  }
  const { plot, coxcomb } = make('Coxcomb', new Coxcomb({
    slices: [
      { label: 'Red', value: 5, color: '#d62728' }, { label: 'Orange', value: 2, color: '#ff7f0e' }, { label: 'Gold', value: 8, color: '#e6b800' },
      { label: 'Green', value: 4, color: '#2ca02c' }, { label: 'Blue', value: 8, color: '#1f77b4' },
    ],
  }))
  plot.add(new Legend({ edge: 'bottom' }))
  plot.canvas.addEventListener('click', (e) => {
    const v = plot.viewOf(coxcomb)
    const i = coxcomb.sliceAt(e.offsetX * v.dpr, e.offsetY * v.dpr, v)
    if (i < 0) return
    coxcomb.slices[i].value++
    coxcomb.update()
  })

  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const rain = [42, 38, 51, 60, 72, 85, 96, 88, 70, 61, 55, 47]
  make('Rain per month, grid on top', new Coxcomb({
    slices: months.map((label, i) => ({ label, value: rain[i], color: 'rgba(23,190,207,0.55)' })),
    labels: (s) => `${s.label}\n${s.value} mm`, axisOnTop: true, axis: { linePattern: 'dotted', color: '#888888', circles: [25, 50, 75, 100] },
  }))
}
