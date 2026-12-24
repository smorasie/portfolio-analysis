import process from 'process'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// In dev, server.js (npm start) serves the database
const API = `http://localhost:${process.env.PORT ?? 9001}`

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/db': API,
      '/api': API,
    }
  }
})
