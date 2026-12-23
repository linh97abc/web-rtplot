import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

// When running on a mobile device through Tauri, the CLI passes the dev server address in this variable
const host = process.env.TAURI_DEV_HOST

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue()],
  resolve: {
    // point straight at the library source: edits to lib hot reload without building it first
    // (other projects do not need this line, they just install the rtplot package)
    alias: { rtplot: fileURLToPath(new URL('../lib/src/index.ts', import.meta.url)) },
  },
  // keep Tauri's Rust error logs visible in the terminal
  clearScreen: false,
  server: {
    port: 5173,
    // Tauri expects port 5173 (devUrl), so fail instead of silently switching to another port
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: 'ws', host, port: 5174 } : undefined,
    watch: { ignored: ['**/src-tauri/**'] },
  },
  envPrefix: ['VITE_', 'TAURI_ENV_*'],
})
