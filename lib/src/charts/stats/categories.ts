import type { Tick, TickContext, TickGenerator, TickSet } from '../../axes/ticks.js'

/**
 * Names instead of numbers on an axis, e.g. below bars: `plot.xAxis.ticks = new CategoryTicks(['A', 'B', 'C'])`.
 * If there is not enough room for all names, only every 2nd, 3rd... is shown.
 */
export class CategoryTicks implements TickGenerator {
  names: readonly string[]
  positions: ArrayLike<number> | null

  constructor(names: readonly string[], positions?: ArrayLike<number>) {
    this.names = names
    this.positions = positions ?? null
  }

  generate(ctx: TickContext): TickSet {
    const { scale, min, max, length } = ctx
    const u0 = scale.forward(min), k = length / (scale.forward(max) - u0)
    const all: { index: number; value: number; name: string; px: number }[] = []
    this.names.forEach((name, i) => {
      const value = this.positions ? this.positions[i] : i
      if (value >= min && value <= max) all.push({ index: i, value, name, px: (scale.forward(value) - u0) * k })
    })
    // room each name needs along the axis
    let size = 0, space = Infinity
    all.forEach((c, i) => {
      const m = ctx.measure(c.name)
      size = Math.max(size, ctx.horizontal ? m.width + 8 : m.height + 2)
      if (i > 0) space = Math.min(space, Math.abs(c.px - all[i - 1].px))
    })
    const every = space > 0 && isFinite(space) ? Math.max(1, Math.ceil(size / space)) : 1
    const ticks: Tick[] = all.map((c) => {
      const shown = c.index % every === 0
      return { value: c.value, label: shown ? c.name : '', major: shown }
    })
    return { ticks, format: (v) => this.nameAt(v) ?? String(+v.toPrecision(4)) }
  }

  /** Name of the category closest to a value, if it is at most half the distance to the next category away */
  private nameAt(v: number): string | undefined {
    if (!this.positions) return this.names[Math.round(v)]
    const p = this.positions, n = Math.min(this.names.length, p.length)
    let best = -1
    for (let i = 0; i < n; i++) if (best < 0 || Math.abs(p[i] - v) < Math.abs(p[best] - v)) best = i
    let step = Infinity
    for (let i = 0; i < n; i++) if (p[i] !== p[best]) step = Math.min(step, Math.abs(p[i] - p[best]))
    return best >= 0 && Math.abs(p[best] - v) <= (step === Infinity ? 1 : step) / 2 ? this.names[best] : undefined
  }
}
