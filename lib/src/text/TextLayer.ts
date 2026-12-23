import type { Rect } from '../View.js'
import type { HAlign, TextCommand, TextSurface, VAlign } from './text.js'

interface Slot {
  el: HTMLSpanElement
  text: string
  style: string
  transform: string
}

const HX: Record<HAlign, string> = { left: '0', center: '-50%', right: '-100%' }
const VY: Record<VAlign, string> = { top: '0', middle: '-50%', bottom: '-100%' }

/** Spans that are reused between frames; only properties that changed are updated */
class SpanPool {
  readonly root: HTMLDivElement
  private slots: Slot[] = []
  private used = 0

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div')
    Object.assign(this.root.style, {
      position: 'absolute', left: '0', top: '0', width: '100%', height: '100%',
      pointerEvents: 'none', overflow: 'hidden', userSelect: 'none',
    })
    parent.appendChild(this.root)
  }

  begin() {
    this.used = 0
  }

  /** (x, y) in CSS pixels relative to this layer */
  put(c: TextCommand, x: number, y: number) {
    let s = this.slots[this.used]
    if (!s) {
      const el = document.createElement('span')
      Object.assign(el.style, { position: 'absolute', left: '0', top: '0', whiteSpace: 'pre', transformOrigin: '0 0', willChange: 'transform' })
      this.root.appendChild(el)
      s = { el, text: '', style: '', transform: '' }
      this.slots.push(s)
    }
    this.used++
    const st = s.el.style
    if (st.display === 'none') st.display = ''
    if (s.text !== c.text) {
      s.el.textContent = c.text
      s.text = c.text
    }
    const style = `${c.color}|${c.font}|${c.lineHeight}|${c.h}|${c.background}|${c.border}|${c.borderWidth}|${c.padding}|${c.radius}`
    if (s.style !== style) {
      st.color = c.color
      st.font = c.font
      st.lineHeight = String(c.lineHeight) // after `font`, which resets it
      st.textAlign = c.h
      st.background = c.background
      st.border = c.borderWidth > 0 ? `${c.borderWidth}px solid ${c.border}` : ''
      st.padding = c.padding ? `${c.padding}px` : ''
      st.borderRadius = c.radius ? `${c.radius}px` : ''
      s.style = style
    }
    const t = `translate(${x.toFixed(2)}px,${y.toFixed(2)}px)${c.rotation ? ` rotate(${c.rotation}deg)` : ''} translate(${HX[c.h]},${VY[c.v]})`
    if (s.transform !== t) {
      st.transform = t
      s.transform = t
    }
  }

  /** Hide the spans not used in this frame */
  end() {
    for (let i = this.used; i < this.slots.length; i++) {
      const s = this.slots[i]
      if (s.el.style.display !== 'none') s.el.style.display = 'none'
    }
  }
}

/**
 * Text layer made of HTML elements placed over the canvas (pointer-events: none), positioned with CSS
 * transforms so the browser does not have to redo layout. Texts with `clip` go to a second layer that
 * covers only the plot area.
 */
export class TextLayer implements TextSurface {
  private clipped: SpanPool
  private free: SpanPool
  private dpr = 1
  private cx = 0
  private cy = 0
  private clipKey = ''

  constructor(parent: HTMLElement) {
    this.clipped = new SpanPool(parent)
    this.free = new SpanPool(parent)
  }

  /** @param clip the plot area in device pixels */
  begin(dpr: number, clip: Rect) {
    this.dpr = dpr
    this.cx = clip.x / dpr
    this.cy = clip.y / dpr
    const w = clip.w / dpr, h = clip.h / dpr
    const key = `${this.cx},${this.cy},${w},${h}`
    if (key !== this.clipKey) {
      this.clipKey = key
      Object.assign(this.clipped.root.style, { left: this.cx + 'px', top: this.cy + 'px', width: w + 'px', height: h + 'px' })
    }
    this.clipped.begin()
    this.free.begin()
  }

  text(c: TextCommand) {
    const x = c.x / this.dpr, y = c.y / this.dpr
    if (c.clip) this.clipped.put(c, x - this.cx, y - this.cy)
    else this.free.put(c, x, y)
  }

  end() {
    this.clipped.end()
    this.free.end()
  }

  destroy() {
    this.clipped.root.remove()
    this.free.root.remove()
  }
}
