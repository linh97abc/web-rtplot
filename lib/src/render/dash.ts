/**
 * Splits a polyline into its visible dashes: calls `emit` for each piece. `pattern` = lengths of dash, gap,
 * dash, gap... in pixels. Parts outside the canvas are skipped, so lines reaching far outside stay cheap.
 */
export function dashPolyline(
  d: Float32Array, count: number, pattern: readonly number[], width: number, height: number, margin: number,
  emit: (x0: number, y0: number, x1: number, y1: number) => void,
) {
  const n = pattern.length
  let total = 0
  for (const p of pattern) total += p
  if (!(total > 0)) return
  const period = n % 2 ? total * 2 : total
  let s = 0 // distance along the line at the start of the segment
  for (let i = 1; i < count; i++) {
    const xa = d[i * 2 - 2], ya = d[i * 2 - 1], xb = d[i * 2], yb = d[i * 2 + 1]
    if (ya !== ya || yb !== yb || xa !== xa || xb !== xb) {
      s = 0
      continue
    }
    const dx = xb - xa, dy = yb - ya
    const len = Math.hypot(dx, dy)
    if (len === 0) continue
    const start = s
    s = (s + len) % period
    // part of the segment within the canvas (Liang–Barsky)
    let t0 = 0, t1 = 1, out = false
    for (const [p, q] of [[-dx, xa + margin], [dx, width + margin - xa], [-dy, ya + margin], [dy, height + margin - ya]]) {
      if (p === 0) {
        if (q < 0) out = true
      } else if (p < 0) t0 = Math.max(t0, q / p)
      else t1 = Math.min(t1, q / p)
    }
    if (out || t0 >= t1) continue
    let pos = t0 * len
    const stop = t1 * len
    // where in the pattern is `pos`?
    let k = 0, rest = (start + pos) % period
    while (rest >= pattern[k % n]) rest -= pattern[k++ % n]
    let left = pattern[k % n] - rest
    while (pos < stop) {
      const next = Math.min(stop, pos + left)
      if (k % 2 === 0 && next > pos) emit(xa + (dx * pos) / len, ya + (dy * pos) / len, xa + (dx * next) / len, ya + (dy * next) / len)
      pos = next
      k++
      left = pattern[k % n]
    }
  }
}
