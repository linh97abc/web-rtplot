import type { Axis } from '../axes/Axis.js'
import type { Plot } from '../Plot.js'
import { nearestPoint, type NearestOptions, type PlotHit } from './nearest.js'

export interface HoverTooltipOptions extends NearestOptions {
  /** Text to show; may have several lines. Return '' for none. Default: name, x and y. */
  format?: (hit: PlotHit) => string
  /** Ring around the point (default true) */
  highlight?: boolean
  /** Called when the point under the mouse changes; null = none */
  onChange?: (hit: PlotHit | null) => void
}

/**
 * Shows the value of the data point under the mouse: `new HoverTooltip(plot)`.
 * Only on screen, not in exported images. Removed together with the plot, or earlier with destroy().
 */
export class HoverTooltip {
  /** The point currently shown */
  hit: PlotHit | null = null
  options: HoverTooltipOptions
  private plot: Plot
  private box: HTMLDivElement
  private ring: HTMLDivElement
  private off: (() => void)[]

  constructor(plot: Plot, options: HoverTooltipOptions = {}) {
    this.plot = plot
    this.options = options
    this.ring = document.createElement('div')
    Object.assign(this.ring.style, {
      position: 'absolute', left: '-6px', top: '-6px', width: '12px', height: '12px', boxSizing: 'border-box',
      display: 'none', pointerEvents: 'none', borderRadius: '50%', border: '2px solid',
    })
    this.box = document.createElement('div')
    Object.assign(this.box.style, {
      position: 'absolute', left: '0', top: '0', display: 'none', pointerEvents: 'none', whiteSpace: 'pre',
      padding: '4px 7px', borderRadius: '4px', border: '1px solid', boxShadow: '0 1px 4px rgba(0,0,0,0.25)',
    })
    plot.container.append(this.ring, this.box)
    // after every draw: the data or the axes may have moved under a mouse that stays still
    this.off = [plot.onRender(() => this.update()), plot.interaction.onDestroy(() => this.destroy())]
  }

  destroy() {
    for (const f of this.off) f()
    this.box.remove()
    this.ring.remove()
  }

  private update() {
    const { plot, options } = this
    const m = plot.interaction.mouse
    const hit = m && !plot.interaction.dragging ? nearestPoint(plot, m.x, m.y, options) : null
    if (hit?.item !== this.hit?.item || hit?.index !== this.hit?.index) options.onChange?.(hit)
    this.hit = hit
    const text = hit ? (options.format ?? this.describe)(hit) : ''
    const show = (el: HTMLElement, on: boolean) => {
      if ((el.style.display === 'none') === on) el.style.display = on ? 'block' : 'none'
    }
    show(this.ring, hit !== null && options.highlight !== false)
    show(this.box, text !== '')
    if (!hit) return
    const { theme, width, height, dpr } = plot.layout
    this.ring.style.borderColor = hit.item.color
    this.ring.style.transform = `translate(${hit.px}px,${hit.py}px)`
    if (!text) return
    if (this.box.textContent !== text) this.box.textContent = text
    Object.assign(this.box.style, { font: theme.font, color: theme.text, background: theme.background, borderColor: hit.item.color, lineHeight: '1.35' })
    // above and to the right of the point, or on the other side where there is no room
    const w = this.box.offsetWidth, h = this.box.offsetHeight, gap = 10
    const x = hit.px + gap + w <= width / dpr ? hit.px + gap : Math.max(0, hit.px - gap - w)
    const y = hit.py - gap - h >= 0 ? hit.py - gap - h : Math.min(height / dpr - h, hit.py + gap)
    this.box.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`
  }

  private describe = (hit: PlotHit) => {
    const { plot } = this
    const fmt = (a: Axis, v: number) => plot.layout.slots.find((s) => s.axis === a)?.ticks.format(v) ?? String(v)
    const at = `x = ${fmt(hit.item.xAxis ?? plot.xAxis, hit.x)}\ny = ${fmt(hit.item.yAxis ?? plot.yAxis, hit.y)}`
    return hit.item.name ? `${hit.item.name}\n${at}` : at
  }
}
