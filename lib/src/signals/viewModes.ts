import type { Axis } from '../axes/Axis.js'

export interface ViewModeContext {
  /** Range of all visible data on the axis */
  range: [number, number]
  /** Time of the frame being drawn, in ms */
  now: number
  /** Length of the axis in device pixels */
  length: number
}

/**
 * Decides the limits of an axis while its `auto` flag is on, instead of plain auto-scaling: assign one to
 * Axis.viewMode. As long as any axis has a view mode, the other axes auto-scale with hysteresis (no jitter).
 */
export interface ViewMode {
  /** Called once per frame before drawing; sets axis.min and axis.max */
  update(axis: Axis, ctx: ViewModeContext): void
  /** true → redraw every frame, even without new data */
  readonly animating: boolean
  /** Wheel zoom while the axis is auto (factor > 1 = zoom out). Without it the zoom turns `auto` off. */
  zoom?(factor: number, axis: Axis): void
  /** Shown in the plot after the user has moved the axis (`auto` off) */
  readonly pausedText?: string
}

/** Streaming: a window of fixed width whose end follows the newest data */
export class FollowMode implements ViewMode {
  window: number
  readonly pausedText = 'Following paused (double-click to resume)'
  /** Smooth scrolling state */
  private x = NaN
  private rate = 0
  private lastNow = 0
  private target = NaN
  private targetNow = 0

  constructor(window: number) {
    this.window = window
  }

  get animating() {
    return isFinite(this.x) && this.x !== this.target
  }

  zoom(factor: number) {
    this.window *= factor
  }

  /**
   * Data usually arrives in bursts (WebSocket, timer...), so if the right edge jumped straight to the
   * newest sample, each frame would shift by a different amount → stutter.
   * Instead, the right edge moves steadily at the estimated data rate and is pulled gradually toward the newest sample.
   * The position is also rounded to the pixel grid so lines do not blur or flicker between frames.
   */
  update(axis: Axis, { range, now, length }: ViewModeContext) {
    const win = this.window
    const target = Math.max(range[1], range[0] + win)
    if (target !== this.target) {
      if (isFinite(this.target) && target > this.target) {
        const inst = (target - this.target) / Math.max(1, now - this.targetNow)
        this.rate = this.rate > 0 ? this.rate * 0.95 + inst * 0.05 : inst
      }
      this.target = target
      this.targetNow = now
    }
    const stalled = now - this.targetNow > 250 // data stopped arriving (paused)
    let x: number
    if (!isFinite(this.x) || Math.abs(target - this.x) > win * 0.2) {
      x = target // too far off (just started, window changed, data reset) → jump straight there
    } else if (stalled) {
      x = this.x + (target - this.x) * 0.3
      // the second case: x is so large (Unix time) that the rest of the way is less than its floating point resolution
      if (Math.abs(target - x) < win * 1e-6 || x === this.x) x = target
    } else {
      x = this.x + this.rate * (now - this.lastNow)
      x += (target - x) * 0.08
    }
    this.x = x
    this.lastNow = now
    // round to whole pixels
    const pxW = win / Math.max(1, length)
    axis.min = Math.round((x - win) / pxW) * pxW
    axis.max = axis.min + win
  }
}

/** Growing data: everything stays in view. The axis grows in steps with some room, so it does not rescale on every frame. */
export class FullMode implements ViewMode {
  readonly animating = false

  update(axis: Axis, { range: [lo, hi] }: ViewModeContext) {
    const s = axis.scale
    const [a, b] = s.validLimits(lo, hi)
    const u0 = s.forward(a), u1 = s.forward(b)
    const span = s.forward(axis.max) - s.forward(axis.min)
    // the start fits exactly; at the end up to half of the axis may be empty
    const fits = axis.min === a && axis.max >= b && u1 - u0 > span * 0.5
    if (fits) return
    axis.min = a
    axis.max = s.inverse(u1 + (u1 - u0) * 0.25)
  }
}

/** Growing data: a window of fixed width that stands still until the data reaches its end, then jumps ahead */
export class JumpMode implements ViewMode {
  window: number
  /** Fraction of the window that is empty after a jump */
  free: number
  readonly animating = false
  readonly pausedText = 'Following paused (double-click to resume)'

  constructor(window: number, free = 0.5) {
    this.window = window
    this.free = Math.max(0, Math.min(1, free))
  }

  zoom(factor: number) {
    this.window *= factor
  }

  update(axis: Axis, { range: [lo, hi] }: ViewModeContext) {
    const w = this.window
    // max - min is not exactly w: for large x (Unix time) it is off by the floating point resolution of x
    const tolerance = w * 1e-6 + 4 * Number.EPSILON * Math.max(Math.abs(axis.min), Math.abs(axis.max))
    const inView = hi >= axis.min && hi <= axis.max && Math.abs(axis.max - axis.min - w) <= tolerance
    if (inView) return
    // at the beginning, start with the first sample
    axis.min = hi <= lo + w ? lo : hi - w * (1 - this.free)
    axis.max = axis.min + w
  }
}

/** The axis shows exactly the range reported by the data (see StreamSeries.viewWipe) */
export class WipeMode implements ViewMode {
  readonly animating = false

  update(axis: Axis, { range }: ViewModeContext) {
    axis.min = range[0]
    axis.max = range[1]
  }
}
