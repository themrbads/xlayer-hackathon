import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// relative base so the built site works from any path (a normal host or a DeWEB site)
export default defineConfig({ plugins: [react()], base: "./" });
