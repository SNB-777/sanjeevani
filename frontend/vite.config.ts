import { defineConfig } from 'vite'
import { validApiOrigin } from './src/apiOrigin.ts'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const local = {
  host: '127.0.0.1',
  proxy: { '/api': 'http://127.0.0.1:8000' },
}

export default defineConfig({
  envPrefix: 'VITE_API_BASE_URL',
  plugins: [react(), tailwindcss(), {
    name: 'validate-api-origin',
    configResolved(config) {
      if (!validApiOrigin(config.env.VITE_API_BASE_URL ?? '')) {
        throw Error('VITE_API_BASE_URL must be an HTTPS API Gateway origin in ap-south-1.')
      }
    },
  }],
  server: local,
  preview: local,
})
