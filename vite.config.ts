import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const appVersion: string = JSON.parse(readFileSync(new URL("./src-tauri/tauri.conf.json", import.meta.url), "utf8")).version;

export default defineConfig({
  plugins: [svelte()],
  clearScreen: false,
  define: {
    // `tauri build` sets TAURI_ENV_PLATFORM: only the browser preview uses demo data
    __WS_DEMO__: JSON.stringify(!process.env.TAURI_ENV_PLATFORM),
    __WS_WEB__: "false", // the web version has its own vite.web.config.ts
    __WS_FAKE__: "false",
    __WS_VERSION__: JSON.stringify(appVersion),
  },
  server: {
    port: 1430,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: {
    target: "es2022",
    cssMinify: true,
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("./index.html", import.meta.url)),
        setup: fileURLToPath(new URL("./setup.html", import.meta.url)),
      },
    },
  },
});
