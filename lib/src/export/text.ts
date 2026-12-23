import { fontSize, measureText, scaleFont, type TextCommand } from '../text/text.js'

/**
 * Where the browser puts the parts of a text element (see TextLayer), so exported text looks like on screen.
 * CSS pixels, relative to the anchor point of the text and before rotation.
 */
export interface TextBox {
  /** The box including padding and border */
  x: number
  y: number
  w: number
  h: number
  lines: string[]
  /** Anchor of every line, for the horizontal alignment `c.h` */
  textX: number
  /** Baseline of the first line, and the distance between lines */
  baseline: number
  lineStep: number
}

let ctx: CanvasRenderingContext2D | null = null

/** Height of a font above and below the baseline, whole pixels like in CSS layout */
function fontExtent(font: string): [number, number] {
  ctx ??= document.createElement('canvas').getContext('2d')!
  ctx.font = font
  const m = ctx.measureText('x')
  return [Math.round(m.fontBoundingBoxAscent), Math.round(m.fontBoundingBoxDescent)]
}

export function textBox(c: TextCommand): TextBox {
  const lines = c.text.split('\n')
  const lineStep = fontSize(c.font) * c.lineHeight
  const inset = c.padding + c.borderWidth
  const textW = measureText(c.text, c.font).width
  const w = textW + 2 * inset, h = lines.length * lineStep + 2 * inset
  const x = c.h === 'left' ? 0 : c.h === 'center' ? -w / 2 : -w
  const y = c.v === 'top' ? 0 : c.v === 'middle' ? -h / 2 : -h
  const [ascent, descent] = fontExtent(c.font)
  return {
    x, y, w, h, lines, lineStep,
    textX: x + inset + (c.h === 'left' ? 0 : c.h === 'center' ? textW / 2 : textW),
    baseline: y + inset + (lineStep + ascent - descent) / 2,
  }
}

/** Draw a text of Plot.renderTo on a 2D canvas */
export function drawText(g: CanvasRenderingContext2D, c: TextCommand, scale: number) {
  const b = textBox(c)
  g.save()
  g.translate(c.x, c.y)
  g.rotate((c.rotation * Math.PI) / 180)
  const box = (inset: number) => {
    g.beginPath()
    g.roundRect((b.x + inset) * scale, (b.y + inset) * scale, (b.w - 2 * inset) * scale, (b.h - 2 * inset) * scale, Math.max(0, c.radius - inset) * scale)
  }
  if (c.background) {
    g.fillStyle = c.background
    box(0)
    g.fill()
  }
  if (c.borderWidth > 0) {
    g.strokeStyle = c.border
    g.lineWidth = c.borderWidth * scale
    box(c.borderWidth / 2)
    g.stroke()
  }
  g.font = scaleFont(c.font, scale)
  g.fillStyle = c.color
  g.textAlign = c.h
  g.textBaseline = 'alphabetic'
  b.lines.forEach((line, i) => g.fillText(line, b.textX * scale, (b.baseline + i * b.lineStep) * scale))
  g.restore()
}
