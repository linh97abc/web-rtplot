# Roadmap

## What every version has to keep

The core of rtplot is realtime streaming and signals with millions of points, as in the first two tabs of the demo.
New chart types must not slow it down: the work per frame depends on the size of the plot in pixels, not on the number
of samples. `lib/test/core-performance.test.mjs` checks this. New types should build on `BasePlottable` and leave
`lib/src/signals/`, `lib/src/render/`, `Plot.ts` and `scene.ts` alone.

Each new type should come with an example in `example/src/gallery/items/` and tests in `lib/test/`.

## Chart types from ScottPlot 5

The [ScottPlot 5 cookbook](https://scottplot.net/cookbook/5.0/) shows what they look like.

- [x] **Polar axis** (`PolarAxis`), with **radar** (`Radar`), **phasor** (`Phasor`) and **coxcomb** (`Coxcomb`)
- [x] **Smith chart** (`SmithChart`)
- [x] **Triangular axis** (`TriangularAxis`)
- [x] **Radial gauge** (`RadialGauge`)
- [x] **Vector field** (`VectorField`)
- [x] **Scale bar** (`ScaleBar`)

## Known limits

- `VectorField` is smooth with 100,000 arrows changing in every frame on WebGL, but only up to a few thousand on Canvas 2D.
- The grid of `SmithChart` has fixed values and does not get finer when zooming in.
- `PolarAxis` leaves room for its labels based on the size on screen, so a much smaller export can cut them off.
