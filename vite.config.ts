import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/ — réglages conseillés par Tauri (https://v2.tauri.app/start/frontend/vite/)
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**'] },
  },
  build: {
    // WebView2 (Windows), WebKit (macOS et Linux)
    target: ['es2022', 'chrome105', 'safari15'],
  },
})
