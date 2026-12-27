import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
    root: 'demo',
    base: '/order-reader/',
    plugins: [react()],
    build: { outDir: '../dist/demo', emptyOutDir: true, assetsInlineLimit: 0 },
});
