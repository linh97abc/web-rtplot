export interface MatrixInput {
  /** Rows of values, or all values row by row together with `columns`. NaN = no data. */
  values: ArrayLike<number> | ArrayLike<ArrayLike<number>>
  /** Length of a row; only needed (and required) when `values` is a flat array */
  columns?: number
}

export interface Matrix {
  /** Row by row. A flat input array is used directly, not copied. */
  data: ArrayLike<number>
  rows: number
  columns: number
}

export function toMatrix({ values, columns }: MatrixInput): Matrix {
  if (columns !== undefined) {
    const data = values as ArrayLike<number>
    if (!(columns > 0) || data.length % columns !== 0) throw new Error('the number of values must be a multiple of columns')
    return { data, rows: data.length / columns, columns }
  }
  const src = values as ArrayLike<ArrayLike<number>>
  if (typeof src[0] === 'number') throw new Error('columns is required when values is a flat array')
  const rows = src.length, cols = rows > 0 ? src[0].length : 0
  const data = new Float64Array(rows * cols)
  for (let r = 0; r < rows; r++) {
    if (src[r].length !== cols) throw new Error('all rows must have the same length')
    for (let c = 0; c < cols; c++) data[r * cols + c] = src[r][c]
  }
  return { data, rows, columns: cols }
}

/** Smallest and largest finite value, or null */
export function finiteRange(d: ArrayLike<number>): [number, number] | null {
  let lo = Infinity, hi = -Infinity
  for (let i = 0; i < d.length; i++) {
    const v = d[i]
    if (v < lo && v !== -Infinity) lo = v
    if (v > hi && v !== Infinity) hi = v
  }
  return lo <= hi ? [lo, hi] : null
}

/** Position of the first element ≥ x in an increasing array */
export function lowerBound(xs: ArrayLike<number>, x: number): number {
  let lo = 0, hi = xs.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (xs[mid] < x) lo = mid + 1
    else hi = mid
  }
  return lo
}
