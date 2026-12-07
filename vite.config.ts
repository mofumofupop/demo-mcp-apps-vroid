import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// MCP Apps のビューは 1 枚の HTML として返すので、JS もすべてインライン化する
export default defineConfig({
  root: "view",
  plugins: [viteSingleFile()],
  // 親ディレクトリの postcss.config.mjs (Tailwind 用) を拾わないよう、空の設定を明示する
  css: { postcss: {} },
  build: { outDir: "../dist-view", emptyOutDir: true, target: "es2022" },
});
