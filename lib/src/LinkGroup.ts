import type { Plot, AxisState } from './Plot.js'

export interface LinkAxes {
  x?: boolean
  y?: boolean
}

/**
 * Links plots so they pan/zoom together (like ScottPlot AxisLink).
 * Links only the X axis by default, the common case when comparing signals over time.
 */
export class LinkGroup {
  private members = new Map<Plot, { axes: { x: boolean; y: boolean }; off: () => void }>()
  private applying = false

  add(plot: Plot, axes: LinkAxes = { x: true }) {
    if (this.members.has(plot)) return
    const a = { x: axes.x ?? true, y: axes.y ?? false }
    const off = plot.onViewChange((st) => this.broadcast(plot, st))
    this.members.set(plot, { axes: a, off })
    // sync with the first member right away
    const first = this.members.keys().next().value
    if (first && first !== plot) plot.applyState(first.getState(), a)
  }

  remove(plot: Plot) {
    const m = this.members.get(plot)
    if (!m) return
    m.off()
    this.members.delete(plot)
  }

  clear() {
    for (const p of [...this.members.keys()]) this.remove(p)
  }

  private broadcast(source: Plot, st: AxisState) {
    if (this.applying) return
    const src = this.members.get(source)
    if (!src) return
    this.applying = true
    try {
      for (const [p, m] of this.members) {
        if (p === source) continue
        // only sync the axes that both plots have linked
        p.applyState(st, { x: m.axes.x && src.axes.x, y: m.axes.y && src.axes.y })
      }
    } finally {
      this.applying = false
    }
  }
}
