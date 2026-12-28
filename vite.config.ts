import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// The build is ONE self-contained index.html: it runs from GitHub Pages, any static
// host, or a double-click on the file, so the demo cannot be broken by a server.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), viteSingleFile()],
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
