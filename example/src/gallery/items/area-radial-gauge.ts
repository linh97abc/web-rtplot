import { Legend, RadialGauge, type GaugeMode, type RadialGaugeOptions } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Radial gauges'
export const category = 'Areas and matrices'
export const order = 466
export const description =
  'One ring per value. Top left: live values on a fixed scale. The others show negative values, parts of one ring, and a dial with a smaller angular range.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateColumns: '1fr 1fr', gridTemplateRows: '1fr 1fr' })
  const off = { visible: false, grid: false }
  const make = (title: string, opts: RadialGaugeOptions, legend = true) => {
    const plot = ctx.createPlot(host.appendChild(document.createElement('div')), { title, xAxis: off, yAxis: off, frame: false })
    const gauge = plot.add(new RadialGauge(opts))
    if (legend) plot.add(new Legend({ edge: 'right' }))
    return gauge
  }
  const load = make('CPU load (live)', {
    gauges: ['#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd'].map((color, i) => ({ value: 0, label: `Core ${i + 1}`, color })),
    min: 0, max: 100, angularRange: 270, startAngle: 180, labels: (g) => `${g.value.toFixed(0)}%`,
  })
  make('Positive and negative', {
    gauges: [
      { value: 100, label: 'Solar', color: '#ff7f0e' }, { value: 80, label: 'Wind', color: '#17becf' }, { value: -65, label: 'Export', color: '#d62728' },
      { value: 45, label: 'Grid', color: '#7f7f7f' }, { value: -20, label: 'Battery', color: '#2ca02c' },
    ],
    angularRange: 300,
  })
  make('Parts of a whole', {
    gauges: [
      { value: 42, label: 'Photos', color: '#1f77b4' }, { value: 27, label: 'Apps', color: '#ff7f0e' },
      { value: 14, label: 'Mail', color: '#2ca02c' }, { value: 9, label: 'System', color: '#9467bd' },
    ],
    mode: 'single', max: 128, centerText: '92 of 128 GB',
  })
  const dial = make('Dial (live)', {
    gauges: [{ value: 0, color: '#2ca02c' }],
    max: 8000, startAngle: -120, angularRange: 240, hole: 0.75, caps: 'flat', labels: 'none', centerFont: '600 22px system-ui, sans-serif',
  }, false)

  const select = ctx.toolbar.appendChild(document.createElement('select'))
  for (const m of ['stacked', 'sequential', 'single'] satisfies GaugeMode[]) select.add(new Option(m))
  select.onchange = () => {
    load.mode = select.value as GaugeMode
    load.max = load.mode === 'stacked' ? 100 : 500
    load.update()
  }
  const check = (label: string, on: boolean, fn: (v: boolean) => void) => {
    const l = ctx.toolbar.appendChild(document.createElement('label'))
    const c = l.appendChild(document.createElement('input'))
    c.type = 'checkbox'
    c.checked = on
    c.onchange = () => {
      fn(c.checked)
      load.update()
    }
    l.append(' ' + label)
  }
  check('Inside out', true, (v) => (load.order = v ? 'inside-out' : 'outside-in'))
  check('Clockwise', true, (v) => (load.clockwise = v))
  check('Labels', true, (v) => (load.labels = v ? (g) => `${g.value.toFixed(0)}%` : 'none'))
  check('Background', true, (v) => (load.backgroundOpacity = v ? 0.15 : 0))
  check('Round ends', true, (v) => (load.caps = v ? 'round' : 'flat'))

  const values = new Float64Array(5)
  let frame = 0
  const step = (now: number) => {
    const t = now / 1000
    for (let i = 0; i < values.length; i++) values[i] = 50 + 48 * Math.sin(t * (0.3 + i * 0.17) + i)
    load.setValues(values)
    const speed = 4000 + 3500 * Math.sin(t * 0.8)
    Object.assign(dial.gauges[0], { value: speed, color: speed > 6500 ? '#d62728' : speed > 5000 ? '#ff7f0e' : '#2ca02c' })
    dial.centerText = `${(Math.round(speed / 10) * 10).toFixed(0)} rpm`
    dial.update()
    frame = requestAnimationFrame(step)
  }
  step(performance.now())
  return () => cancelAnimationFrame(frame)
}
