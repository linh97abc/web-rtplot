/**
 * A bitmap for Renderer.image: RGBA bytes (not premultiplied), rows from top to bottom.
 * After changing `data` call update(), so renderers upload it again.
 */
export class Raster {
  readonly width: number
  readonly height: number
  readonly data: Uint8ClampedArray<ArrayBuffer>
  version = 0

  constructor(width: number, height: number, data?: Uint8ClampedArray<ArrayBuffer>) {
    this.width = width
    this.height = height
    this.data = data ?? new Uint8ClampedArray(width * height * 4)
    if (this.data.length !== width * height * 4) throw new Error('data must have width × height × 4 bytes')
  }

  update() {
    this.version++
  }

  /** Copy the pixels of a loaded image, canvas or video frame */
  static from(src: CanvasImageSource, width: number, height: number): Raster {
    const c = document.createElement('canvas')
    c.width = width
    c.height = height
    const ctx = c.getContext('2d')!
    ctx.drawImage(src, 0, 0, width, height)
    return new Raster(width, height, ctx.getImageData(0, 0, width, height).data as Uint8ClampedArray<ArrayBuffer>)
  }
}

const canvases = new WeakMap<Raster, { version: number; canvas: HTMLCanvasElement }>()

/** The bitmap as a canvas (cached), for backends that draw with a 2D context or need a data URL */
export function rasterCanvas(img: Raster): HTMLCanvasElement {
  let c = canvases.get(img)
  if (c && c.version === img.version) return c.canvas
  if (!c) {
    const canvas = document.createElement('canvas')
    canvas.width = img.width
    canvas.height = img.height
    c = { version: -1, canvas }
    canvases.set(img, c)
  }
  c.canvas.getContext('2d')!.putImageData(new ImageData(img.data, img.width, img.height), 0, 0)
  c.version = img.version
  return c.canvas
}
