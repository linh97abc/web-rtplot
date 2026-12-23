# Roadmap

Chart types that ScottPlot 5 has and rtplot does not have yet. The
[ScottPlot 5 cookbook](https://scottplot.net/cookbook/5.0/) shows what they look like.

## Based on a polar axis

`PolarAxis` comes first, the others draw on top of it.

- [ ] **Polar axis**: circles and spokes with labels, rotation, clockwise or counterclockwise, conversion between
  (angle, radius) and x/y
- [ ] **Radar**: one or more series, filled, straight or round grid lines, spoke and radial tick labels
- [ ] **Phasor**: arrows from the center, with labels
- [ ] **Coxcomb**: slices of equal angle whose radius shows the value

## Other axis systems

- [ ] **Smith chart**: resistance and reactance circles, conversion between impedance and x/y
- [ ] **Triangular axis**: three-part compositions, with ticks and titles on each edge, reversible direction

## Independent

- [ ] **Radial gauge**: concentric rings; order, start angle, angular range, labels, background rings
- [ ] **Vector field**: arrows on a grid, colored by length with a colormap
- [ ] **Scale bar**: length of one or both axes shown in a corner, in place of the axes

## What can be reused

- Round shapes: `SquareUnits` in `lib/src/axes/` keeps both axes at the same scale; `Pie` stays round without it.
- Rings and slices: `Sector` and `Arc` in `lib/src/charts/area/shapes.ts`.
- Arrows: `Arrow` and `drawArrowHead` in `lib/src/plottables/LineSegment.ts`.
- Colors: `Colormap` and `ColorBar` in `lib/src/charts/area/`.
- Plots without axes: the `frameless` option of `Plot`.

Each new type should come with an example in `example/src/gallery/items/` and tests in `lib/test/`.
