/**
 * What a mouse button, the wheel or a double-click does. X / Y limits the action to the horizontal / vertical axes.
 *  - pan, zoom: move the axes, zoom continuously around the point where the drag started
 *  - zoomIndependent: zoom X, or Y if everything shown is vertical (Plottable.independent); zoomDependent: the other one
 *  - box: zoom to a rectangle  ·  select: report the points in a rectangle (event 'select')
 *  - autoScale: fit the data (and resume following when streaming)
 */
export type Action =
  | 'pan' | 'panX' | 'panY'
  | 'zoom' | 'zoomX' | 'zoomY' | 'zoomIndependent' | 'zoomDependent'
  | 'box' | 'boxX' | 'boxY'
  | 'select'
  | 'autoScale'

/**
 * Trigger → action. A trigger is `left`, `middle`, `right` (drag), `wheel` or `double` (double-click), with any of
 * `ctrl+`, `shift+`, `alt+`, `meta+` in front. null = do nothing and leave the event to the browser,
 * e.g. `{ wheel: null, 'ctrl+wheel': 'zoom' }` lets the page scroll unless Ctrl is held.
 *
 * With several modifiers held, the trigger that uses the most of them wins; with none defined for the
 * modifiers held, the plain trigger applies.
 */
export type Bindings = Record<string, Action | null>

// ctrl before shift: with both held, the first one wins
export const defaultBindings: Readonly<Bindings> = {
  left: 'pan',
  right: 'zoom',
  middle: 'box',
  'alt+left': 'box',
  wheel: 'zoomIndependent',
  'ctrl+wheel': 'zoom',
  'shift+wheel': 'zoomDependent',
  double: 'autoScale',
}

export type Trigger = 'left' | 'middle' | 'right' | 'wheel' | 'double'

const TRIGGERS: readonly string[] = ['left', 'middle', 'right', 'wheel', 'double']
const MODIFIERS = ['ctrl', 'shift', 'alt', 'meta'] as const

export interface ModifierKeys {
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
  metaKey: boolean
}

interface Parsed {
  trigger: string
  mods: (typeof MODIFIERS)[number][]
  /** The same for every way of writing it, e.g. 'Shift + Ctrl+left' */
  key: string
}

function parse(key: string): Parsed {
  const parts = key.toLowerCase().split('+').map((s) => s.trim())
  const trigger = parts.pop()!
  const mods = MODIFIERS.filter((m) => parts.includes(m))
  if (!TRIGGERS.includes(trigger) || mods.length !== parts.length) throw new Error(`Unknown mouse binding '${key}'`)
  return { trigger, mods, key: [...mods, trigger].join('+') }
}

/** `changes` on top of `base` */
export function mergeBindings(base: Readonly<Bindings>, changes: Bindings): Bindings {
  const out = { ...base }
  for (const k of Object.keys(changes)) out[parse(k).key] = changes[k]
  return out
}

/** The binding for a trigger with the modifiers currently held; `plain` = it was defined without modifiers */
export function findBinding(bindings: Bindings, trigger: Trigger, e: ModifierKeys): { action: Action | null; plain: boolean } {
  let most = -1
  let action: Action | null = null
  for (const k of Object.keys(bindings)) {
    const p = parse(k)
    if (p.trigger !== trigger || p.mods.length <= most || !p.mods.every((m) => e[`${m}Key`])) continue
    most = p.mods.length
    action = bindings[k]
  }
  return { action, plain: most <= 0 }
}

/** Split 'panX' into 'pan' and the axes it applies to. `vertical` = Y is the independent direction. */
export function splitAction(a: Action, vertical = false): { kind: 'pan' | 'zoom' | 'box' | 'select' | 'autoScale'; x: boolean; y: boolean } {
  if (a === 'zoomIndependent') return { kind: 'zoom', x: !vertical, y: vertical }
  if (a === 'zoomDependent') return { kind: 'zoom', x: vertical, y: !vertical }
  const m = a.match(/^(pan|zoom|box)([XY])?$/)
  if (!m) return { kind: a as 'select' | 'autoScale', x: true, y: true }
  return { kind: m[1] as 'pan' | 'zoom' | 'box', x: m[2] !== 'Y', y: m[2] !== 'X' }
}
