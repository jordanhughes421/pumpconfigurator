import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // The commit being built (set by Render), so a reported problem names the version it happened in
  define: { __RELEASE__: JSON.stringify(process.env.RENDER_GIT_COMMIT || '') },
  server: {
    port: 5173,
  },
});
