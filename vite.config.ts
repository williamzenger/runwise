import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { readFileSync } from "node:fs";
export default defineConfig({
  publicDir: false,
  plugins: [
    react(),
    tailwind(),
    {
      name: "bundled-road-snapshot",
      enforce: "pre",
      load(id) {
        if (id.endsWith("/brisbane.json.gz"))
          return (
            'export default Uint8Array.from(atob("' +
            readFileSync(id).toString("base64") +
            '"),c=>c.charCodeAt(0))'
          );
      },
    },
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.endsWith("brisbane.json.gz")) return "roads";
        },
      },
    },
  },
});
