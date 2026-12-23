import { rasterCanvas, type Raster } from '../render/Raster.js'
import { parseColor, type Dash, type ItemColor, type Renderer } from '../render/Renderer.js'
import type { TextCommand } from '../text/text.js'
import type { Rect } from '../View.js'
import { textBox } from './text.js'

/** Short text of a coordinate: at most 2 decimals */
const num = (v: number) => String(Math.round(v * 100) / 100)

const escapeXml = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
    // characters that XML does not allow at all
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')

const rgb = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')

/** Attributes for a color; opacity separately, because not all programs understand rgba() */
function paint(attr: 'fill' | 'stroke', css: string): string {
  const [r, g, b, a] = parseColor(css)
  if (a === 0) return `${attr}="none"`
  return `${attr}="${rgb(r * 255, g * 255, b * 255)}"` + (a < 1 ? ` ${attr}-opacity="${+a.toFixed(3)}"` : '')
}

/** Counts up so several files can be put on one page without their clip paths getting mixed up */
let clipId = 0

/** Writes SVG source. Each call becomes one element (or one per color), and what lies outside the clip area is left out. */
export class SvgRenderer implements Renderer {
  readonly kind = 'svg'
  private w = 0
  private h = 0
  private out: string[] = []
  private clips = new Map<string, string>()
  /** Coordinates outside these bounds are not visible */
  private bounds = [0, 0, 0, 0]
  private grouped = false

  resize(width: number, height: number) {
    this.w = width
    this.h = height
  }

  begin(background: string) {
    this.out = []
    this.clips.clear()
    this.grouped = false
    this.bounds = [0, 0, this.w, this.h]
    this.fillRect(0, 0, this.w, this.h, background)
  }

  private visible(x0: number, y0: number, x1: number, y1: number) {
    const b = this.bounds
    return x1 >= b[0] && x0 <= b[2] && y1 >= b[1] && y0 <= b[3]
  }

  private path(d: string, attributes: string) {
    if (d) this.out.push(`<path d="${d}" ${attributes}/>`)
  }

  private stroke(color: string, width: number, dash?: Dash) {
    return `fill="none" ${paint('stroke', color)} stroke-width="${num(width)}"` +
      (dash?.length ? ` stroke-dasharray="${dash.map(num).join(' ')}"` : '')
  }

  fillRect(x: number, y: number, w: number, h: number, color: string) {
    if (parseColor(color)[3] > 0) this.out.push(`<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" ${paint('fill', color)}/>`)
  }

  segments(d: Float32Array, count: number, color: string, width: number, dash?: Dash) {
    let s = ''
    for (let i = 0; i < count; i++) {
      const [x0, y0, x1, y1] = d.subarray(i * 4, i * 4 + 4)
      if (this.visible(Math.min(x0, x1) - width, Math.min(y0, y1) - width, Math.max(x0, x1) + width, Math.max(y0, y1) + width)) {
        s += `M${num(x0)} ${num(y0)}L${num(x1)} ${num(y1)}`
      }
    }
    this.path(s, this.stroke(color, width, dash))
  }

  polyline(d: Float32Array, count: number, color: string, width: number, dash?: Dash) {
    let s = '', pen = false
    for (let i = 0; i < count; i++) {
      const x = d[i * 2], y = d[i * 2 + 1]
      if (x !== x || y !== y) {
        pen = false
        continue
      }
      s += `${pen ? 'L' : 'M'}${num(x)} ${num(y)}`
      pen = true
    }
    this.path(s, `${this.stroke(color, width, dash)} stroke-linejoin="bevel"`)
  }

  /** Items of the same color that follow each other share one path */
  private items(count: number, color: ItemColor, shape: (i: number) => string) {
    let s = '', last = ''
    for (let i = 0; i < count; i++) {
      const p = shape(i)
      if (!p) continue
      const c = typeof color === 'string' ? color
        : `rgba(${color[i * 4]},${color[i * 4 + 1]},${color[i * 4 + 2]},${color[i * 4 + 3] / 255})`
      // items with their own colors are drawn one by one: where transparent ones overlap, it gets darker
      if (c !== last || (typeof color !== 'string' && color[i * 4 + 3] < 255)) {
        this.path(s, paint('fill', last))
        s = ''
        last = c
      }
      s += p
    }
    this.path(s, paint('fill', last))
  }

  rects(d: Float32Array, count: number, color: ItemColor) {
    this.items(count, color, (i) => {
      const [x, y, w, h] = d.subarray(i * 4, i * 4 + 4)
      return x === x && y === y && this.visible(x, y, x + w, y + h) ? `M${num(x)} ${num(y)}h${num(w)}v${num(h)}h${num(-w)}z` : ''
    })
  }

  dots(d: Float32Array, count: number, color: ItemColor, radius: number | ArrayLike<number>) {
    this.items(count, color, (i) => {
      const x = d[i * 2], y = d[i * 2 + 1], r = typeof radius === 'number' ? radius : radius[i]
      if (!(r > 0) || x !== x || y !== y || !this.visible(x - r, y - r, x + r, y + r)) return ''
      const a = `a${num(r)} ${num(r)} 0 1 0 `
      return `M${num(x - r)} ${num(y)}${a}${num(2 * r)} 0${a}${num(-2 * r)} 0z`
    })
  }

  polygon(d: Float32Array, count: number, color: string) {
    if (count < 3 || d.subarray(0, count * 2).some(Number.isNaN)) return
    let s = ''
    for (let i = 0; i < count; i++) s += `${i ? 'L' : 'M'}${num(d[i * 2])} ${num(d[i * 2 + 1])}`
    this.path(s + 'z', paint('fill', color))
  }

  strip(d: Float32Array, count: number, color: string) {
    let s = ''
    const bad = (i: number) => Number.isNaN(d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2] + d[i * 4 + 3])
    for (let a = 0; a < count; a++) {
      if (bad(a)) continue
      let b = a
      while (b + 1 < count && !bad(b + 1)) b++
      // along the first line, then back along the second
      for (let i = a; i <= b; i++) s += `${i === a ? 'M' : 'L'}${num(d[i * 4])} ${num(d[i * 4 + 1])}`
      for (let i = b; i >= a; i--) s += `L${num(d[i * 4 + 2])} ${num(d[i * 4 + 3])}`
      s += 'z'
      a = b
    }
    this.path(s, paint('fill', color))
  }

  image(img: Raster, x: number, y: number, w: number, h: number, smooth: boolean, opacity = 1) {
    const flip = w < 0 || h < 0
    const at = flip
      ? `transform="translate(${num(x)} ${num(y)}) scale(${w < 0 ? -1 : 1} ${h < 0 ? -1 : 1})"`
      : `x="${num(x)}" y="${num(y)}"`
    this.out.push(`<image ${at} width="${num(Math.abs(w))}" height="${num(Math.abs(h))}" preserveAspectRatio="none"` +
      (opacity < 1 ? ` opacity="${num(opacity)}"` : '') + (smooth ? '' : ' style="image-rendering:pixelated"') +
      ` href="${rasterCanvas(img).toDataURL()}"/>`)
  }

  clip(rect: Rect | null) {
    if (this.grouped) this.out.push('</g>')
    this.grouped = rect !== null
    if (!rect) {
      this.bounds = [0, 0, this.w, this.h]
      return
    }
    this.bounds = [rect.x, rect.y, rect.x + rect.w, rect.y + rect.h]
    const shape = `<rect x="${num(rect.x)}" y="${num(rect.y)}" width="${num(rect.w)}" height="${num(rect.h)}"/>`
    let id = this.clips.get(shape)
    if (!id) this.clips.set(shape, (id = `rtplot-clip-${++clipId}`))
    this.out.push(`<g clip-path="url(#${id})">`)
  }

  text(c: TextCommand, scale: number) {
    const b = textBox(c)
    // font size and the like are CSS pixels, positions are output pixels
    const transform = `translate(${num(c.x)} ${num(c.y)})` + (c.rotation ? ` rotate(${num(c.rotation)})` : '') + (scale === 1 ? '' : ` scale(${scale})`)
    const [, style, size, family] = c.font.match(/^(.*?)([\d.]+)px(?:\s*\/\s*\S+)?\s+(.*)$/) ?? ['', '', '12', 'sans-serif']
    const weight = style.match(/\b(bold|bolder|lighter|[1-9]\d\d)\b/)?.[1]
    const slant = style.match(/\b(italic|oblique)\b/)?.[1]
    const font = `font-family="${escapeXml(family)}" font-size="${size}"` +
      (weight ? ` font-weight="${weight}"` : '') + (slant ? ` font-style="${slant}"` : '')
    this.out.push(`<g transform="${transform}">`)
    if (c.background) {
      this.out.push(`<rect x="${num(b.x)}" y="${num(b.y)}" width="${num(b.w)}" height="${num(b.h)}" rx="${num(c.radius)}" ${paint('fill', c.background)}/>`)
    }
    if (c.borderWidth > 0) {
      const i = c.borderWidth / 2
      this.out.push(`<rect x="${num(b.x + i)}" y="${num(b.y + i)}" width="${num(b.w - 2 * i)}" height="${num(b.h - 2 * i)}" rx="${num(Math.max(0, c.radius - i))}" fill="none" ${paint('stroke', c.border)} stroke-width="${num(c.borderWidth)}"/>`)
    }
    const anchor = { left: '', center: ' text-anchor="middle"', right: ' text-anchor="end"' }[c.h]
    b.lines.forEach((line, i) => {
      if (line) this.out.push(`<text x="${num(b.textX)}" y="${num(b.baseline + i * b.lineStep)}" ${font}${anchor} ${paint('fill', c.color)} style="white-space:pre">${escapeXml(line)}</text>`)
    })
    this.out.push('</g>')
  }

  end() {
    this.clip(null)
  }

  destroy() {}

  /** The finished file; width and height are the displayed size */
  toString(width = this.w, height = this.h): string {
    const defs = [...this.clips].map(([shape, id]) => `<clipPath id="${id}">${shape}</clipPath>`).join('')
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${num(width)}" height="${num(height)}" viewBox="0 0 ${num(this.w)} ${num(this.h)}">` +
      (defs && `<defs>${defs}</defs>`) + '\n' + this.out.join('\n') + '\n</svg>\n'
  }
}
