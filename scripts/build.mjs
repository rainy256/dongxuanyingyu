import { build } from "esbuild";
import { mkdir, writeFile } from "node:fs/promises";
await mkdir("src/generated", { recursive: true });
const result = await build({
  entryPoints: ["src/admin.js"],
  bundle: true,
  format: "esm",
  target: "es2022",
  write: false,
  minify: true,
});
await writeFile("src/generated/admin.txt", result.outputFiles[0].text);
