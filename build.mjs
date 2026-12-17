import { build } from "esbuild";
import { mkdir, copyFile, readFile } from "node:fs/promises";
const licenses = await Promise.all(
  [
    "diff/LICENSE",
    "entities/LICENSE",
    "linkify-it/LICENSE",
    "markdown-it/LICENSE",
    "mdurl/LICENSE",
    "punycode.js/LICENSE-MIT.txt",
    "uc.micro/LICENSE.txt",
  ].map(
    async (path) =>
      path + "\n" + (await readFile("node_modules/" + path, "utf8")),
  ),
);
const footer = {
  js: "/*! Third-party licenses\n" + licenses.join("\n") + "\n*/",
};
await build({
  footer,
  entryPoints: ["src/main.ts"],
  platform: "node",
  target: "es2022",
  external: ["obsidian", "electron"],
  outfile: "main.js",
  bundle: true,
  format: "cjs",
  minify: true,
  legalComments: "inline",
});
await mkdir("dist", { recursive: true });
for (const file of ["main.js", "manifest.json", "styles.css"])
  await copyFile(file, "dist/" + file);
