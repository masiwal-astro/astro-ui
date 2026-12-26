import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiProxy = {
  '/api': {
    target: process.env.VITE_API_PROXY_TARGET || 'https://api-rkgz2ttojq-uc.a.run.app',
    changeOrigin: true,
    secure: true,
    timeout: 600_000,
    proxyTimeout: 600_000,
  },
};

export default defineConfig({
  plugins: [react()],
  server: { host: '0.0.0.0', port: 4327, strictPort: true, proxy: apiProxy },
  preview: { host: '0.0.0.0', port: 4327, strictPort: true, proxy: apiProxy },
  build: {
    chunkSizeWarningLimit: 1400,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three', '@react-three/fiber', '@react-three/drei'],
          gsap: ['gsap'],
          firebase: ['firebase/app', 'firebase/auth'],
        },
      },
    },
  },
});
