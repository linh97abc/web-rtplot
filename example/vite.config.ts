import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

// Khi chạy trên thiết bị di động qua Tauri, CLI truyền địa chỉ dev server qua biến này
const host = process.env.TAURI_DEV_HOST

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue()],
  resolve: {
    // trỏ thẳng vào mã nguồn của lib: sửa lib là hot reload ngay, không cần build lib trước
    // (project khác không cần dòng này, chỉ cần cài package rtplot)
    alias: { rtplot: fileURLToPath(new URL('../lib/src/index.ts', import.meta.url)) },
  },
  // giữ log lỗi Rust của Tauri trên terminal
  clearScreen: false,
  server: {
    port: 5173,
    // Tauri trỏ cứng vào cổng 5173 (devUrl), nên báo lỗi thay vì tự đổi cổng
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: 'ws', host, port: 5174 } : undefined,
    watch: { ignored: ['**/src-tauri/**'] },
  },
  envPrefix: ['VITE_', 'TAURI_ENV_*'],
})
