# rtplot — thư viện plot kiểu ScottPlot cho web

Repo gồm hai phần (npm workspaces):

| Thư mục | Nội dung |
|---|---|
| [`lib/`](lib/README.md) | Thư viện `rtplot`: TypeScript thuần, không phụ thuộc Vue/Tauri, dùng lại được ở mọi project web |
| `example/` | Demo Vite + Vue 3, chạy trên trình duyệt hoặc dưới dạng app desktop Tauri |

Cách cài và dùng thư viện ở project khác: xem [lib/README.md](lib/README.md).

## Phát triển

Chạy các lệnh ở thư mục gốc:

```bash
npm install
npm run dev            # demo trên trình duyệt; sửa lib/src là hot reload ngay
npm run build          # build lib (lib/dist) rồi demo (example/dist)
npm run build:lib      # chỉ build lib
npm pack -w lib        # đóng gói lib thành file .tgz để cài ở project khác
```

Demo import `'rtplot'` như một project bình thường, nhưng `example/vite.config.ts` và
`example/tsconfig.app.json` trỏ tên này thẳng vào `lib/src` nên không cần build lib trước.

| File trong `example/` | Vai trò |
|---|---|
| `src/components/PlotView.vue` | Vỏ Vue: legend ẩn/hiện tín hiệu, nút Auto, thống kê |
| `src/demos/*` | Demo streaming và dữ liệu tĩnh |
| `src-tauri/` | Phần Rust của app desktop |

Ô chọn ở góc phải demo (hoặc `?renderer=canvas2d` trên URL) để đổi giữa WebGL và Canvas 2D.

## Chạy dưới dạng app desktop (Tauri)

Demo cũng chạy được dưới dạng app desktop nhờ [Tauri 2](https://v2.tauri.app). Tab streaming có thêm
nguồn dữ liệu **Rust (Tauri)**: một luồng Rust (`example/src-tauri/src/lib.rs`) sinh 5 kênh tín hiệu và đẩy
sang giao diện qua `tauri::ipc::Channel` dưới dạng byte `f32` thô (không qua JSON) — giống cách một app
thu dữ liệu thật đọc thiết bị ở Rust rồi vẽ bằng rtplot.

Cần cài [Rust](https://rustup.rs) và thư viện hệ thống theo
[hướng dẫn của Tauri](https://v2.tauri.app/start/prerequisites/) (Windows: WebView2 + MSVC Build Tools;
macOS: Xcode Command Line Tools; Ubuntu/Debian:
`sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev`).

```bash
npm install
npm run tauri dev      # chạy app ở chế độ phát triển (hot reload)
npm run tauri build    # đóng gói bộ cài trong example/src-tauri/target/release/bundle/
```

Webview của Tauri: Windows dùng WebView2 (Chromium), macOS dùng WKWebView (Safari), Linux dùng
WebKitGTK — nên trên Linux hiệu năng/độ mượt có thể khác Chrome.

## Giấy phép

Mã nguồn phát hành theo giấy phép [MIT](LICENSE).

Font [Inter](https://github.com/rsms/inter) đi kèm bản build của demo (qua `@fontsource-variable/inter`)
dùng giấy phép riêng là SIL Open Font License 1.1.
