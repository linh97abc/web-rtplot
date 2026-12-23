import type { Axis, Limits } from '../axes/Axis.js'
import { regionAt, type Layout } from '../axes/layout.js'
import type { Plot } from '../Plot.js'
import type { DragHandle, DragInfo, Plottable, Range } from '../Plottable.js'
import { putText, type TextSurface } from '../text/text.js'
import { defaultBindings, findBinding, mergeBindings, splitAction, type Bindings, type Trigger } from './bindings.js'
import { PlotMouseEvent, type PlotEvents, type PlotEventType, type SelectEvent } from './events.js'
import { topmostFirst } from './nearest.js'

export interface InteractionOptions {
  /** false = no panning, zooming, dragging or keyboard; events are still reported (default true) */
  enabled?: boolean
  /** Changes to the default mouse bindings, e.g. `{ left: 'box', 'shift+left': 'pan', right: null }` */
  bindings?: Bindings
  /**
   * 'all': one finger pans, two fingers zoom (default). 'pinch': only two fingers, so one finger scrolls the page.
   * 'none': touch is left to the browser.
   */
  touch?: 'all' | 'pinch' | 'none'
  /** Let items be dragged that offer it (default true) */
  handles?: boolean
  /** Arrow keys pan, + and - zoom (with Shift: Y only), 0 or Home auto-scales. Makes the plot focusable. Default false. */
  keyboard?: boolean
  /** CSS cursor over the plot (default 'crosshair') */
  cursor?: string
  /** Show the coordinates of the mouse in the top right corner (default true) */
  coordinates?: boolean
}

export interface Point {
  x: number
  y: number
}

interface SavedLimits extends Limits {
  auto: boolean
}

interface Drag {
  mode: 'pan' | 'zoom' | 'box' | 'select'
  /** The axis the drag started on, or null for the plot area */
  axis: Axis | null
  start: Point
  /** State of the affected axes at the start */
  from: Map<Axis, SavedLimits>
  /** Which directions a box covers; the other one is drawn over the whole plot area */
  x: boolean
  y: boolean
}

/** A plottable being dragged */
interface Grab {
  item: Plottable
  handle: DragHandle
  /** Data coordinates of the start */
  startX: number
  startY: number
  moved: boolean
  /** The latest position and event */
  last: Point
  event: PointerEvent
}

interface Pinch {
  ids: [number, number]
  start: [Point, Point]
  axis: Axis | null
  from: Map<Axis, SavedLimits>
  /** Zoom factor already passed on to view modes */
  passed: Map<Axis, number>
}

/** A button held down, to tell clicks from drags */
interface Press extends Point {
  id: number
  button: number
  moved: boolean
}

/** Movement in CSS pixels before a press counts as a drag instead of a click */
const CLICK_SLOP = 3
const TOUCH_SLOP = 10
const DOUBLE_TAP_MS = 350
/** Fraction of the plot moved per arrow key */
const KEY_PAN = 0.1
const KEY_ZOOM = 1.25

const BUTTONS: readonly (Trigger | undefined)[] = ['left', 'middle', 'right']

/**
 * Mouse, touch and keyboard handling. The defaults (see bindings.ts to change them):
 *  - Wheel: zoom X  ·  Shift+wheel: zoom Y  ·  Ctrl+wheel: zoom both (X and Y swap when all signals are vertical)
 *  - Wheel over an axis: zoom that axis only
 *  - Left drag: pan  ·  Right drag: continuous zoom  ·  Middle drag or Alt+left drag: zoom to a selected box
 *  - Double-click: auto-scale (and resume following when streaming); on an axis: that axis only
 *  - Left drag / click on a plottable that offers a DragHandle: goes to that plottable
 *  - Touch: one finger pans, two fingers zoom, double-tap auto-scales
 *  - Escape while dragging: back to how it was
 */
export class Interaction {
  private plot: Plot
  private canvas: HTMLCanvasElement
  private boxEl: HTMLDivElement
  private opts: Required<InteractionOptions>
  private listeners = new Map<PlotEventType, Set<(e: never) => void>>()
  private destroyListeners = new Set<() => void>()
  private drag: Drag | null = null
  private grab: Grab | null = null
  private pinch: Pinch | null = null
  private press: Press | null = null
  private touches = new Map<number, Point>()
  private lastTap = { time: -1e9, x: 0, y: 0 }
  /** Time of the last double-tap handled here, to ignore the dblclick the browser may add */
  private doubleTapped = -1e9
  /** Mouse position in CSS pixels within the canvas; null when it is outside */
  mouse: Point | null = null

  constructor(plot: Plot, opts: InteractionOptions = {}) {
    this.plot = plot
    this.canvas = plot.canvas
    this.opts = { enabled: true, bindings: { ...defaultBindings }, touch: 'all', handles: true, keyboard: false, cursor: 'crosshair', coordinates: true }
    this.boxEl = document.createElement('div')
    Object.assign(this.boxEl.style, {
      position: 'absolute', display: 'none', pointerEvents: 'none',
      background: 'rgba(100,150,255,0.15)', border: '1px solid rgba(100,150,255,0.9)',
    })
    plot.container.appendChild(this.boxEl)
    this.configure(opts)
    this.bindEvents()
  }

  /** The current settings; change them with configure() */
  get options(): Readonly<Required<InteractionOptions>> {
    return this.opts
  }

  /** Change some settings. `bindings` are added to the current ones. */
  configure(opts: InteractionOptions) {
    const o = this.opts
    if (opts.bindings) o.bindings = mergeBindings(o.bindings, opts.bindings)
    for (const k of ['enabled', 'touch', 'handles', 'keyboard', 'cursor', 'coordinates'] as const) {
      if (opts[k] !== undefined) Object.assign(o, { [k]: opts[k] })
    }
    if (!o.enabled) this.cancel()
    const st = this.canvas.style
    st.touchAction = !o.enabled || o.touch === 'none' ? 'auto' : o.touch === 'pinch' ? 'pan-x pan-y' : 'none'
    st.cursor = o.cursor
    if (o.enabled && o.keyboard) this.canvas.tabIndex = 0
    else this.canvas.removeAttribute('tabindex')
    this.plot.invalidate()
  }

  on<K extends PlotEventType>(type: K, fn: (e: PlotEvents[K]) => void): () => void {
    let set = this.listeners.get(type)
    if (!set) this.listeners.set(type, (set = new Set()))
    set.add(fn as (e: never) => void)
    return () => set.delete(fn as (e: never) => void)
  }

  private has(type: PlotEventType) {
    return (this.listeners.get(type)?.size ?? 0) > 0
  }

  private emit<K extends PlotEventType>(type: K, e: PlotEvents[K]) {
    for (const fn of [...(this.listeners.get(type) ?? [])]) (fn as (e: PlotEvents[K]) => void)(e)
  }

  /** Called when the plot is destroyed, for helpers that add elements of their own */
  onDestroy(fn: () => void): () => void {
    this.destroyListeners.add(fn)
    return () => this.destroyListeners.delete(fn)
  }

  /** Report a mouse event; false = a listener prevented the default action */
  private emitMouse(type: Exclude<PlotEventType, 'select'>, p: Point, button: number, original: MouseEvent, item: Plottable | null = null): boolean {
    if (!this.has(type)) return true
    const e = new PlotMouseEvent(this.plot, p.x, p.y, this.regionAt(p.x, p.y), button, item, original)
    this.emit(type, e)
    return !e.defaultPrevented
  }

  /** Drawn on top of the plot on screen, but not in exports */
  drawOverlay(text: TextSurface, l: Layout) {
    const plot = this.plot, d = l.dpr, { x, y, w, h } = l.plot
    // cursor coordinates
    if (this.opts.coordinates && this.mouse && this.regionAt(this.mouse.x, this.mouse.y) === 'plot') {
      const p = plot.pxToData(this.mouse.x, this.mouse.y)
      const fmt = (a: Axis, v: number) => l.slots.find((s) => s.axis === a)!.ticks.format(v)
      putText(text, l.theme, `x=${fmt(plot.xAxis, p.x)}  y=${fmt(plot.yAxis, p.y)}`, x + w - 6 * d, y + 7.5 * d, { h: 'right' })
    }
    // status
    const paused = plot.axes.find((a) => a.viewMode?.pausedText && !a.auto)
    if (paused) putText(text, l.theme, paused.viewMode!.pausedText!, x + 6 * d, y + 7.5 * d, { color: '#e0a030' })

    // rectangle for box zoom and selecting
    const g = this.drag
    if ((g?.mode === 'box' || g?.mode === 'select') && this.mouse) {
      const { x: x0, y: y0 } = g.start, { x: x1, y: y1 } = this.mouse
      Object.assign(this.boxEl.style, {
        display: 'block',
        left: (g.x ? Math.min(x0, x1) : x / d) + 'px', width: (g.x ? Math.abs(x1 - x0) : w / d) + 'px',
        top: (g.y ? Math.min(y0, y1) : y / d) + 'px', height: (g.y ? Math.abs(y1 - y0) : h / d) + 'px',
        borderStyle: g.mode === 'select' ? 'dashed' : 'solid',
      })
    } else if (this.boxEl.style.display !== 'none') this.boxEl.style.display = 'none'
  }

  destroy() {
    // an item being dragged stays where it is now, and is told that the drag is over
    const { grab } = this
    this.release()
    if (grab?.moved) grab.handle.end?.(this.dragInfo(grab, grab.last, grab.event))
    for (const fn of [...this.destroyListeners]) fn()
    this.unbindEvents()
    window.removeEventListener('keydown', this.onEscape, true)
    this.boxEl.remove()
    this.listeners.clear()
  }

  /** Called when an item has been removed from the plot: stop dragging it, without calling its handle again */
  forget(item: Plottable) {
    if (this.grab?.item !== item) return
    const id = this.press?.id
    this.release()
    if (id !== undefined && this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id)
  }

  // ===================== Helpers =====================

  private regionAt(cx: number, cy: number) {
    const d = this.plot.layout.dpr
    return regionAt(this.plot.layout, cx * d, cy * d)
  }

  /** The topmost handle at a position */
  private findHandle({ x, y }: Point): { item: Plottable; handle: DragHandle } | null {
    if (!this.opts.enabled || !this.opts.handles) return null
    const { plot } = this, d = plot.layout.dpr
    for (const item of topmostFirst(plot)) {
      const handle = item.hit?.(x * d, y * d, plot.viewOf(item))
      if (handle) return { item, handle }
    }
    return null
  }

  private dragInfo(g: Grab, p: Point, event: PointerEvent): DragInfo {
    const view = this.plot.viewOf(g.item)
    const px = p.x * view.dpr, py = p.y * view.dpr
    return { x: view.pxToX(px), y: view.pxToY(py), startX: g.startX, startY: g.startY, px, py, view, event }
  }

  /** The axes an action applies to: the one the mouse is on, or all of the wanted directions */
  private axesFor(region: 'plot' | Axis, x: boolean, y: boolean): Axis[] {
    if (region !== 'plot') return [region]
    return this.plot.axes.filter((a) => (a.horizontal ? x : y))
  }

  /** Is Y the independent direction of everything shown (vertical signals)? Items ignored by auto-scale do not count. */
  private vertical(): boolean {
    const counts = (p: Plottable) => p.getXRange() !== null || p.getYRange() !== null
    const items = this.plot.series.filter((p) => p.visible)
    return !items.some((p) => p.independent === 'x' && counts(p)) && items.some((p) => p.independent === 'y' && counts(p))
  }

  private save(axes: Axis[]) {
    return new Map<Axis, SavedLimits>(axes.map((a) => [a, { min: a.min, max: a.max, auto: a.auto }]))
  }

  private restore(from: Map<Axis, SavedLimits>) {
    for (const [a, s] of from) Object.assign(a, s)
    this.plot.viewChanged()
  }

  /** Position along an axis as a fraction of its length, 0 = min, 1 = max */
  private fraction(a: Axis, p: Point): number {
    const { plot: r, dpr } = this.plot.layout
    const t = a.horizontal ? (p.x * dpr - r.x) / r.w : 1 - (p.y * dpr - r.y) / r.h
    return a.inverted ? 1 - t : t
  }

  /** Movement along an axis as a fraction of its length */
  private shift(a: Axis, dx: number, dy: number): number {
    const { plot: r, dpr } = this.plot.layout
    return ((a.inverted ? -1 : 1) * (a.horizontal ? dx : -dy) * dpr) / (a.horizontal ? r.w : r.h)
  }

  /** `from` zoomed by `factor` around the value at the fraction `t` */
  private zoomedAt(a: Axis, from: Limits, t: number, factor: number): Limits {
    const s = a.scale, u0 = s.forward(from.min), u1 = s.forward(from.max)
    return a.zoomed(from, s.inverse(u0 + (u1 - u0) * t), factor)
  }

  /** Zoom around a position, right now */
  private zoomBy(axes: Axis[], p: Point, factor: number) {
    for (const a of axes) {
      if (a.auto && a.viewMode?.zoom) {
        // streaming: zoom = change the window width, with the edge still following new data
        a.viewMode.zoom(factor, a)
        continue
      }
      const { min, max } = a.zoomed(a, this.plot.valueAt(a, p.x, p.y), factor)
      a.setLimits(min, max)
    }
    this.plot.viewChanged()
  }

  private panBy(axes: Axis[], dx: number, dy: number) {
    for (const a of axes) {
      const t = this.shift(a, dx, dy)
      if (t === 0) continue
      const { min, max } = a.panned(a, -t)
      a.setLimits(min, max)
    }
    this.plot.viewChanged()
  }

  private autoScale(region: 'plot' | Axis | null) {
    // on an axis: that axis only
    this.plot.autoScale(region === null || region === 'plot' ? undefined : region)
  }

  // ===================== Mouse =====================

  private onWheel = (e: WheelEvent) => {
    const p = this.localPos(e)
    const region = this.regionAt(p.x, p.y)
    const proceed = this.emitMouse('wheel', p, -1, e)
    if (!this.opts.enabled) return
    const { action } = findBinding(this.opts.bindings, 'wheel', e)
    if (!action) return
    e.preventDefault()
    if (region === null || !proceed) return
    const { kind, x, y } = splitAction(action, this.vertical())
    const axes = this.axesFor(region, x, y)
    // normalize: a mouse is usually ~100 per notch, a trackpad less
    const unit = e.deltaMode === 1 ? 33 : 1
    // some browsers turn Shift+wheel into horizontal scrolling
    const delta = Math.max(-300, Math.min(300, (e.deltaY || (e.shiftKey ? e.deltaX : 0)) * unit))
    if (kind === 'zoom') this.zoomBy(axes, p, Math.exp(delta * 0.0025)) // > 1 → zoom out
    else if (kind === 'pan') {
      if (x && y) this.panBy(axes, -e.deltaX * unit, -e.deltaY * unit)
      else this.panBy(axes, -(delta || e.deltaX * unit), -delta)
    } else if (kind === 'autoScale') this.autoScale(region)
  }

  private onPointerDown = (e: PointerEvent) => {
    const { plot, opts } = this
    const p = this.localPos(e)
    if (e.pointerType === 'touch' && opts.enabled && opts.touch !== 'none') {
      this.touches.set(e.pointerId, p)
      if (this.touches.size === 2) {
        this.startPinch()
        return
      }
      if (this.touches.size > 2) return
    }
    if (this.drag || this.grab || this.pinch) return
    this.press = { ...p, id: e.pointerId, button: e.button, moved: false }
    // preventDefault() below keeps the browser from doing this
    if (opts.enabled && opts.keyboard) this.canvas.focus({ preventScroll: true })
    const region = this.regionAt(p.x, p.y)
    if (!this.emitMouse('down', p, e.button, e) || !opts.enabled) return
    if (e.pointerType === 'touch' && opts.touch === 'none') return
    const trigger = BUTTONS[e.button]
    if (!trigger) return
    const { action, plain } = findBinding(opts.bindings, trigger, e)

    if (e.button === 0 && plain) {
      const hit = this.findHandle(p)
      if (hit) {
        const at = plot.pxToData(p.x, p.y, hit.item.xAxis, hit.item.yAxis)
        this.grab = { ...hit, startX: at.x, startY: at.y, moved: false, last: p, event: e }
        this.begin(e)
        return
      }
    }
    if (region === null || !action || (e.pointerType === 'touch' && opts.touch === 'pinch')) return
    const { kind, x, y } = splitAction(action, this.vertical())
    if (kind === 'autoScale') {
      this.autoScale(region)
      return
    }
    this.startDrag(kind, region, p, x, y)
    this.begin(e)
  }

  private startDrag(mode: Drag['mode'], region: 'plot' | Axis, p: Point, x: boolean, y: boolean) {
    const axis = region === 'plot' ? null : region
    if (axis) x = y = true
    this.drag = { mode, axis, start: p, from: this.save(this.axesFor(region, x, y)), x, y }
    this.mouse = p
  }

  /** A drag of any kind has started */
  private begin(e: PointerEvent) {
    e.preventDefault()
    this.canvas.setPointerCapture(e.pointerId)
    window.addEventListener('keydown', this.onEscape, true)
  }

  private onPointerMove = (e: PointerEvent) => {
    const { plot, press, grab } = this
    const p = this.localPos(e)
    if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, p)
    if (this.pinch) {
      if (this.pinch.ids.includes(e.pointerId)) this.updatePinch()
      return
    }
    if (this.isOther(e)) return
    this.mouse = p
    const slop = e.pointerType === 'touch' ? TOUCH_SLOP : CLICK_SLOP
    if (press && Math.hypot(p.x - press.x, p.y - press.y) >= slop) press.moved = true
    this.emitMouse('move', p, -1, e)
    if (grab) {
      if (!grab.moved && !press?.moved) return
      grab.moved = true
      grab.last = p
      grab.event = e
      grab.handle.drag?.(this.dragInfo(grab, p, e))
      plot.invalidate()
      return
    }
    const g = this.drag
    if (g && (g.mode === 'pan' || g.mode === 'zoom')) {
      this.updateDrag(g, p)
      return
    }
    if (!g) this.setCursor(this.findHandle(p)?.handle.cursor)
    plot.invalidate()
  }

  /** While something is dragged, only the finger or mouse that started it counts */
  private isOther(e: PointerEvent): boolean {
    return (this.drag !== null || this.grab !== null) && this.press?.id !== e.pointerId
  }

  private updateDrag(g: Drag, p: Point) {
    const { dpr } = this.plot.layout
    const dx = p.x - g.start.x, dy = p.y - g.start.y
    for (const [a, from] of g.from) {
      const moved = a.horizontal ? dx : -dy // to the right / up = positive
      if (moved === 0 && a.auto) continue
      const to = g.mode === 'pan'
        ? a.panned(from, -this.shift(a, dx, dy))
        // around the point where the drag started; right/up = zoom in
        : this.zoomedAt(a, from, this.fraction(a, g.start), Math.exp(-moved * dpr * 0.005))
      a.setLimits(to.min, to.max)
    }
    this.plot.viewChanged()
  }

  private setCursor(cursor = this.opts.cursor) {
    if (this.canvas.style.cursor !== cursor) this.canvas.style.cursor = cursor
  }

  private onPointerUp = (e: PointerEvent) => {
    const { plot, grab, drag, press } = this
    const p = this.localPos(e)
    const cancelled = e.type === 'pointercancel'
    this.touches.delete(e.pointerId)
    if (this.pinch) {
      if (this.pinch.ids.includes(e.pointerId)) this.endPinch()
      return
    }
    // another button of the same mouse
    if (press && press.id !== e.pointerId) return
    this.release()
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId)

    if (grab) {
      const info = this.dragInfo(grab, p, e)
      if (grab.moved) grab.handle.end?.(info)
      else if (!cancelled) grab.handle.click?.(info)
    } else if (drag?.mode === 'box' && !cancelled) this.zoomToBox(drag, p)
    else if (drag?.mode === 'select' && !cancelled) this.select(drag, p, e)

    if (press && !press.moved && !cancelled) {
      // a finger never stays completely still: a tap should not move the axes
      if (drag && e.pointerType === 'touch') this.restore(drag.from)
      if (press.button === 2 && this.has('menu')) {
        // the button may have moved a little: that was not meant as a zoom
        if (drag) this.restore(drag.from)
        this.emitMouse('click', p, 2, e, grab?.item)
        this.emitMouse('menu', p, 2, e)
      } else this.emitMouse('click', p, press.button, e, grab?.item)
      if (e.pointerType === 'touch') this.onTap(p, e)
    }
    plot.invalidate()
  }

  private release() {
    this.grab = this.drag = this.press = null
    window.removeEventListener('keydown', this.onEscape, true)
  }

  private zoomToBox(g: Drag, p: Point) {
    const { plot } = this
    for (const a of g.from.keys()) {
      if (Math.abs(a.horizontal ? p.x - g.start.x : p.y - g.start.y) <= 4) continue
      a.setLimits(plot.valueAt(a, g.start.x, g.start.y), plot.valueAt(a, p.x, p.y))
    }
    plot.viewChanged()
  }

  private select(g: Drag, p: Point, original: PointerEvent) {
    const { plot } = this
    const range = (a: Axis): Range => {
      const u = plot.valueAt(a, g.start.x, g.start.y), v = plot.valueAt(a, p.x, p.y)
      return [Math.min(u, v), Math.max(u, v)]
    }
    const items: SelectEvent['items'] = []
    for (const item of topmostFirst(plot)) {
      const indices = item.pointsIn?.(range(item.xAxis ?? plot.xAxis), range(item.yAxis ?? plot.yAxis))
      if (indices?.length) items.push({ item, indices })
    }
    this.emit('select', { plot, x: range(plot.xAxis), y: range(plot.yAxis), items, original })
  }

  /** Is a mouse button or finger dragging something? */
  get dragging() {
    return this.pinch !== null || this.grab?.moved === true || (this.drag !== null && this.press?.moved === true)
  }

  /** Give up what is being dragged and put everything back as it was */
  cancel() {
    const { grab, drag, pinch, press } = this
    this.release()
    this.pinch = null
    this.touches.clear()
    if (grab?.moved) {
      const d = this.plot.viewOf(grab.item)
      const start = { x: d.xToPx(grab.startX) / d.dpr, y: d.yToPx(grab.startY) / d.dpr }
      const info = { ...this.dragInfo(grab, start, grab.event), x: grab.startX, y: grab.startY }
      if (grab.handle.cancel) grab.handle.cancel(info)
      else {
        grab.handle.drag?.(info)
        // its callback may have removed the item
        if (this.plot.series.includes(grab.item)) grab.handle.end?.(info)
      }
    }
    const from = drag?.from ?? pinch?.from
    if (from) this.restore(from)
    if (press && this.canvas.hasPointerCapture(press.id)) this.canvas.releasePointerCapture(press.id)
    this.plot.invalidate()
  }

  private onEscape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return
    e.preventDefault()
    e.stopPropagation()
    this.cancel()
  }

  private onLeave = (e: PointerEvent) => {
    if (this.isOther(e)) return
    this.mouse = null
    this.emitMouse('leave', this.localPos(e), -1, e)
    this.plot.invalidate()
  }

  private onDblClick = (e: MouseEvent) => {
    if (e.timeStamp - this.doubleTapped < 1000) return
    this.doubleClick(this.localPos(e), e)
  }

  private doubleClick(p: Point, e: MouseEvent) {
    const hit = this.findHandle(p)
    if (!this.emitMouse('dblclick', p, 0, e, hit?.item) || !this.opts.enabled || hit) return
    if (findBinding(this.opts.bindings, 'double', e).action === 'autoScale') this.autoScale(this.regionAt(p.x, p.y))
  }

  private onContextMenu = (e: MouseEvent) => {
    const menu = this.has('menu')
    // with nothing to do for the right button, the browser may show its own menu
    if (!menu && !(this.opts.enabled && findBinding(this.opts.bindings, 'right', e).action)) return
    e.preventDefault()
    // For the right mouse button the menu waits until it is released, in case it becomes a drag.
    // (Browsers send this event on press or on release, depending on the system.)
    const touch = (e as PointerEvent).pointerType === 'touch'
    if (!menu || (e.button === 2 && !touch)) return
    if (this.press?.moved || this.pinch) return
    this.cancel() // long press, or Ctrl+click on macOS
    this.emitMouse('menu', this.localPos(e), 2, e)
  }

  // ===================== Touch =====================

  private onTap(p: Point, e: PointerEvent) {
    const last = this.lastTap
    if (e.timeStamp - last.time < DOUBLE_TAP_MS && Math.hypot(p.x - last.x, p.y - last.y) < 30) {
      this.lastTap = { time: -1e9, x: 0, y: 0 }
      this.doubleTapped = e.timeStamp
      this.doubleClick(p, e)
    } else this.lastTap = { time: e.timeStamp, ...p }
  }

  /** Zoom with the first two fingers. `axis`: go on with the axis (null = all) of the pinch before. */
  private startPinch(axis?: Axis | null) {
    if (this.grab) return // one finger is holding an item
    if (this.drag && !this.touches.has(this.press!.id)) return // the mouse is dragging
    // the first finger has already started a pan: undo it if it was only the way to the pinch
    if (this.drag && !this.press?.moved) this.restore(this.drag.from)
    this.release()
    const ids = [...this.touches.keys()].slice(0, 2) as [number, number]
    const start = [...this.touches.values()].slice(0, 2) as [Point, Point]
    if (axis === undefined) {
      const [a, b] = start.map((p) => this.regionAt(p.x, p.y))
      if (a === null || b === null) return
      axis = a === b && a !== 'plot' ? a : null
    }
    this.pinch = { ids, start, axis, from: this.save(axis ? [axis] : this.plot.axes), passed: new Map() }
    this.mouse = null
    for (const id of ids) this.canvas.setPointerCapture(id)
    window.addEventListener('keydown', this.onEscape, true)
  }

  private updatePinch() {
    const g = this.pinch!
    const [p, q] = g.ids.map((id) => this.touches.get(id)!)
    const [p0, q0] = g.start
    const length = Math.hypot(q0.x - p0.x, q0.y - p0.y)
    const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, mid0 = { x: (p0.x + q0.x) / 2, y: (p0.y + q0.y) / 2 }
    for (const [a, from] of g.from) {
      const d0 = Math.abs(a.horizontal ? q0.x - p0.x : q0.y - p0.y), d1 = Math.abs(a.horizontal ? q.x - p.x : q.y - p.y)
      // an axis the fingers are hardly apart on is only moved: the ratio would be too jumpy
      const factor = d0 < 0.35 * length || d0 < 10 ? 1 : d0 / Math.max(10, d1)
      if (from.auto && a.viewMode?.zoom) {
        a.viewMode.zoom(factor / (g.passed.get(a) ?? 1), a)
        g.passed.set(a, factor)
        continue
      }
      const zoomed = this.zoomedAt(a, from, this.fraction(a, mid0), factor)
      const to = a.panned(zoomed, -this.shift(a, mid.x - mid0.x, mid.y - mid0.y))
      a.setLimits(to.min, to.max)
    }
    this.plot.viewChanged()
  }

  private endPinch() {
    const { axis } = this.pinch!
    this.pinch = null
    window.removeEventListener('keydown', this.onEscape, true)
    if (this.touches.size >= 2) {
      this.startPinch(axis) // there was a third finger
      return
    }
    // the finger that is still down goes on panning
    const rest = [...this.touches][0]
    if (rest && this.opts.touch === 'all') {
      const { action } = findBinding(this.opts.bindings, 'left', { ctrlKey: false, shiftKey: false, altKey: false, metaKey: false })
      const { kind, x, y } = splitAction(action ?? 'select')
      if (kind === 'pan') {
        this.startDrag('pan', axis ?? 'plot', rest[1], x, y)
        this.press = { ...rest[1], id: rest[0], button: 0, moved: true }
        window.addEventListener('keydown', this.onEscape, true)
      }
    }
    this.plot.invalidate()
  }

  /** Keep the browser from scrolling or zooming the page when touch-action still allows it */
  private onTouch = (e: TouchEvent) => {
    if (e.cancelable && (this.pinch || this.grab)) e.preventDefault()
  }

  // ===================== Keyboard =====================

  private onKeyDown = (e: KeyboardEvent) => {
    const { plot, opts } = this
    if (!opts.enabled || !opts.keyboard || e.ctrlKey || e.metaKey || e.altKey) return
    const { x, y, w, h } = plot.layout.plot, d = plot.layout.dpr
    const pan = (dx: number, dy: number) => this.panBy(plot.axes, (dx * KEY_PAN * w) / d, (dy * KEY_PAN * h) / d)
    const zoom = (f: number) => this.zoomBy(plot.axes.filter((a) => !a.horizontal || !e.shiftKey), { x: (x + w / 2) / d, y: (y + h / 2) / d }, f)
    switch (e.key) {
      case 'ArrowLeft': pan(1, 0); break
      case 'ArrowRight': pan(-1, 0); break
      case 'ArrowUp': pan(0, 1); break
      case 'ArrowDown': pan(0, -1); break
      case '+': case '=': zoom(1 / KEY_ZOOM); break
      case '-': case '_': zoom(KEY_ZOOM); break
      case '0': case 'Home': plot.autoScale(); break
      default: return
    }
    e.preventDefault()
  }

  // ===================== Events =====================

  private localPos(e: MouseEvent): Point {
    const r = this.canvas.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  private bindEvents() {
    const c = this.canvas
    c.addEventListener('wheel', this.onWheel, { passive: false })
    c.addEventListener('pointerdown', this.onPointerDown)
    c.addEventListener('pointermove', this.onPointerMove)
    c.addEventListener('pointerup', this.onPointerUp)
    c.addEventListener('pointercancel', this.onPointerUp)
    c.addEventListener('pointerleave', this.onLeave)
    c.addEventListener('dblclick', this.onDblClick)
    c.addEventListener('contextmenu', this.onContextMenu)
    c.addEventListener('touchstart', this.onTouch, { passive: false })
    c.addEventListener('touchmove', this.onTouch, { passive: false })
    c.addEventListener('keydown', this.onKeyDown)
  }

  private unbindEvents() {
    const c = this.canvas
    c.removeEventListener('wheel', this.onWheel)
    c.removeEventListener('pointerdown', this.onPointerDown)
    c.removeEventListener('pointermove', this.onPointerMove)
    c.removeEventListener('pointerup', this.onPointerUp)
    c.removeEventListener('pointercancel', this.onPointerUp)
    c.removeEventListener('pointerleave', this.onLeave)
    c.removeEventListener('dblclick', this.onDblClick)
    c.removeEventListener('contextmenu', this.onContextMenu)
    c.removeEventListener('touchstart', this.onTouch)
    c.removeEventListener('touchmove', this.onTouch)
    c.removeEventListener('keydown', this.onKeyDown)
  }
}
