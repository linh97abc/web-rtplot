import type { PlotTheme } from '../theme.js'

export type HAlign = 'left' | 'center' | 'right'
export type VAlign = 'top' | 'middle' | 'bottom'

export interface TextStyle {
  /** Default: the text color of the theme */
  color?: string
  /** CSS font shorthand with a size in px; default: the font of the theme */
  font?: string
  /** Which point of the text box is placed at (x, y); lines of multi-line text are aligned the same way */
  h?: HAlign
  v?: VAlign
  /** Degrees, clockwise, around (x, y) */
  rotation?: number
  background?: string
  border?: string
  /** CSS pixels */
  borderWidth?: number
  /** Space between the text and the edge of the box, CSS pixels */
  padding?: number
  /** Corner radius, CSS pixels */
  radius?: number
  /** Multiple of the font size; default 1 for a single line, 1.2 for several */
  lineHeight?: number
  /** Cut off at the edges of the plot area (default true inside Plottable.draw) */
  clip?: boolean
}

/**
 * One resolved text. (x, y) are device pixels; font, padding, borderWidth and radius are CSS pixels.
 * The box is the text plus padding plus border; `h`/`v` align that box to (x, y), then it is rotated around (x, y).
 */
export interface TextCommand {
  text: string
  x: number
  y: number
  color: string
  font: string
  h: HAlign
  v: VAlign
  rotation: number
  background: string
  border: string
  borderWidth: number
  padding: number
  radius: number
  lineHeight: number
  clip: boolean
}

/** Receives the texts of one frame, in drawing order */
export interface TextSurface {
  text(cmd: TextCommand): void
}

/** Keeps the texts, to draw them later (export) */
export class TextRecorder implements TextSurface {
  readonly commands: TextCommand[] = []
  text(cmd: TextCommand) {
    this.commands.push(cmd)
  }
}

export function putText(to: TextSurface, theme: PlotTheme, text: string, x: number, y: number, s: TextStyle = {}) {
  if (!text || !isFinite(x) || !isFinite(y)) return
  to.text({
    text, x, y,
    color: s.color ?? theme.text,
    font: s.font ?? theme.font,
    h: s.h ?? 'left',
    v: s.v ?? 'top',
    rotation: s.rotation ?? 0,
    background: s.background ?? '',
    border: s.border ?? '',
    borderWidth: s.border ? s.borderWidth ?? 1 : 0,
    padding: s.padding ?? 0,
    radius: s.radius ?? 0,
    lineHeight: s.lineHeight ?? (text.includes('\n') ? 1.2 : 1),
    clip: s.clip ?? false,
  })
}

// ---- measuring ----

export interface TextSize {
  width: number
  height: number
}

/** Size in px of a CSS font shorthand */
export function fontSize(font: string): number {
  const m = font.match(/([\d.]+)px/)
  return m ? +m[1] : 12
}

/** The same font `k` times as large */
export function scaleFont(font: string, k: number): string {
  return font.replace(/([\d.]+)px/, (_, n) => `${+n * k}px`)
}

const widths = new Map<string, number>()
let ctx: CanvasRenderingContext2D | null = null

function lineWidth(line: string, font: string): number {
  const key = font + '|' + line
  let w = widths.get(key)
  if (w !== undefined) return w
  if (!ctx) {
    ctx = document.createElement('canvas').getContext('2d')
    // widths measured before a web font has loaded belong to the fallback font
    document.fonts?.addEventListener('loadingdone', () => widths.clear())
  }
  if (ctx) {
    ctx.font = font
    w = ctx.measureText(line).width
  } else w = line.length * fontSize(font) * 0.6
  if (widths.size > 5000) widths.clear()
  widths.set(key, w)
  return w
}

/** Size in CSS pixels, with the default line height and without padding */
export function measureText(text: string, font: string): TextSize {
  const size = fontSize(font)
  if (!text.includes('\n')) return { width: lineWidth(text, font), height: size }
  const lines = text.split('\n')
  return { width: Math.max(...lines.map((l) => lineWidth(l, font))), height: lines.length * size * 1.2 }
}
