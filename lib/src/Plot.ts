import { Axis, type AxisOptions } from './axes/Axis.js'
import { autoScale } from './axes/autoscale.js'
import type { FrameStyle, TitleStyle } from './axes/draw.js'
import { computeLayout, type Layout, type Margins } from './axes/layout.js'
import * as exporter from './export/export.js'
import type { PlotEvents, PlotEventType } from './interaction/events.js'
import { Interaction, type InteractionOptions } from './interaction/Interaction.js'
import { nearestPoint, type NearestOptions, type PlotHit } from './interaction/nearest.js'
import type { AxisRule } from './interaction/rules.js'
import type { Padding, Plottable } from './Plottable.js'
import { Canvas2DRenderer } from './render/Canvas2DRenderer.js'
import type { Renderer } from './render/Renderer.js'
import { WebGLRenderer } from './render/WebGLRenderer.js'
import { createView, drawScene } from './scene.js'
import { FollowMode } from './signals/viewModes.js'
import { TextRecorder, type TextCommand } from './text/text.js'
import { TextLayer } from './text/TextLayer.js'
import { lightTheme, type PlotTheme } from './theme.js'
import type { View } from './View.js'

export type RendererKind = 'webgl' | 'canvas2d'

export interface PlotOptions {
  title?: string
  xLabel?: string
  yLabel?: string
  theme?: PlotTheme
  /** Streaming mode: the X axis always follows the newest sample, window width = followWindow */
  followWindow?: number
  /** Padding when auto-scaling X (as a fraction of the data range). Default: chosen by the plotted items */
  xPadding?: Padding
  /** Padding when auto-scaling Y (as a fraction of the data range) */
  yPadding?: number
  /** Options of the primary axes */
  xAxis?: Omit<AxisOptions, 'edge'>
  yAxis?: Omit<AxisOptions, 'edge'>
  /** Second line below the title */
  subtitle?: string
  titleStyle?: TitleStyle
  /** Lines around the plot area; false = none */
  frame?: boolean | FrameStyle
  /** Only the plot area, filling the whole element: no axes, no frame, no margins */
  frameless?: boolean
  /** Fixed space around the plot area in CSS pixels, for the given sides; default: fits the axes */
  margins?: Partial<Margins>
  /** Mouse, touch and keyboard; false = no panning, zooming or dragging (events are still reported) */
  interaction?: InteractionOptions | false
  /** Drawing backend. Default 'webgl'; falls back to 'canvas2d' if the browser does not support WebGL */
  renderer?: RendererKind
}

/** State of the primary axes, passed between linked plots */
export interface AxisState {
  xMin: number
  xMax: number
  yMin: number
  yMax: number
  autoX: boolean
  autoY: boolean
  followWindow: number
}

export type ViewListener = (state: AxisState, plot: Plot) => void

export interface RenderToOptions {
  /** Size in CSS pixels; default: the size on screen */
  width?: number
  height?: number
  /** Output pixels per CSS pixel (default 1) */
  scale?: number
  theme?: PlotTheme
}

/**
 * Framework-independent plot. Graphics are drawn with WebGL (or Canvas 2D), text with HTML elements.
 * This class only ties the parts together: axes/ (limits, ticks, layout, drawing the axes),
 * interaction/ (mouse), scene.ts (drawing order) and the plottables themselves.
 */
export class Plot {
  readonly container: HTMLElement
  readonly canvas: HTMLCanvasElement
  readonly interaction: Interaction
  private renderer: Renderer
  private textLayer: TextLayer
  /** Everything added to the plot, in the order it was added */
  readonly series: Plottable[] = []
  /** The primary axes come first; add more with addAxis() */
  readonly axes: Axis[] = []
  /** Primary axes: used by every plottable without axes of its own */
  readonly xAxis: Axis
  readonly yAxis: Axis
  /** Constraints on the axis limits, applied in order before every draw */
  readonly rules: AxisRule[] = []

  title: string
  subtitle: string
  titleStyle: TitleStyle
  frame: boolean | FrameStyle
  theme: PlotTheme
  xPadding: Padding | null
  yPadding: number
  margins: Partial<Margins> | null

  /** Positions in the last frame (device pixels) */
  layout: Layout

  /** Stats for the last frame */
  stats = { renderMs: 0, drawnPoints: 0, totalPoints: 0, fps: 0 }
  private fpsFrames = 0
  private fpsSince = 0
  /** Time of the frame being drawn (requestAnimationFrame timestamp) */
  private frameTime = 0

  private dpr = 1
  private frameRequested = false
  private destroyed = false
  private resizeObs: ResizeObserver
  /** Texts were laid out with the widths of the fallback font until now */
  private onFontsLoaded = () => this.invalidate()
  /** Axes set by their view mode in the last frame */
  private followed: Axis[] = []
  /** Limits of the automatic axes in the last frame, before the rules */
  private fitted: { axis: Axis; min: number; max: number }[] = []
  private listeners = new Set<ViewListener>()
  private renderListeners = new Set<() => void>()

  constructor(container: HTMLElement, opts: PlotOptions = {}) {
    this.container = container
    this.title = opts.title ?? ''
    this.subtitle = opts.subtitle ?? ''
    this.titleStyle = opts.titleStyle ?? {}
    this.frame = opts.frame ?? true
    this.theme = opts.theme ?? lightTheme
    this.xPadding = opts.xPadding ?? null
    this.yPadding = opts.yPadding ?? 0.05
    this.margins = opts.margins ?? null
    this.xAxis = this.addAxis({ grid: true, ...opts.xAxis, edge: 'bottom' })
    this.yAxis = this.addAxis({ grid: true, ...opts.yAxis, edge: 'left' })
    this.yAxis.min = -1
    if (opts.xLabel !== undefined) this.xAxis.label = opts.xLabel
    if (opts.yLabel !== undefined) this.yAxis.label = opts.yLabel
    if (opts.frameless) {
      this.xAxis.visible = this.yAxis.visible = this.frame = false
      this.margins = { left: 0, right: 0, top: 0, bottom: 0, ...opts.margins }
    }
    this.followWindow = opts.followWindow ?? 0

    this.canvas = document.createElement('canvas')
    // the canvas is absolutely positioned so its size does not feed back into the container (avoids a resize loop)
    if (getComputedStyle(container).position === 'static') container.style.position = 'relative'
    Object.assign(this.canvas.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', touchAction: 'none' })
    container.appendChild(this.canvas)
    this.renderer = this.createRenderer(opts.renderer ?? 'webgl')
    this.textLayer = new TextLayer(container)
    this.layout = computeLayout(this, 1, 1, 1, this.theme)
    this.interaction = new Interaction(this, opts.interaction === false ? { enabled: false } : opts.interaction)

    this.resizeObs = new ResizeObserver(() => this.handleResize())
    this.resizeObs.observe(container)
    document.fonts?.addEventListener('loadingdone', this.onFontsLoaded)
    this.handleResize()
  }

  private createRenderer(kind: RendererKind): Renderer {
    if (kind === 'webgl') {
      try {
        const r = new WebGLRenderer(this.canvas)
        r.restoreCallback = () => this.invalidate()
        return r
      } catch (e) {
        console.warn('[rtplot] WebGL is not available, using Canvas 2D', e)
        // a canvas that got as far as a WebGL context can no longer give a 2D one (nothing else uses this one yet)
        const canvas = this.canvas.cloneNode() as HTMLCanvasElement
        this.canvas.replaceWith(canvas)
        ;(this as { canvas: HTMLCanvasElement }).canvas = canvas
      }
    }
    return new Canvas2DRenderer(this.canvas)
  }

  /** The backend actually in use */
  get rendererKind(): RendererKind {
    return this.renderer.kind as RendererKind
  }

  // ===================== Items =====================

  add<T extends Plottable>(p: T): T {
    this.series.push(p)
    p.onChange = () => this.invalidate()
    p.onAdd?.(this)
    this.invalidate()
    return p
  }

  remove(p: Plottable) {
    const i = this.series.indexOf(p)
    if (i < 0) return
    this.series.splice(i, 1)
    this.interaction.forget(p)
    p.onChange = null
    p.onRemove?.(this)
    this.invalidate()
  }

  /** Remove everything */
  clear() {
    for (const p of [...this.series]) this.remove(p)
  }

  // ===================== Axes =====================

  /** Add a further axis. Items use it when it is set as their xAxis / yAxis. */
  addAxis(opts: AxisOptions): Axis {
    const a = new Axis(opts)
    this.axes.push(a)
    this.invalidate()
    return a
  }

  /** Remove an axis added with addAxis(); items that used it move to the primary axis */
  removeAxis(a: Axis) {
    const i = this.axes.indexOf(a)
    if (i < 0 || a === this.xAxis || a === this.yAxis) return
    this.axes.splice(i, 1)
    for (const p of this.series) {
      if (p.xAxis === a) p.xAxis = null
      if (p.yAxis === a) p.yAxis = null
    }
    this.invalidate()
  }

  // Shortcuts for the primary axes. Call invalidate() after assigning, or use setXLimits / setYLimits.
  get xMin() { return this.xAxis.min }
  set xMin(v: number) { this.xAxis.min = v }
  get xMax() { return this.xAxis.max }
  set xMax(v: number) { this.xAxis.max = v }
  get yMin() { return this.yAxis.min }
  set yMin(v: number) { this.yAxis.min = v }
  get yMax() { return this.yAxis.max }
  set yMax(v: number) { this.yAxis.max = v }
  /** true → X fits the data (static) or follows the newest sample (streaming) */
  get autoX() { return this.xAxis.auto }
  set autoX(v: boolean) { this.xAxis.auto = v }
  /** true → Y fits the data currently in view */
  get autoY() { return this.yAxis.auto }
  set autoY(v: boolean) { this.yAxis.auto = v }
  get xLabel() { return this.xAxis.label }
  set xLabel(v: string) { this.xAxis.label = v }
  get yLabel() { return this.yAxis.label }
  set yLabel(v: string) { this.yAxis.label = v }

  /** > 0 → streaming mode: the X axis follows the newest data. For other behavior set xAxis.viewMode. */
  get followWindow() {
    const m = this.xAxis.viewMode
    return m instanceof FollowMode ? m.window : 0
  }
  set followWindow(w: number) {
    const m = this.xAxis.viewMode
    if (w > 0) {
      if (m instanceof FollowMode) m.window = w
      else this.xAxis.viewMode = new FollowMode(w)
    } else if (m instanceof FollowMode) this.xAxis.viewMode = null
  }

  setXLimits(min: number, max: number) {
    this.xAxis.setLimits(min, max)
    this.viewChanged()
  }

  setYLimits(min: number, max: number) {
    this.yAxis.setLimits(min, max)
    this.viewChanged()
  }

  /** Auto-scale all axes (and resume following in streaming mode), or only the given one */
  autoScale(axis?: Axis) {
    for (const a of axis ? [axis] : this.axes) a.auto = true
    for (const a of this.axes) if (a.auto) a.forceFit = true
    this.updateLimits()
    this.viewChanged()
  }

  getState(): AxisState {
    return { xMin: this.xMin, xMax: this.xMax, yMin: this.yMin, yMax: this.yMax, autoX: this.autoX, autoY: this.autoY, followWindow: this.followWindow }
  }

  /** Apply the state of a linked plot (does not emit the event again) */
  applyState(s: AxisState, axes: { x: boolean; y: boolean }) {
    if (axes.x) {
      this.xMin = s.xMin
      this.xMax = s.xMax
      this.autoX = s.autoX
      if (this.followWindow > 0 && s.followWindow > 0) this.followWindow = s.followWindow
    }
    if (axes.y) {
      this.yMin = s.yMin
      this.yMax = s.yMax
      this.autoY = s.autoY
    }
    this.invalidate()
  }

  /** Call after changing axis limits, so listeners (e.g. linked plots) follow. Also redraws. */
  viewChanged() {
    if (this.rules.length > 0) this.applyRules() // listeners get the final limits
    this.invalidate()
    const st = this.getState()
    for (const fn of this.listeners) fn(st, this)
  }

  /** Listen for view changes made by the user. Returns an unsubscribe function. */
  onViewChange(fn: ViewListener) {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private updateLimits(now = this.frameTime || performance.now()) {
    for (const r of this.rules) r.before?.(this)
    this.followed = autoScale(this, this.layout, now)
    for (const a of this.axes) a.validate()
    if (this.rules.length === 0) return
    this.fitted = this.axes.filter((a) => a.auto).map((axis) => ({ axis, min: axis.min, max: axis.max }))
    this.applyRules()
  }

  private applyRules(exporting = false) {
    for (const r of this.rules) r.apply(this, exporting)
    for (const a of this.axes) a.validate()
  }

  /**
   * Compute the layout for the current limits. Rules may depend on the size of the plot area, which in turn
   * depends on the labels, so apply them again if it is not the size they were applied to.
   */
  private settleLayout(compute: () => Layout, exporting: boolean) {
    for (let i = 0; ; i++) {
      const { w, h } = this.layout.plot
      this.layout = compute()
      if (this.rules.length === 0 || i === 2 || (this.layout.plot.w === w && this.layout.plot.h === h)) return
      // start again from the data, not from limits already adapted to the other size
      if (!exporting) for (const { axis, min, max } of this.fitted) {
        if (!axis.auto) continue
        axis.min = min
        axis.max = max
      }
      this.applyRules(exporting)
    }
  }

  // ===================== Coordinates =====================

  /** Position in CSS pixels within the canvas → data coordinates (default: on the primary axes) */
  pxToData(x: number, y: number, xAxis?: Axis | null, yAxis?: Axis | null): { x: number; y: number } {
    const v = createView(this.layout, xAxis ?? this.xAxis, yAxis ?? this.yAxis, null)
    return { x: v.pxToX(x * v.dpr), y: v.pxToY(y * v.dpr) }
  }

  /** Data coordinates → CSS pixels within the canvas */
  dataToPx(x: number, y: number, xAxis?: Axis | null, yAxis?: Axis | null): { x: number; y: number } {
    const v = createView(this.layout, xAxis ?? this.xAxis, yAxis ?? this.yAxis, null)
    return { x: v.xToPx(x) / v.dpr, y: v.yToPx(y) / v.dpr }
  }

  /** Data value of an axis at a position in CSS pixels within the canvas */
  valueAt(axis: Axis, x: number, y: number): number {
    return axis.horizontal ? this.pxToData(x, y, axis).x : this.pxToData(x, y, null, axis).y
  }

  /** The data point closest to a position in CSS pixels, among all items; null if there is none nearby */
  nearest(x: number, y: number, opts?: NearestOptions): PlotHit | null {
    return nearestPoint(this, x, y, opts)
  }

  /** Listen for mouse, pen and touch events, with positions in data coordinates. Returns an unsubscribe function. */
  on<K extends PlotEventType>(type: K, fn: (e: PlotEvents[K]) => void): () => void {
    return this.interaction.on(type, fn)
  }

  /** The view of an item as in the last frame (device pixels), e.g. to call its nearest() or hit() */
  viewOf(p: Plottable): View {
    return createView(this.layout, p.xAxis ?? this.xAxis, p.yAxis ?? this.yAxis, p)
  }

  // ===================== Drawing =====================

  /** Request a redraw on the next frame (multiple calls are merged into 1 draw) */
  invalidate() {
    if (this.frameRequested || this.destroyed) return
    this.frameRequested = true
    requestAnimationFrame((t) => {
      // the rAF timestamp follows vsync and does not have the reduced precision of performance.now()
      // on Firefox → steadier scrolling speed
      this.frameTime = t
      this.frameRequested = false
      if (!this.destroyed) this.render()
    })
  }

  /** Called after every draw (used to update stats in the UI) */
  onRender(fn: () => void) {
    this.renderListeners.add(fn)
    return () => this.renderListeners.delete(fn)
  }

  private handleResize() {
    const rect = this.container.getBoundingClientRect()
    this.dpr = window.devicePixelRatio || 1
    const cssW = Math.max(1, Math.floor(rect.width))
    const cssH = Math.max(1, Math.floor(rect.height))
    this.renderer.resize(Math.round(cssW * this.dpr), Math.round(cssH * this.dpr))
    // draw immediately (synchronously) to avoid a white flash while the window is being resized
    this.render()
  }

  render() {
    const t0 = performance.now()
    const { width, height } = this.canvas
    // auto-scaling needs the size of the plot area, so do not use one from before a resize
    if (this.layout.width !== width || this.layout.height !== height) this.layout = computeLayout(this, width, height, this.dpr, this.theme)
    this.updateLimits()
    this.settleLayout(() => computeLayout(this, width, height, this.dpr, this.theme), false)

    this.textLayer.begin(this.dpr, this.layout.plot)
    drawScene(this, this.renderer, this.textLayer, this.layout)
    this.interaction.drawOverlay(this.textLayer, this.layout)
    this.textLayer.end()

    let drawn = 0, total = 0
    for (const s of this.series) {
      total += s.count
      if (s.visible) drawn += s.lastDrawnPoints
    }
    this.stats.drawnPoints = drawn
    this.stats.totalPoints = total
    this.stats.renderMs = performance.now() - t0
    // is it scrolling continuously (needs a redraw every frame even without new data)?
    // (only axes that have data: a view mode without data is not updated, so it would never come to rest)
    const animating = this.followed.some((a) => a.auto && a.viewMode?.animating)
    // fps is only meaningful while scrolling continuously (streaming)
    if (!animating) {
      this.stats.fps = 0
      this.fpsFrames = 0
      this.fpsSince = t0
    } else this.fpsFrames++
    if (this.fpsFrames > 0 && t0 - this.fpsSince >= 1000) {
      this.stats.fps = (this.fpsFrames * 1000) / (t0 - this.fpsSince)
      this.fpsFrames = 0
      this.fpsSince = t0
    }
    for (const fn of this.renderListeners) fn()
    if (animating) this.invalidate()
  }

  /**
   * Draw the plot as it is now (same axis limits) with another renderer, at any size, without touching the
   * screen. Only rules can change the limits, e.g. SquareUnits when the image has another shape. Returns the texts, which the caller has to draw on top: x/y are output pixels, while font sizes,
   * padding etc. still have to be multiplied by `scale`. Texts with `clip` are cut off at `layout.plot`.
   */
  renderTo(r: Renderer, opts: RenderToOptions = {}): { layout: Layout; texts: TextCommand[] } {
    const scale = opts.scale ?? 1
    const w = Math.max(1, Math.round((opts.width ?? this.canvas.width / this.dpr) * scale))
    const h = Math.max(1, Math.round((opts.height ?? this.canvas.height / this.dpr) * scale))
    const compute = () => computeLayout(this, w, h, scale, opts.theme ?? this.theme)
    const restore = this.saveLimits()
    try {
      // changes made just now have not been drawn yet
      if (this.frameRequested) this.updateLimits(performance.now())
      const onScreen = this.layout
      this.settleLayout(compute, true)
      const { layout } = this
      this.layout = onScreen
      const text = new TextRecorder()
      r.resize(w, h)
      drawScene(this, r, text, layout)
      return { layout, texts: text.commands }
    } finally {
      restore()
    }
  }

  /** Returns a function that brings back the current limits, layout and scrolling state */
  private saveLimits(): () => void {
    const { layout, followed, fitted } = this
    const axes = this.axes.map((axis) => {
      const { min, max, auto, forceFit, viewMode } = axis
      return { axis, limits: { min, max, auto, forceFit }, viewMode, state: { ...viewMode } }
    })
    return () => {
      Object.assign(this, { layout, followed, fitted })
      for (const { axis, limits, viewMode, state } of axes) {
        Object.assign(axis, limits)
        if (viewMode) Object.assign(viewMode, state)
      }
    }
  }

  // ===================== Export =====================

  /** The plot as it is now, as an image file. Default: PNG at the size and resolution on screen. */
  toBlob(opts?: exporter.ImageOptions) {
    return exporter.toBlob(this, opts)
  }
  /** The plot as it is now, as SVG source */
  toSvg(opts?: exporter.ExportOptions) {
    return exporter.toSvg(this, opts)
  }
  /** Download as an image; the extension (.png, .jpg, .webp) chooses the format */
  saveImage(filename?: string, opts?: exporter.ImageOptions) {
    return exporter.saveImage(this, filename, opts)
  }
  saveSvg(filename?: string, opts?: exporter.ExportOptions) {
    exporter.saveSvg(this, filename, opts)
  }
  /** Copy to the clipboard as an image. Browsers allow this only on https or localhost, and after a click or key press. */
  copyImage(opts?: exporter.ExportOptions) {
    return exporter.copyImage(this, opts)
  }

  destroy() {
    this.destroyed = true
    this.resizeObs.disconnect()
    document.fonts?.removeEventListener('loadingdone', this.onFontsLoaded)
    this.interaction.destroy()
    for (const p of [...this.series]) {
      p.onChange = null
      p.onRemove?.(this)
    }
    this.renderer.destroy()
    this.textLayer.destroy()
    this.canvas.remove()
    this.listeners.clear()
    this.renderListeners.clear()
  }
}
