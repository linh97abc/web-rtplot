import { toRgb } from './color.js'

/** Number of entries in the lookup table */
const SIZE = 256

/** Maps 0..1 to a color through a table of 256 entries */
export class Colormap {
  readonly name: string
  /** RGB bytes, 3 per entry, lowest value first */
  readonly table: Uint8Array

  constructor(name: string, table: Uint8Array) {
    if (table.length !== SIZE * 3) throw new Error(`table must have ${SIZE} × 3 bytes`)
    this.name = name
    this.table = table
  }

  /** Blend evenly spaced CSS colors, lowest value first */
  static fromColors(colors: readonly string[], name = 'custom'): Colormap {
    if (colors.length === 0) throw new Error('at least 1 color is needed')
    const stops = colors.map(toRgb)
    const table = new Uint8Array(SIZE * 3)
    for (let i = 0; i < SIZE; i++) {
      const p = (i / (SIZE - 1)) * (stops.length - 1)
      const k = Math.min(stops.length - 1, Math.floor(p))
      const a = stops[k], b = stops[Math.min(stops.length - 1, k + 1)]
      for (let c = 0; c < 3; c++) table[i * 3 + c] = Math.round(a[c] + (b[c] - a[c]) * (p - k))
    }
    return new Colormap(name, table)
  }

  /** Table entry for a position (values outside 0..1 are clamped) */
  index(t: number): number {
    return t <= 0 ? 0 : t >= 1 ? SIZE - 1 : Math.floor(t * SIZE)
  }

  /** CSS color for a position 0..1 */
  color(t: number, alpha = 1): string {
    const i = this.index(t) * 3, d = this.table
    return alpha < 1 ? `rgba(${d[i]},${d[i + 1]},${d[i + 2]},${alpha})` : `rgb(${d[i]},${d[i + 1]},${d[i + 2]})`
  }

  /** `count` evenly spaced colors, from the lowest to the highest */
  colors(count: number): string[] {
    return Array.from({ length: count }, (_, i) => this.color(count > 1 ? i / (count - 1) : 0.5))
  }

  reversed(): Colormap {
    const t = new Uint8Array(SIZE * 3)
    for (let i = 0; i < SIZE; i++) for (let c = 0; c < 3; c++) t[i * 3 + c] = this.table[(SIZE - 1 - i) * 3 + c]
    return new Colormap(this.name + ' reversed', t)
  }

  /** The same colors in `count` steps instead of a smooth gradient */
  steps(count: number): Colormap {
    const n = Math.max(1, Math.floor(count))
    const t = new Uint8Array(SIZE * 3)
    for (let i = 0; i < SIZE; i++) {
      const step = Math.floor((i * n) / SIZE)
      const from = Math.round((n > 1 ? step / (n - 1) : 0.5) * (SIZE - 1)) * 3
      for (let c = 0; c < 3; c++) t[i * 3 + c] = this.table[from + c]
    }
    return new Colormap(`${this.name} (${n} steps)`, t)
  }
}

const make = (name: string, hex: string) => Colormap.fromColors(hex.split(' ').map((h) => '#' + h), name)

/** Built-in colormaps */
export const Colormaps = {
  viridis: make('viridis', '440154 482878 3e4989 31688e 26828e 1f9e89 35b779 6ece58 b5de2b fde725'),
  plasma: make('plasma', '0d0887 46039f 7201a8 9c179e bd3786 d8576b ed7953 fb9f3a fdca26 f0f921'),
  inferno: make('inferno', '000004 1b0c41 4a0c6b 781c6d a52c60 cf4446 ed6925 fb9b06 f7d13d fcffa4'),
  magma: make('magma', '000004 180f3d 440f76 721f81 9e2f7f cd4071 f1605d fd9668 feca8d fcfdbf'),
  cividis: make('cividis', '00224e 123570 3b496c 575d6d 707173 8a8678 a59c74 c3b369 e1cc55 fee838'),
  turbo: make('turbo', '30123b 4145ab 4675ed 39a2fc 1bcfd4 24eca6 61fc6c a4fc3b d1e834 f3c63a fe9b2d f36315 d93806 b11901 7a0402'),
  jet: make('jet', '00007f 0000ff 007fff 00ffff 7fff7f ffff00 ff7f00 ff0000 7f0000'),
  grayscale: make('grayscale', '000000 ffffff'),
  /** Diverging, blue → white → red: use it with a range that is symmetric around the neutral value */
  blueRed: make('blueRed', '053061 2166ac 4393c3 92c5de d1e5f0 f7f7f7 fddbc7 f4a582 d6604d b2182b 67001f'),
  /** Diverging, softer than blueRed */
  coolwarm: make('coolwarm', '3b4cc0 6788ee 9abbff c9d7f0 edd1c2 f7a889 e26952 b40426'),
}

export type ColormapName = keyof typeof Colormaps

export function resolveColormap(c: Colormap | ColormapName): Colormap {
  return typeof c === 'string' ? Colormaps[c] : c
}

/** Something whose colors stand for values; lets a ColorBar show the scale */
export interface ColorSource {
  readonly colormap: Colormap
  /** Values shown with the first and the last color, min < max */
  getColorRange(): [number, number]
}
