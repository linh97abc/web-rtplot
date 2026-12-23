# rtplot

Thư viện vẽ đồ thị kiểu ScottPlot cho web: tín hiệu tĩnh hàng triệu điểm và dữ liệu streaming realtime.
Vẽ bằng WebGL (tự lùi về Canvas 2D), không phụ thuộc thư viện nào, dùng được với JS thuần, Vue, React, Svelte…

## Cài đặt

Package chưa đăng lên npm. Đóng gói từ repo rồi cài file `.tgz` vào project của bạn:

```bash
# trong repo web-rtplot
npm install
npm pack -w lib                          # build và tạo rtplot-0.1.0.tgz

# trong project của bạn
npm install /đường/dẫn/rtplot-0.1.0.tgz
```

Khi muốn vừa sửa lib vừa dùng ở project khác, cài thẳng thư mục: `npm install /đường/dẫn/web-rtplot/lib`,
rồi chạy `npm run dev -w lib` trong repo web-rtplot để `dist/` được build lại mỗi khi sửa mã.

## Dùng nhanh

Phần tử chứa plot cần có chiều cao (plot tự co giãn theo nó).

```ts
import { Plot, SignalSeries, StreamSeries, LinkGroup } from 'rtplot'

// tĩnh, hàng triệu điểm
const p1 = new Plot(div1, { title: 'Tĩnh' })
p1.add(new SignalSeries({ name: 'A', ys: float32Array, sampleRate: 1000 }))
p1.add(new SignalSeries({ name: 'XY', xs: sortedXs, ys }))
p1.autoScale()

// streaming
const p2 = new Plot(div2, { followWindow: 5 })           // cửa sổ 5 giây bám dữ liệu mới
const s = p2.add(new StreamSeries({ name: 'ch1', capacity: 600_000, sampleRate: 10_000 }))
s.push(chunk)                                            // tự vẽ lại ở khung hình kế tiếp

// liên kết
const link = new LinkGroup()
link.add(p1, { x: true })
link.add(p2, { x: true })

s.visible = false                                        // ẩn/hiện
p1.destroy()                                             // gỡ khỏi trang, giải phóng tài nguyên
```

Không dùng bundler: `dist/` là ES module chuẩn, trình duyệt nạp trực tiếp được.

```html
<script type="module">
  import { Plot } from './node_modules/rtplot/dist/index.js'
</script>
```

### Trong Vue, React, Svelte…

Tạo `Plot` khi component đã mount, gọi `plot.destroy()` khi unmount. Đừng đưa `Plot` hay series vào state
reactive (Vue: bọc bằng `markRaw`), nếu không mỗi lần đọc mẫu sẽ đi qua proxy và rất chậm.
Ví dụ đầy đủ cho Vue, có legend và thống kê: `example/src/components/PlotView.vue` trong repo.

## Tuỳ chọn của `Plot`

| Tuỳ chọn | Ý nghĩa |
|---|---|
| `title`, `xLabel`, `yLabel` | Tiêu đề và nhãn trục |
| `theme` | `lightTheme` (mặc định), `darkTheme`, hoặc `PlotTheme` tự tạo (màu, font) |
| `followWindow` | > 0: chế độ streaming, trục X bám dữ liệu mới nhất với độ rộng này |
| `yPadding` | Khoảng đệm khi auto-scale Y, tỉ lệ so với biên độ (mặc định 0.05) |
| `renderer` | `'webgl'` (mặc định, tự lùi về Canvas 2D nếu không hỗ trợ) hoặc `'canvas2d'` |

Đổi theme lúc đang chạy: gán `plot.theme = darkTheme` rồi gọi `plot.invalidate()`.

## Chuột

- Lăn: zoom X (streaming: đổi độ rộng cửa sổ) · Shift+lăn: zoom Y · Ctrl+lăn: zoom cả hai
- Lăn trên trục X/Y: chỉ zoom trục đó
- Kéo trái: pan · Kéo phải: zoom liên tục · Alt+kéo / kéo chuột giữa: zoom vùng chọn
- Double-click: auto-scale (streaming: bám lại dữ liệu mới); double-click trên trục: chỉ trục đó

## Mã nguồn

| File | Vai trò |
|---|---|
| `src/Plot.ts` | Plot: trục, lưới, pan/zoom, auto-scale, chế độ streaming (follow, cuộn mượt), xử lý resize/HiDPI |
| `src/render/` | Backend vẽ: `WebGLRenderer`, `Canvas2DRenderer`; `TextLayer` vẽ chữ bằng phần tử HTML chồng lên canvas |
| `src/series.ts` | `SignalSeries` (tĩnh, đều hoặc XY không đều), `StreamSeries` (ring buffer realtime) |
| `src/MinMaxPyramid.ts` | Cây min/max nhiều tầng → truy vấn min/max một đoạn trong O(log n) |
| `src/LinkGroup.ts` | Liên kết nhiều plot để zoom/pan đồng thời (trục X và/hoặc Y) |

Import tương đối trong `src/` phải ghi đuôi `.js` (`./Plot.js`) để bản build chạy được không cần bundler.

## Lưu ý Firefox trên Linux

Nếu Firefox hiện fps cao hơn tần số quét màn hình (ví dụ 155 fps trên màn 60 Hz) và hình bị rung/xé
khi streaming thì Firefox đang không đồng bộ vsync — không phải lỗi của thư viện. Trong `about:config`:
đặt `layout.frame_rate` = tần số quét màn hình; nếu vẫn bị, bật `gfx.webrender.all` (X11: thêm
`gfx.x11-egl.force-enabled`) rồi khởi động lại.

## Giấy phép

[MIT](LICENSE)
