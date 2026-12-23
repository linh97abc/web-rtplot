import { ColorBar, Heatmap, Multiplot, SignalSeries } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Multiplot: grid with spans'
export const category = 'Multiplot'
export const order = 481
export const description =
  'A map with profiles along both sides: the top plot shares its X axis and the right plot its Y axis with the map. The bottom plot spans both columns. Drag the lines between the plots.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  const multi = new Multiplot(host, {
    cells: [{ row: 0, column: 0 }, { row: 1, column: 0 }, { row: 1, column: 1 }, { row: 2, column: 0, columnSpan: 2 }],
    rowHeights: [1, 2, 1], columnWidths: [3, 1], gap: 4, shareX: true, shareY: true,
    createPlot: ctx.createPlot, plot: (i) => ({ title: ['Sum of columns', '', '', 'All values in order'][i] }),
  })
  const [top, main, right, bottom] = multi.plots
  const columns = 90, rows = 60
  const values = Float64Array.from({ length: columns * rows }, (_, i) => {
    const x = i % columns, y = Math.floor(i / columns)
    return Math.exp(-(((x - 30) / 12) ** 2) - ((y - 20) / 9) ** 2) + 0.7 * Math.exp(-(((x - 65) / 8) ** 2) - ((y - 40) / 12) ** 2)
  })
  const map = main.add(new Heatmap({ values, columns, flipVertically: true, colormap: 'magma' }))
  main.add(new ColorBar({ source: map, edge: 'left' }))
  const cols = new Float64Array(columns), rowSums = new Float64Array(rows)
  values.forEach((v, i) => {
    cols[i % columns] += v
    rowSums[Math.floor(i / columns)] += v
  })
  top.add(new SignalSeries({ color: '#1f77b4', ys: cols }))
  right.add(new SignalSeries({ color: '#d62728', ys: rowSums, vertical: true }))
  bottom.add(new SignalSeries({ color: '#2ca02c', ys: values }))
  return () => multi.destroy()
}
