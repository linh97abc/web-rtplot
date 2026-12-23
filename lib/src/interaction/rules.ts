import type { Axis, Limits } from '../axes/Axis.js'
import type { Plot } from '../Plot.js'

/**
 * A constraint on the axis limits (zoom limits, locked aspect ratio...). Rules in Plot.rules are applied
 * in order before every draw, after auto-scaling: change axis.min / axis.max directly.
 * `plot.layout` holds the size of the plot area.
 */
export interface AxisRule {
  /** Called before auto-scaling */
  before?(plot: Plot): void
  /**
   * May run several times per frame. `exporting`: the limits are only borrowed for an image of another size
   * and restored afterwards, so a rule should not remember them.
   */
  apply(plot: Plot, exporting?: boolean): void
}

/** Keep the view inside [min, max]: panning stops at the border. Leave one out for no border on that side. */
export function limitBounds(axis: Axis, bounds: { min?: number; max?: number }): AxisRule {
  return {
    apply() {
      const f = axis.scale.forward, g = axis.scale.inverse
      const lo = bounds.min === undefined ? -Infinity : f(bounds.min)
      const hi = bounds.max === undefined ? Infinity : f(bounds.max)
      const u0 = f(axis.min), u1 = f(axis.max)
      if (u0 >= lo && u1 <= hi) return
      // move the view back inside, and shrink it only if it is too large to fit
      const shift = u0 < lo ? lo - u0 : hi - u1
      axis.min = u0 + shift <= lo ? bounds.min! : g(u0 + shift)
      axis.max = u1 + shift >= hi ? bounds.max! : g(u1 + shift)
    },
  }
}

/** Limit how far the axis can be zoomed: smallest and largest max − min (on a log axis: number of decades) */
export function limitSpan(axis: Axis, span: { min?: number; max?: number }): AxisRule {
  let last: Limits | null = null
  return {
    apply() {
      const f = axis.scale.forward, g = axis.scale.inverse
      const u0 = f(axis.min), u1 = f(axis.max)
      const wanted = Math.min(Math.max(u1 - u0, span.min ?? 0), span.max ?? Infinity)
      const missing = wanted - (u1 - u0)
      if (Math.abs(missing) > 1e-12 * wanted) {
        // undo the part of the zoom that went too far, on both sides in proportion to how much each moved,
        // so the point under the mouse stays where it is
        let t = 0.5
        if (last) {
          const a = u0 - f(last.min), b = f(last.max) - u1
          if (a * b >= 0 && a + b !== 0) t = a / (a + b)
        }
        axis.min = g(u0 - missing * t)
        axis.max = g(u1 + missing * (1 - t))
      }
      last = { min: axis.min, max: axis.max }
    },
  }
}

/** Fix the limits of an axis; default: at what they are now */
export function lockLimits(axis: Axis, min = axis.min, max = axis.max): AxisRule {
  return {
    apply() {
      axis.auto = false
      axis.min = min
      axis.max = max
    },
  }
}

/** Keep fitting an axis to the data in view (default: the primary Y axis), also after it was panned or zoomed */
export function keepAuto(axis?: Axis): AxisRule {
  return {
    before(plot) {
      const a = axis ?? plot.yAxis
      a.auto = true
    },
    apply() {},
  }
}
