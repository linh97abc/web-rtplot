import { DateTimeTicks, SignalSeries } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Date and time'
export const category = 'Axes'
export const order = 110
export const description =
  'Ticks at round dates and times at every zoom level, from years down to microseconds: zoom with the wheel or pick a range. The lower plot uses UTC and labels of its own.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateRows: '1fr 1fr' })
  const hour = 3600e3, day = 24 * hour, year = 365.25 * day

  // one value per hour over 12 years: seasons, days and noise
  const start = new Date(2014, 0, 1).getTime(), n = Math.round((12 * year) / hour)
  const ys = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const t = (i * hour) / day
    ys[i] = 14 - 11 * Math.cos((2 * Math.PI * (t - 20)) / 365.25) - 4 * Math.cos((2 * Math.PI * (t - 0.1)) % (2 * Math.PI)) + (Math.random() - 0.5) * 3
  }
  const series = () => new SignalSeries({ name: 'Temperature', color: '#1f77b4', ys, sampleRate: 1 / hour, xOffset: start })

  const top = ctx.createPlot(host.appendChild(document.createElement('div')), {
    title: 'Local time', yLabel: 'Temperature (°C)',
    xAxis: { ticks: new DateTimeTicks({ minor: true }) },
  })
  top.add(series())

  const bottom = ctx.createPlot(host.appendChild(document.createElement('div')), {
    title: 'UTC, own format', yLabel: 'Temperature (°C)',
    xAxis: {
      ticks: new DateTimeTicks({
        utc: true,
        spacing: 110,
        format: (d, step) => (step.unit === 'year' || step.unit === 'month' || step.unit === 'day'
          ? d.toISOString().slice(0, 10)
          : d.toISOString().slice(5, 19).replace('T', ' ')),
      }),
    },
  })
  bottom.add(series())

  const center = new Date(2026, 0, 1).getTime() - year
  for (const [label, span] of [['All', 0], ['1 year', year], ['1 month', 30 * day], ['1 week', 7 * day], ['1 day', day], ['10 minutes', hour / 6], ['1 second', 1000], ['1 ms', 1]] as const) {
    const b = ctx.toolbar.appendChild(document.createElement('button'))
    b.textContent = label
    b.onclick = () => {
      for (const p of [top, bottom]) {
        if (span === 0) p.autoScale()
        else p.setXLimits(center - span / 2, center + span / 2)
      }
    }
  }
}
