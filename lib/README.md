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

## What can be plotted

Every item is an object that you add with `plot.add(...)`. The demo's **Gallery** tab (`npm run dev` in the repo) shows
each of these with its source code.

| Area | Classes |
|---|---|
| Signals | `SignalSeries` (static, editable with `update()`, also vertical), `StreamSeries` (ring buffer, scroll or wipe view), `DataLogger` (growing data, one timestamp per sample) |
| Scatter | `Scatter` (points in any order; lines, steps, smooth curves, markers, fills), `Marker` |
| Marks and text | `HorizontalLine`, `VerticalLine`, `HorizontalSpan`, `VerticalSpan`, `Crosshair`, `LineSegment`, `Arrow`, `Bracket`, `TextLabel`, `Annotation`, `Callout`, `Tooltip`, `Legend`, `ScaleBar` |
| Statistics | `BarPlot`, `groupedBars`, `stackedBars`, `HistogramPlot`, `BoxPlot`, `PopulationPlot`, `ErrorBars`, `LollipopPlot`, `KdePlot`, `RegressionLine` |
| Areas and matrices | `FillY`, `stackedAreas`, `Heatmap`, `ColorBar`, `ContourLines`, `VectorField`, `Pie`, `RadialGauge`, `ImageRect` |
| Polar and special axes | `PolarAxis`, `Radar`, `Phasor`, `Coxcomb`, `SmithChart`, `TriangularAxis`; place other items on the axes with their `toXY()` |
| Financial | `CandlestickSeries`, `OhlcSeries`, `movingAverage`, `bollingerBands` |
| Functions and shapes | `FunctionPlot`, `Rectangle`, `Ellipse`, `Circle`, `Polygon`, `Arc`, `Sector` |
| Several plots | `Multiplot` (grid or free layout, shared axes, draggable dividers), `LinkGroup` |

```ts
import { ColorBar, Colormaps, Heatmap, Legend, Plot, Scatter, VerticalLine } from 'rtplot'

const plot = new Plot(div)
plot.add(new Scatter({ name: 'Points', xs, ys, lineWidth: 0, marker: 'diamond' }))
plot.add(new VerticalLine({ x: 3, draggable: true, onDrag: (x) => console.log(x) }))
plot.add(new Legend({ alignment: 'upper-left' }))

const map = plot2.add(new Heatmap({ values, columns: 64, colormap: Colormaps.viridis }))
plot2.add(new ColorBar({ source: map, title: 'dB' }))
```

For something of your own, extend `BasePlottable` and implement `draw(renderer, view)`; the gallery item
"Custom plottable" is an example.

## Axes

```ts
import { DateTimeTicks, Plot, Scatter, SquareUnits } from 'rtplot'

const plot = new Plot(div, {
  xAxis: { ticks: new DateTimeTicks({ unit: 'ms' }) },   // x = Unix time in ms
  yAxis: { scale: 'log10' },
})
const right = plot.addAxis({ edge: 'right', label: 'Temperature' })
plot.add(new Scatter({ xs, ys, yAxis: right }))

plot.yAxis.inverted = true                               // also: label, color, visible, grid, gridStyle...
plot.xAxis.setTicks([0, 1, 2], ['low', 'mid', 'high'])
plot.invalidate()                                        // needed after changing axis properties

plot2.rules.push(new SquareUnits())                      // same scale on both axes
```

Tick generators: `LinearTicks`, `LogTicks`, `DateTimeTicks`, `FixedTicks`, `CategoryTicks`, or your own `TickGenerator`.

## Export, mouse and rules

```ts
import { ContextMenu, HoverTooltip, limitBounds } from 'rtplot'

plot.saveImage('plot.png', { width: 1200, height: 600, scale: 2 })
plot.saveSvg('plot.svg')
await plot.copyImage()                                   // to the clipboard

const off = plot.on('click', (e) => console.log(e.x, e.y, e.nearest()))
new HoverTooltip(plot)                                   // value of the point under the mouse
new ContextMenu(plot)                                    // right-click menu: save, copy, auto-scale

plot.interaction.configure({ bindings: { left: 'box', 'shift+left': 'select', wheel: null } })
plot.rules.push(limitBounds(plot.xAxis, { min: 0, max: 100 }))
```

Exported SVG files do not embed fonts.

## `Plot` options

| Option | Meaning |
|---|---|
| `title`, `xLabel`, `yLabel` | Title and axis labels |
| `theme` | `lightTheme` (default), `darkTheme`, or your own `PlotTheme` (colors, fonts) |
| `followWindow` | > 0 enables streaming mode: the X axis follows the newest data with a window of this width |
| `subtitle`, `titleStyle` | Second title line; alignment, color and font of the title |
| `xAxis`, `yAxis` | Options of the primary axes: `scale`, `inverted`, `ticks`, `grid`, `tickRotation`... |
| `frame`, `frameless` | Lines around the plot area; `frameless: true` leaves only the plot area |
| `interaction` | Mouse, touch and keyboard behavior; `false` turns it off |
| `yPadding` | Padding when auto-scaling Y, as a fraction of the data range (default 0.05) |
| `renderer` | `'webgl'` (default, falls back to Canvas 2D if unsupported) or `'canvas2d'` |

To change the theme at runtime, set `plot.theme = darkTheme` and call `plot.invalidate()`.

## Mouse controls

- Wheel: zoom X (streaming: change the window width) · Shift+wheel: zoom Y · Ctrl+wheel: zoom both
- Wheel over the X or Y axis: zoom that axis only
- Left drag: pan · Right drag: continuous zoom · Alt+drag or middle drag: zoom to a selected box
- Touch: one finger pans, two fingers zoom, double-tap auto-scales
- Double-click: auto-scale (streaming: follow new data again); double-click an axis: that axis only

## Source layout

| File | Purpose |
|---|---|
| `src/Plot.ts`, `src/scene.ts` | Plot: ties the parts together, resize and HiDPI handling, drawing order |
| `src/Plottable.ts`, `src/View.ts` | What can be added to a plot, and what it gets for drawing itself |
| `src/axes/` | Axes, scales (linear, log), ticks, auto-scale, layout, drawing of grid and axes |
| `src/signals/` | `SignalSeries` (static; evenly sampled or uneven XY), `StreamSeries` (realtime ring buffer), `MinMaxPyramid` (min/max queries in O(log n)), following of streaming data |
| `src/plottables/`, `src/charts/` | Other items and chart types |
| `src/interaction/` | Mouse, touch and keyboard handling, events, context menu, axis rules |
| `src/export/` | PNG and SVG export, clipboard |
| `src/render/`, `src/text/` | Drawing backends `WebGLRenderer` and `Canvas2DRenderer`; text is drawn as HTML elements over the canvas |
| `src/LinkGroup.ts` | Links plots so they zoom and pan together (X and/or Y axis) |

Run the tests with `npm test -w lib` from the repo root. Relative imports in `src/` must include the `.js` extension (`./Plot.js`) so the build output works without a bundler.

## Firefox on Linux

If Firefox reports a higher fps than your display's refresh rate (for example 155 fps on a 60 Hz display) and the
plot shakes or tears while streaming, Firefox is not syncing to vsync. This is not a bug in the library. In
`about:config`, set `layout.frame_rate` to your display's refresh rate. If that doesn't help, enable
`gfx.webrender.all` (on X11, also `gfx.x11-egl.force-enabled`) and restart Firefox.

## License

[MIT](LICENSE)
