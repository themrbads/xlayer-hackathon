import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

// relative base so the built site works from any path (GitHub Pages sub-path, a normal host or a DeWEB site).
// Three pages: the landing page, the app, and the design system.
export default defineConfig({
  plugins: [react()],
  base: "./",
  // the app reads ../contracts/deployments/xlayer.json (the mainnet deploy) when it exists
  server: { fs: { allow: [".", "../contracts/deployments"] } },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        app: resolve(__dirname, "app/index.html"),
        design: resolve(__dirname, "design/index.html"),
      },
    },
  },
});
