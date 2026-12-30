import process from 'process'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// In dev, proxy-server.js (npm run proxy) adds the API key and serves the database.
// It must use the same port: PORT=9002 npm run dev for the demo
const API = `http://localhost:${process.env.PORT ?? 9001}`

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/t212': API,
      '/db': API,
      '/api': API,
    }
  }
})
