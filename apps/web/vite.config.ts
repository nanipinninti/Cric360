import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [
    {
      name: "quick-offline-shell",
      apply: "build",
      enforce: "post",
      generateBundle(_, bundle) {
        const assets = Object.keys(bundle)
          .filter(
            (file) =>
              /^assets\/index-.*\.(js|css)$/.test(file) ||
              /-latin-.*\.woff2$/.test(file),
          )
          .map((f) => "/" + f);
        const source = readFileSync(
          new URL("./src/shell-worker.js", import.meta.url),
          "utf8",
        )
          .replace("__ASSETS__", JSON.stringify(assets))
          .replace("__VERSION__", JSON.stringify(assets.join("|")));
        this.emitFile({ type: "asset", fileName: "sw.js", source });
      },
    },
  ],
  build: { outDir: "dist" },
});
