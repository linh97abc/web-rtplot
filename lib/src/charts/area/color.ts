import { parseColor } from '../../render/Renderer.js'

export type RGB = [number, number, number]

/** CSS color → [r, g, b] as 0..255. #rgb and #rrggbb work without a browser. */
export function toRgb(css: string): RGB {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(css)
  if (m) {
    const h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
  }
  const [r, g, b] = parseColor(css)
  return [r * 255, g * 255, b * 255]
}

/** The same color with another opacity */
export function withAlpha(css: string, alpha: number): string {
  const [r, g, b] = toRgb(css)
  return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${alpha})`
}

/** Black or white, whichever is easier to read on the given background (0..255) */
export function contrastColor(r: number, g: number, b: number): string {
  return 0.299 * r + 0.587 * g + 0.114 * b > 140 ? '#000000' : '#ffffff'
}
