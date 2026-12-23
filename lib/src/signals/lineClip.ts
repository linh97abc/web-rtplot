import type { FloatBuffer } from '../render/Renderer.js'

/**
 * Pixels beyond the plot area where lines are cut. The samples just outside the view can be billions of pixels
 * away when zoomed in far; as Float32 those would make the line shake, so it is cut here in double precision.
 */
const REACH = 1e4
const HUGE = 1e12
const finite = (v: number) => (v < -HUGE ? -HUGE : v > HUGE ? HUGE : v)

export interface Box {
  left: number
  top: number
  width: number
  height: number
}

/** Collects lines for Renderer.polyline / segments, cut off well outside the plot area */
export class LineClipper {
  private x0 = 0
  private y0 = 0
  private x1 = 0
  private y1 = 0
  private px = NaN
  private py = NaN
  /** true → the previous point is the last one in the buffer */
  private pen = false
  /** Result of cut() */
  private readonly c = new Float64Array(4)

  begin(v: Box) {
    this.x0 = v.left - REACH
    this.x1 = v.left + v.width + REACH
    this.y0 = v.top - REACH
    this.y1 = v.top + v.height + REACH
    this.px = this.py = NaN
    this.pen = false
  }

  private inside(x: number, y: number) {
    return x >= this.x0 && x <= this.x1 && y >= this.y0 && y <= this.y1
  }

  /** Next point of a polyline; NaN breaks the line */
  point(buf: FloatBuffer, x: number, y: number) {
    if (x !== x || y !== y) {
      this.px = this.py = NaN
      this.pen = false
      return
    }
    x = finite(x)
    y = finite(y)
    const { px, py } = this
    this.px = x
    this.py = y
    if (this.pen && this.inside(x, y)) {
      buf.push2(x, y)
      return
    }
    if (px !== px) {
      // start of a line
      if (this.inside(x, y)) this.move(buf, x, y)
      return
    }
    const c = this.c
    if (!this.cut(px, py, x, y)) {
      this.pen = false
      return
    }
    if (!this.pen) this.move(buf, c[0], c[1])
    buf.push2(c[2], c[3])
    this.pen = this.inside(x, y)
  }

  private move(buf: FloatBuffer, x: number, y: number) {
    if (buf.length > 0) buf.push2(NaN, NaN)
    buf.push2(x, y)
    this.pen = true
  }

  /** One separate segment */
  segment(buf: FloatBuffer, xa: number, ya: number, xb: number, yb: number) {
    if (xa !== xa || ya !== ya || xb !== xb || yb !== yb) return
    if (this.cut(finite(xa), finite(ya), finite(xb), finite(yb))) buf.push4(this.c[0], this.c[1], this.c[2], this.c[3])
  }

  /** Liang–Barsky */
  private cut(xa: number, ya: number, xb: number, yb: number): boolean {
    const dx = xb - xa, dy = yb - ya
    let t0 = 0, t1 = 1
    for (let side = 0; side < 4; side++) {
      const p = side === 0 ? -dx : side === 1 ? dx : side === 2 ? -dy : dy
      const q = side === 0 ? xa - this.x0 : side === 1 ? this.x1 - xa : side === 2 ? ya - this.y0 : this.y1 - ya
      if (p === 0) {
        if (q < 0) return false
      } else if (p < 0) t0 = Math.max(t0, q / p)
      else t1 = Math.min(t1, q / p)
    }
    if (t0 > t1) return false
    const c = this.c
    c[0] = t0 === 0 ? xa : xa + dx * t0
    c[1] = t0 === 0 ? ya : ya + dy * t0
    c[2] = t1 === 1 ? xb : xa + dx * t1
    c[3] = t1 === 1 ? yb : ya + dy * t1
    return true
  }
}
