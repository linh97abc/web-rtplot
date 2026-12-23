import { BasePlottable, type PlottableStyle, type LegendItem, type Range } from '../../Plottable.js'
import { Raster } from '../../render/Raster.js'
import type { Renderer } from '../../render/Renderer.js'
import type { View } from '../../View.js'

export interface ImageRectOptions extends PlottableStyle {
  image: Raster | HTMLImageElement | HTMLCanvasElement | ImageBitmap
  /** Left and right edge in data coordinates; [large, small] mirrors the image */
  x: Range
  /** Bottom and top edge */
  y: Range
  /** Default true */
  smooth?: boolean
  opacity?: number
}

/** Picture stretched over a rectangle in data coordinates. On log axes only the corners are exact. */
export class ImageRect extends BasePlottable {
  image: Raster
  x: Range
  y: Range
  smooth: boolean
  opacity: number

  constructor(opts: ImageRectOptions) {
    super(opts)
    this.image = ImageRect.toRaster(opts.image)
    this.x = opts.x
    this.y = opts.y
    this.smooth = opts.smooth ?? true
    this.opacity = opts.opacity ?? 1
    this.paddingX = 0
    this.paddingY = 0
  }

  protected defaultColor() { return '#888888' }

  private static toRaster(img: ImageRectOptions['image']): Raster {
    if (img instanceof Raster) return img
    const w = 'naturalWidth' in img ? img.naturalWidth : img.width, h = 'naturalHeight' in img ? img.naturalHeight : img.height
    if (!(w > 0 && h > 0)) throw new Error('the image has not been loaded yet; use loadRaster(url)')
    return Raster.from(img, w, h)
  }

  /** Call after changing the settings */
  update() { this.notify() }

  getXRange(): Range { return [Math.min(...this.x), Math.max(...this.x)] }
  getYRange(): Range { return [Math.min(...this.y), Math.max(...this.y)] }

  draw(r: Renderer, v: View) {
    const x = v.xToPx(this.x[0]), y = v.yToPx(this.y[1])
    r.image(this.image, x, y, v.xToPx(this.x[1]) - x, v.yToPx(this.y[0]) - y, this.smooth, this.opacity)
  }

  getLegendItems(): LegendItem[] { return [] }
}

/** Load a picture for ImageRect. Pictures from other sites need CORS permission. */
export async function loadRaster(url: string): Promise<Raster> {
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.src = url
  await img.decode()
  return Raster.from(img, img.naturalWidth, img.naturalHeight)
}
