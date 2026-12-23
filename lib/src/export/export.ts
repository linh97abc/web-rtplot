import type { Plot, RenderToOptions } from '../Plot.js'
import { Canvas2DRenderer } from '../render/Canvas2DRenderer.js'
import type { Renderer } from '../render/Renderer.js'
import { SvgRenderer } from './SvgRenderer.js'
import { drawText } from './text.js'

/**
 * Size in CSS pixels (`width`, `height`; default: as on screen), `scale` = output pixels per CSS pixel, `theme`.
 * For SVG, `scale` only sets how finely signals with many points are resolved (default 1).
 */
export interface ExportOptions extends RenderToOptions {
  /** No background, neither around nor inside the plot area */
  transparent?: boolean
}

export interface ImageOptions extends ExportOptions {
  type?: 'image/png' | 'image/jpeg' | 'image/webp'
  /** For JPEG and WebP: 0..1 */
  quality?: number
}

function render(plot: Plot, r: Renderer, opts: ExportOptions) {
  const theme = opts.theme ?? plot.theme
  // this is not a frame on screen, so leave the stats alone
  const drawn = plot.series.map((p) => p.lastDrawnPoints)
  const result = plot.renderTo(r, {
    ...opts,
    theme: opts.transparent ? { ...theme, background: 'transparent', plotBackground: 'transparent' } : theme,
  })
  plot.series.forEach((p, i) => ((p as { lastDrawnPoints: number }).lastDrawnPoints = drawn[i]))
  return result
}

/** Draw the plot as it is now on a new canvas. `scale` defaults to the resolution of the screen. */
export function toCanvas(plot: Plot, opts: ExportOptions = {}): HTMLCanvasElement {
  const scale = opts.scale ?? (window.devicePixelRatio || 1)
  const canvas = document.createElement('canvas')
  const g = canvas.getContext('2d') // created here, so that it has an alpha channel
  if (!g) throw new Error('Canvas 2D is not available')
  const r = new Canvas2DRenderer(canvas)
  const { layout, texts } = render(plot, r, { ...opts, scale })
  r.destroy()
  const { x, y, w, h } = layout.plot
  // texts with `clip` are below the others, as on screen
  g.save()
  g.beginPath()
  g.rect(x, y, w, h)
  g.clip()
  for (const t of texts) if (t.clip) drawText(g, t, scale)
  g.restore()
  for (const t of texts) if (!t.clip) drawText(g, t, scale)
  return canvas
}

/** The plot as it is now, as an image file. Default: PNG at the size and resolution on screen. */
export async function toBlob(plot: Plot, opts: ImageOptions = {}): Promise<Blob> {
  const canvas = toCanvas(plot, opts)
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, opts.type ?? 'image/png', opts.quality))
  if (!blob) throw new Error('The browser could not create the image (too large?)')
  return blob
}

/**
 * The plot as it is now, as SVG source. Text stays text, so it needs the fonts of the theme wherever the file is opened.
 */
export function toSvg(plot: Plot, opts: ExportOptions = {}): string {
  const scale = opts.scale ?? 1
  const r = new SvgRenderer()
  const { layout, texts } = render(plot, r, { ...opts, scale })
  r.clip(layout.plot)
  for (const t of texts) if (t.clip) r.text(t, scale)
  r.clip(null)
  for (const t of texts) if (!t.clip) r.text(t, scale)
  return r.toString(layout.width / scale, layout.height / scale)
}

/** Let the browser download a file */
export function download(data: Blob | string, filename: string, type = 'text/plain') {
  const url = URL.createObjectURL(typeof data === 'string' ? new Blob([data], { type }) : data)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** File name made from the title */
function defaultName(plot: Plot): string {
  return plot.title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'plot'
}

const TYPES: Record<string, ImageOptions['type']> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }

/** Download as an image; the extension (.png, .jpg, .webp) chooses the format. Default: title of the plot + '.png' */
export async function saveImage(plot: Plot, filename = defaultName(plot) + '.png', opts: ImageOptions = {}): Promise<void> {
  const type = opts.type ?? TYPES[filename.slice(filename.lastIndexOf('.') + 1).toLowerCase()]
  download(await toBlob(plot, { ...opts, type }), filename)
}

export function saveSvg(plot: Plot, filename = defaultName(plot) + '.svg', opts?: ExportOptions) {
  download(toSvg(plot, opts), filename, 'image/svg+xml')
}

/** Copy to the clipboard as PNG. Browsers allow this only on https or localhost, and after a click or key press. */
export async function copyImage(plot: Plot, opts?: ExportOptions): Promise<void> {
  // the promise goes into the ClipboardItem: Safari forgets the click while waiting for the image
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': toBlob(plot, opts) })])
}
