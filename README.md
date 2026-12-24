# rtplot: ScottPlot-style plotting for the web

rtplot draws static signals with millions of points, realtime streaming data and the usual chart types: scatter, bar,
histogram, heatmap, contour, box plot, pie, candlestick, radar, Smith chart and more. It renders with WebGL, falls back to Canvas 2D,
and has no dependencies.

This repo has two parts, set up as npm workspaces:

| Folder | Contents |
|---|---|
| [`lib/`](lib/README.md) | The `rtplot` library: plain TypeScript, independent of Vue and Tauri, usable in any web project |
| `example/` | A Vite + Vue 3 demo that runs in the browser or as a Tauri desktop app |

To install and use the library in your own project, see [lib/README.md](lib/README.md).
[ROADMAP.md](ROADMAP.md) lists the chart types taken over from ScottPlot, and what every version has to keep.

## Development

Run these commands from the repo root:

```bash
npm install
npm run dev            # demo in the browser; edits to lib/src hot reload
npm run build          # build the library (lib/dist), then the demo (example/dist)
npm run build:lib      # build the library only
npm test -w lib        # build the library and run its tests
npm pack -w lib        # pack the library into a .tgz you can install in another project
```

The demo imports `'rtplot'` like any other project would, but `example/vite.config.ts` and
`example/tsconfig.app.json` point that name straight at `lib/src`, so you don't need to build the library first.

| Path in `example/` | Purpose |
|---|---|
| `src/components/PlotView.vue` | Vue wrapper: legend that toggles signals, auto-scale button, stats |
| `src/demos/*` | Streaming and static data demos |
| `src/gallery/items/*` | Gallery tab: one file per example, picked up automatically |
| `src-tauri/` | Rust side of the desktop app |

Use the selector in the top-right corner of the demo (or `?renderer=canvas2d` in the URL) to switch between
WebGL and Canvas 2D.

## Running as a desktop app (Tauri)

The demo also runs as a desktop app with [Tauri 2](https://v2.tauri.app). There, the streaming tab gets an extra
**Rust (Tauri)** data source: a Rust thread (`example/src-tauri/src/lib.rs`) generates 5 signal channels and sends
them to the UI through `tauri::ipc::Channel` as raw `f32` bytes, with no JSON involved. A real data acquisition
app can work the same way, reading a device in Rust and plotting with rtplot.

You need [Rust](https://rustup.rs) and the system libraries listed in the
[Tauri prerequisites](https://v2.tauri.app/start/prerequisites/):

- Windows: WebView2 and MSVC Build Tools
- macOS: Xcode Command Line Tools
- Ubuntu/Debian:
  `sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev`

```bash
npm install
npm run tauri dev      # run the app in development mode (hot reload)
npm run tauri build    # build installers into example/src-tauri/target/release/bundle/
```

Tauri uses WebView2 (Chromium) on Windows, WKWebView (Safari) on macOS and WebKitGTK on Linux, so performance and
smoothness on Linux may differ from Chrome.

## License

The source code is released under the [MIT](LICENSE) license.

The demo build bundles the [Inter](https://github.com/rsms/inter) font (via `@fontsource-variable/inter`), which has
its own license, the SIL Open Font License 1.1.
