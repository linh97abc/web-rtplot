import type { Plot } from '../Plot.js'
import type { PlotMouseEvent } from './events.js'

export interface MenuItem {
  label: string
  /** `event` tells where the menu was opened, e.g. for event.x, event.region or event.nearest() */
  action: (plot: Plot, event: PlotMouseEvent) => unknown
  enabled?: boolean | ((plot: Plot, event: PlotMouseEvent) => boolean)
  /** Shows a check mark */
  checked?: boolean | ((plot: Plot, event: PlotMouseEvent) => boolean)
}

/**
 * Menu for the right mouse button (also: long press, menu key when the plot has the focus):
 * `new ContextMenu(plot)`. It does not open after a right drag, so zooming that way still works.
 * Change `items`, or use add() and clear(). Removed together with the plot, or earlier with destroy().
 */
export class ContextMenu {
  /** Entries from top to bottom; '-' is a separator line */
  items: (MenuItem | '-')[]
  private plot: Plot
  private el: HTMLDivElement | null = null
  private focusBefore: Element | null = null
  private off: (() => void)[]

  /** Save as PNG or SVG, copy, auto-scale */
  static defaultItems(): (MenuItem | '-')[] {
    return [
      { label: 'Save as PNG', action: (p) => p.saveImage() },
      { label: 'Save as SVG', action: (p) => p.saveSvg() },
      { label: 'Copy image', action: (p) => p.copyImage(), enabled: typeof ClipboardItem !== 'undefined' },
      '-',
      { label: 'Auto-scale', action: (p) => p.autoScale() },
    ]
  }

  constructor(plot: Plot, items = ContextMenu.defaultItems()) {
    this.plot = plot
    this.items = items
    this.off = [plot.on('menu', (e) => this.open(e)), plot.interaction.onDestroy(() => this.destroy())]
  }

  /** Add an entry at the end */
  add(...items: (MenuItem | '-')[]): this {
    this.items.push(...items)
    return this
  }

  clear(): this {
    this.items = []
    return this
  }

  destroy() {
    this.close()
    for (const f of this.off) f()
  }

  private open(e: PlotMouseEvent) {
    this.close()
    if (this.items.length === 0) return
    const { plot } = this, th = plot.theme
    const el = document.createElement('div')
    el.setAttribute('role', 'menu')
    el.tabIndex = -1
    Object.assign(el.style, {
      position: 'fixed', left: '0', top: '0', zIndex: '10000', minWidth: '140px', padding: '4px', boxSizing: 'border-box',
      font: th.font, fontSize: '12px', color: th.text, background: th.background, userSelect: 'none', outline: 'none',
      border: '1px solid rgba(128,128,128,0.4)', borderRadius: '6px', boxShadow: '0 4px 16px rgba(0,0,0,0.25)',
    })
    const value = (v: MenuItem['enabled'], fallback: boolean) => (typeof v === 'function' ? v(plot, e) : v ?? fallback)
    for (const item of this.items) {
      if (item === '-') {
        const line = el.appendChild(document.createElement('div'))
        line.setAttribute('role', 'separator')
        Object.assign(line.style, { height: '1px', margin: '4px 6px', background: 'rgba(128,128,128,0.35)' })
        continue
      }
      const enabled = value(item.enabled, true)
      const checkable = item.checked !== undefined, checked = value(item.checked, false)
      const b = el.appendChild(document.createElement('div'))
      b.setAttribute('role', checkable ? 'menuitemcheckbox' : 'menuitem')
      if (checkable) b.setAttribute('aria-checked', String(checked))
      if (!enabled) b.setAttribute('aria-disabled', 'true')
      b.tabIndex = -1
      b.textContent = item.label
      Object.assign(b.style, {
        padding: '5px 24px 5px 10px', borderRadius: '4px', whiteSpace: 'nowrap', outline: 'none', position: 'relative',
        cursor: enabled ? 'pointer' : 'default', opacity: enabled ? '1' : '0.45',
      })
      if (checked) {
        const mark = b.appendChild(document.createElement('span'))
        mark.setAttribute('aria-hidden', 'true')
        Object.assign(mark.style, {
          position: 'absolute', right: '10px', top: '50%', width: '4px', height: '8px', transform: 'translateY(-65%) rotate(45deg)',
          borderRight: '2px solid currentColor', borderBottom: '2px solid currentColor',
        })
      }
      if (!enabled) continue
      b.addEventListener('pointerenter', () => b.focus({ preventScroll: true }))
      b.addEventListener('focus', () => (b.style.background = 'rgba(128,128,128,0.25)'))
      b.addEventListener('blur', () => (b.style.background = ''))
      b.addEventListener('click', () => {
        this.close()
        const failed = (err: unknown) => console.error(`[rtplot] '${item.label}' failed`, err)
        try {
          Promise.resolve(item.action(plot, e)).catch(failed)
        } catch (err) {
          failed(err)
        }
      })
    }
    this.el = el
    this.focusBefore = document.activeElement
    el.addEventListener('keydown', this.onKey)
    el.addEventListener('contextmenu', (ev) => ev.preventDefault())
    // in full screen only the children of that element are visible
    const parent = document.fullscreenElement ?? document.body
    parent.appendChild(el)

    // next to the mouse, but inside the window
    const box = plot.canvas.getBoundingClientRect()
    const x = Math.min(box.left + e.px, window.innerWidth - el.offsetWidth - 4)
    const y = Math.min(box.top + e.py, window.innerHeight - el.offsetHeight - 4)
    el.style.left = Math.max(4, x) + 'px'
    el.style.top = Math.max(4, y) + 'px'
    el.focus({ preventScroll: true })

    window.addEventListener('pointerdown', this.onOutside, true)
    window.addEventListener('wheel', this.onOutside, true)
    window.addEventListener('resize', this.onDismiss)
    window.addEventListener('blur', this.onDismiss)
  }

  close() {
    const { el } = this
    if (!el) return
    this.el = null
    const hadFocus = el.contains(document.activeElement)
    el.remove()
    if (hadFocus && this.focusBefore instanceof HTMLElement) this.focusBefore.focus({ preventScroll: true })
    this.focusBefore = null
    window.removeEventListener('pointerdown', this.onOutside, true)
    window.removeEventListener('wheel', this.onOutside, true)
    window.removeEventListener('resize', this.onDismiss)
    window.removeEventListener('blur', this.onDismiss)
  }

  private onDismiss = () => this.close()

  private onOutside = (e: Event) => {
    if (!this.el?.contains(e.target as Node)) this.close()
  }

  private onKey = (e: KeyboardEvent) => {
    const list = [...this.el!.querySelectorAll<HTMLElement>('[role^=menuitem]:not([aria-disabled])')]
    const i = list.indexOf(document.activeElement as HTMLElement)
    const go = (k: number) => list[(k + list.length) % list.length]?.focus()
    switch (e.key) {
      case 'ArrowDown': go(i + 1); break
      case 'ArrowUp': go(i < 0 ? -1 : i - 1); break
      case 'Home': go(0); break
      case 'End': go(-1); break
      case 'Enter': case ' ': list[i]?.click(); break
      case 'Escape': case 'Tab': this.close(); break
      default: return
    }
    e.preventDefault()
    e.stopPropagation()
  }
}
