import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // Relative base so assets resolve when served from the Capacitor webview.
  base: './',
  server: {
    host: true, // expose on LAN for device testing of the Vite dev server
    port: 5173,
  },
})
