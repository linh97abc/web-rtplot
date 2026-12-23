import { FixedTicks, LinearTicks, SignalSeries } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Custom ticks'
export const category = 'Axes'
export const order = 140
export const description = 'Named and rotated ticks, a fixed interval with minor ticks, own formats and a limited number of ticks.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateColumns: '1fr 1fr', gridTemplateRows: '1fr 1fr' })
  const cell = () => host.appendChild(document.createElement('div'))
  const wave = (n: number, scale: number) => Float32Array.from({ length: n }, (_, i) => scale * (0.55 + 0.4 * Math.sin(i / 9)))

  const named = ctx.createPlot(cell(), {
    title: 'FixedTicks, labels rotated by 40°', xPadding: 0.04,
    xAxis: { tickRotation: 40, ticks: new FixedTicks({ values: [0, 1, 2, 3, 4, 5], labels: ['Hanoi', 'Hai Phong', 'Da Nang', 'Nha Trang', 'Ho Chi Minh City', 'Can Tho'] }) },
  })
  named.add(new SignalSeries({ color: '#1f77b4', ys: [29, 31, 33, 32, 35, 34], lineWidth: 2 }))

  const interval = ctx.createPlot(cell(), {
    title: 'Every 45°, minor ticks every 15°; Y in percent',
    xAxis: { ticks: new LinearTicks({ interval: 45, minor: 3, format: (v) => v + '°' }) },
    yAxis: { ticks: new LinearTicks({ minor: true, format: (v) => Math.round(v * 100) + ' %' }) },
  })
  interval.add(new SignalSeries({ color: '#2ca02c', ys: wave(361, 1) }))

  const dense = ctx.createPlot(cell(), {
    title: 'Dense X labels at -90°, at most 3 on Y',
    xAxis: { tickRotation: -90, ticks: new LinearTicks({ spacing: 22, format: (v) => v.toFixed(1) + ' km' }) },
    yAxis: { ticks: new LinearTicks({ maxCount: 3 }) },
  })
  dense.add(new SignalSeries({ color: '#d62728', ys: wave(400, 50) }))

  const bare = ctx.createPlot(cell(), {
    title: 'No labels on Y, no tick marks on X, larger font',
    xLabel: 'Sample',
    xAxis: { tickMarks: false, tickFont: '15px system-ui, sans-serif', labelFont: 'bold 16px system-ui, sans-serif' },
    yAxis: { tickLabels: false, label: 'Arbitrary units' },
  })
  bare.add(new SignalSeries({ color: '#9467bd', ys: wave(400, 50) }))
}
