import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // relative paths, so it works at any address, such as name.github.io/repository/
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1000,
  },
});
