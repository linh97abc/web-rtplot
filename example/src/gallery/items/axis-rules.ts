import { SignalSeries, SquareUnits, keepAuto, limitBounds, limitSpan, lockLimits, type Plot } from 'rtplot'
import type { GalleryContext } from '../index'

export const title = 'Axis rules'
export const category = 'Interaction'
export const order = 330
export const description = 'Pan and zoom each plot: rules keep the axes within limits.'

export function setup(host: HTMLElement, ctx: GalleryContext) {
  Object.assign(host.style, { display: 'grid', gridTemplateColumns: '1fr 1fr', gridTemplateRows: '1fr 1fr' })
  const n = 5000
  const ys = new Float32Array(n)
  for (let i = 0; i < n; i++) ys[i] = Math.sin(i / 100) * (0.3 + i / n) + (Math.random() - 0.5) * 0.1

  const add = (name: string, rules: (p: Plot) => Plot['rules']) => {
    const plot = ctx.createPlot(host.appendChild(document.createElement('div')), { title: name })
    plot.add(new SignalSeries({ name, color: '#1f77b4', ys, sampleRate: 1000 }))
    plot.rules.push(...rules(plot))
    return plot
  }
  add('X stays in 0…5, zoom between 0.1 and 5', (p) => [
    limitSpan(p.xAxis, { min: 0.1, max: 5 }),
    limitBounds(p.xAxis, { min: 0, max: 5 }),
  ])
  add('Y is locked to −2…2', (p) => [lockLimits(p.yAxis, -2, 2)])
  add('Y always fits what is in view', () => [keepAuto()])

  // a circle: round at any size and zoom
  const circle = add('Equal units on both axes', () => [new SquareUnits()])
  circle.clear()
  const m = 361, xs = new Float64Array(m)
  const upper = new Float64Array(m), lower = new Float64Array(m)
  for (let i = 0; i < m; i++) {
    const a = Math.PI * (1 - i / (m - 1))
    xs[i] = Math.cos(a)
    upper[i] = Math.sin(a)
    lower[i] = -Math.sin(a)
  }
  for (const y of [upper, lower]) circle.add(new SignalSeries({ name: 'Circle', color: '#d62728', xs, ys: y, lineWidth: 2, markers: false }))
}
