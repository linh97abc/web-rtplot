import type { Plot, PlotOptions, PlotTheme, RendererKind } from 'rtplot'

export interface GalleryContext {
  dark: boolean
  renderer: RendererKind
  /** Theme matching the UI (dark mode, font) */
  theme: PlotTheme
  /** Bar above the plot for buttons, checkboxes and status text */
  toolbar: HTMLElement
  /** Create a plot with the current theme and renderer; it is destroyed when the item is closed */
  createPlot(el: HTMLElement, opts?: PlotOptions): Plot
}

/**
 * What a file in ./items exports. The file name (without .ts) is the id used in the URL.
 * `host` is an empty element filling the page; add child elements to it to show several plots.
 */
export interface GalleryModule {
  title: string
  category: string
  /** Position in the list; a category is placed by its lowest order */
  order: number
  /** One or two sentences: what is shown, what to try with the mouse */
  description?: string
  /** Runs again when dark mode or the renderer changes. May return a cleanup function (timers...). */
  setup(host: HTMLElement, ctx: GalleryContext): (() => void) | void
}

export interface GalleryItem extends GalleryModule {
  id: string
  source: string
}

const modules = import.meta.glob<GalleryModule>('./items/*.ts', { eager: true })
const sources = import.meta.glob<string>('./items/*.ts', { eager: true, query: '?raw', import: 'default' })

export const items: GalleryItem[] = Object.entries(modules)
  .map(([path, m]) => ({ ...m, id: path.slice(path.lastIndexOf('/') + 1, -3), source: sources[path] }))
  .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title))

export const categories = [...new Set(items.map((i) => i.category))]
  .map((name) => ({ name, items: items.filter((i) => i.category === name) }))
