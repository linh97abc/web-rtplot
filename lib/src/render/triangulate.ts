/**
 * Splits a simple polygon (concave allowed, either winding, no holes) into triangles by ear clipping.
 * Returns point indices, 3 per triangle. Convex polygons take O(n), others O(n²): keep those below ~2000 points.
 */
export function triangulate(d: Float32Array, count: number): number[] {
  // drop repeated points
  const idx: number[] = []
  for (let i = 0; i < count; i++) {
    const p = idx[idx.length - 1]
    if (idx.length === 0 || d[i * 2] !== d[p * 2] || d[i * 2 + 1] !== d[p * 2 + 1]) idx.push(i)
  }
  while (idx.length > 1 && d[idx[0] * 2] === d[idx[idx.length - 1] * 2] && d[idx[0] * 2 + 1] === d[idx[idx.length - 1] * 2 + 1]) idx.pop()
  const n = idx.length
  if (n < 3) return []
  const cross = (a: number, b: number, c: number) =>
    (d[b * 2] - d[a * 2]) * (d[c * 2 + 1] - d[a * 2 + 1]) - (d[b * 2 + 1] - d[a * 2 + 1]) * (d[c * 2] - d[a * 2])
  let area = 0
  for (let i = 1; i < n - 1; i++) area += cross(idx[0], idx[i], idx[i + 1])
  if (area === 0) return []
  const sign = area > 0 ? 1 : -1
  const out: number[] = []

  // convex = every corner turns the same way, and the outline goes around only once
  let convex = true, flips = 0, lastDx = 0
  for (let i = 0; i < n; i++) {
    const a = idx[i], b = idx[(i + 1) % n], c = idx[(i + 2) % n]
    if (cross(a, b, c) * sign < 0) convex = false
    const dx = d[b * 2] - d[a * 2]
    if (dx !== 0) {
      if (lastDx !== 0 && dx > 0 !== lastDx > 0) flips++
      lastDx = dx
    }
  }
  if (convex && flips <= 2) {
    for (let i = 1; i < n - 1; i++) out.push(idx[0], idx[i], idx[i + 1])
    return out
  }

  let i = 0, misses = 0
  while (idx.length > 3) {
    const m = idx.length
    i %= m
    const a = idx[(i + m - 1) % m], b = idx[i], c = idx[(i + 1) % m]
    const turn = cross(a, b, c) * sign
    let ear = turn > 0
    if (ear) {
      for (const p of idx) {
        if (p === a || p === b || p === c) continue
        // points that coincide with a corner touch the ear but do not block it
        if ((d[p * 2] === d[a * 2] && d[p * 2 + 1] === d[a * 2 + 1]) || (d[p * 2] === d[b * 2] && d[p * 2 + 1] === d[b * 2 + 1]) ||
          (d[p * 2] === d[c * 2] && d[p * 2 + 1] === d[c * 2 + 1])) continue
        if (cross(a, b, p) * sign >= 0 && cross(b, c, p) * sign >= 0 && cross(c, a, p) * sign >= 0) {
          ear = false
          break
        }
      }
    }
    // after a full round without an ear the outline crosses itself: cut a corner anyway to finish
    if (ear || turn === 0 || misses > m) {
      if (turn > 0) out.push(a, b, c)
      idx.splice(i, 1)
      misses = 0
    } else {
      i++
      misses++
    }
  }
  out.push(idx[0], idx[1], idx[2])
  return out
}
