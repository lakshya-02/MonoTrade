import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: Number(process.env.VITE_PORT || 5173),
    watch: { ignored: ['**/output/**', '**/test-results/**', '**/playwright-report/**', '**/*.log'] },
    proxy: {
      '/api/socket': {
        target: 'http://localhost:' + (process.env.SERVER_PORT || 3000),
        ws: true
      }
    }
  },
  build: {
    outDir: 'dist'
  }
});
