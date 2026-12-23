import type { Axis } from './axes/Axis.js'
import type { Plot } from './Plot.js'

export interface LinkAxes {
  /** true = the primary axis; or one or more particular axes of the plot */
  x?: boolean | Axis | readonly Axis[]
  y?: boolean | Axis | readonly Axis[]
}

interface Member {
  x: readonly Axis[]
  y: readonly Axis[]
  off: () => void
}

function resolve(which: boolean | Axis | readonly Axis[], primary: Axis): readonly Axis[] {
  if (typeof which === 'boolean') return which ? [primary] : []
  return 'length' in which ? which : [which]
}

/**
 * Links plots so they pan/zoom together (like ScottPlot AxisLink).
 * Links only the X axis by default, the common case when comparing signals over time.
 * With several axes per plot, the first ones are linked with each other, then the second ones, etc.
 */
export class LinkGroup {
  private members = new Map<Plot, Member>()

  add(plot: Plot, axes: LinkAxes = { x: true }) {
    if (this.members.has(plot)) return
    const off = plot.onViewChange(() => this.broadcast(plot))
    const m: Member = { x: resolve(axes.x ?? true, plot.xAxis), y: resolve(axes.y ?? false, plot.yAxis), off }
    // sync with the first member right away
    const first = this.members.values().next().value
    this.members.set(plot, m)
    if (first) this.copy(first, plot, m)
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

  private broadcast(source: Plot) {
    const src = this.members.get(source)
    if (!src) return
    for (const [p, m] of this.members) if (p !== source) this.copy(src, p, m)
  }

  /** Does not emit a view change on the target, so there are no loops */
  private copy(from: Member, plot: Plot, to: Member) {
    for (const dir of ['x', 'y'] as const) {
      // only the axes that both plots have linked
      for (let i = 0; i < Math.min(from[dir].length, to[dir].length); i++) {
        const a = from[dir][i], b = to[dir][i]
        b.min = a.min
        b.max = a.max
        b.auto = a.auto
        // streaming: the same window width
        const ma = a.viewMode as { window?: unknown } | null, mb = b.viewMode as { window?: unknown } | null
        if (ma && mb && typeof ma.window === 'number' && typeof mb.window === 'number') mb.window = ma.window
      }
    }
    plot.invalidate()
  }
}
