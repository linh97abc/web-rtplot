# rtplot

ScottPlot-style plotting for the web: static signals with millions of points and realtime streaming data.
It renders with WebGL (falling back to Canvas 2D), has no dependencies, and works with plain JS, Vue, React,
Svelte and others.

## Installation

The package is not on npm yet. Pack it from the repo, then install the `.tgz` file in your project:

```bash
# in the web-rtplot repo
npm install
npm pack -w lib                          # builds and creates rtplot-0.1.0.tgz

# in your project
npm install /path/to/rtplot-0.1.0.tgz
```

To work on the library while using it in another project, install the folder instead:
`npm install /path/to/web-rtplot/lib`. Then run `npm run dev -w lib` in the web-rtplot repo to rebuild `dist/`
whenever the source changes.

## Quick start

The element that holds the plot needs a height; the plot resizes with it.

```ts
import { Plot, SignalSeries, StreamSeries, LinkGroup } from 'rtplot'

// static data, millions of points
const p1 = new Plot(div1, { title: 'Static' })
p1.add(new SignalSeries({ name: 'A', ys: float32Array, sampleRate: 1000 }))
p1.add(new SignalSeries({ name: 'XY', xs: sortedXs, ys }))
p1.autoScale()

// streaming
const p2 = new Plot(div2, { followWindow: 5 })           // 5-second window that follows new data
const s = p2.add(new StreamSeries({ name: 'ch1', capacity: 600_000, sampleRate: 10_000 }))
s.push(chunk)                                            // redraws on the next frame

// linked axes
const link = new LinkGroup()
link.add(p1, { x: true })
link.add(p2, { x: true })

s.visible = false                                        // show/hide a series
p1.destroy()                                             // remove from the page and free resources
```

Without a bundler: `dist/` contains standard ES modules that browsers can load directly.

```html
<script type="module">
  import { Plot } from './node_modules/rtplot/dist/index.js'
</script>
```

### In Vue, React, Svelte and others

Create the `Plot` once the component has mounted and call `plot.destroy()` when it unmounts. Keep `Plot` and series
objects out of reactive state (in Vue, wrap them in `markRaw`); otherwise every sample read goes through a proxy,
which is very slow. For a complete Vue example with a legend and stats, see `example/src/components/PlotView.vue`
in the repo.

## `Plot` options

| Option | Meaning |
|---|---|
| `title`, `xLabel`, `yLabel` | Title and axis labels |
| `theme` | `lightTheme` (default), `darkTheme`, or your own `PlotTheme` (colors, fonts) |
| `followWindow` | > 0 enables streaming mode: the X axis follows the newest data with a window of this width |
| `yPadding` | Padding when auto-scaling Y, as a fraction of the data range (default 0.05) |
| `renderer` | `'webgl'` (default, falls back to Canvas 2D if unsupported) or `'canvas2d'` |

To change the theme at runtime, set `plot.theme = darkTheme` and call `plot.invalidate()`.

## Mouse controls

- Wheel: zoom X (streaming: change the window width) · Shift+wheel: zoom Y · Ctrl+wheel: zoom both
- Wheel over the X or Y axis: zoom that axis only
- Left drag: pan · Right drag: continuous zoom · Alt+drag or middle drag: zoom to a selected box
- Double-click: auto-scale (streaming: follow new data again); double-click an axis: that axis only

## Source layout

| File | Purpose |
|---|---|
| `src/Plot.ts` | Plot: axes, grid, pan/zoom, auto-scale, streaming mode (follow, smooth scrolling), resize and HiDPI handling |
| `src/render/` | Drawing backends `WebGLRenderer` and `Canvas2DRenderer`; `TextLayer` draws text as HTML elements over the canvas |
| `src/series.ts` | `SignalSeries` (static; evenly sampled or uneven XY) and `StreamSeries` (realtime ring buffer) |
| `src/MinMaxPyramid.ts` | Multi-level min/max tree: O(log n) min/max queries over a range |
| `src/LinkGroup.ts` | Links plots so they zoom and pan together (X and/or Y axis) |

Relative imports in `src/` must include the `.js` extension (`./Plot.js`) so the build output works without a bundler.

## Known limitations

The "following paused" hint shown on streaming plots, the error messages and the source comments are currently in
Vietnamese.

## Firefox on Linux

If Firefox reports a higher fps than your display's refresh rate (for example 155 fps on a 60 Hz display) and the
plot shakes or tears while streaming, Firefox is not syncing to vsync. This is not a bug in the library. In
`about:config`, set `layout.frame_rate` to your display's refresh rate. If that doesn't help, enable
`gfx.webrender.all` (on X11, also `gfx.x11-egl.force-enabled`) and restart Firefox.

## License

[MIT](LICENSE)
