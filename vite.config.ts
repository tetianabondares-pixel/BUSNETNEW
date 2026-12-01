import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "path";
import { localBlogApiPlugin } from "./server/vite-blog-api-plugin.mjs";

export default defineConfig({
  plugins: [react(), localBlogApiPlugin()],
  resolve: {
    alias: {
      "@": resolve(__dirname, "src"),
    },
  },
});
