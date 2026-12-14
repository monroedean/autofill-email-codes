/* global console */
import { build, context } from "esbuild";
import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const rootDir = process.cwd();
const distDir = path.join(rootDir, "dist");
const watchMode = process.argv.includes("--watch");

const entryPoints = [
  "src/background/service-worker.js",
  "src/content/gmail-watcher.js",
  "src/content/suggestion-chip.js",
  "src/popup/popup.js",
];

async function copyStaticFiles() {
  await mkdir(path.join(distDir, "src", "popup"), { recursive: true });
  await cp("manifest.json", path.join(distDir, "manifest.json"));
  await cp("src/popup/popup.html", path.join(distDir, "src/popup/popup.html"));
  await cp("src/popup/popup.css", path.join(distDir, "src/popup/popup.css"));
  await cp("src/icons", path.join(distDir, "src/icons"), { recursive: true });
  for (const pkg of ["tldts", "tldts-core", "xmlchars"]) {
    await cp(
      `node_modules/${pkg}/LICENSE`,
      path.join(distDir, `LICENSE-${pkg}.txt`),
    );
  }
}

async function prepareDist() {
  await rm(distDir, { recursive: true, force: true });
  await mkdir(distDir, { recursive: true });
  await copyStaticFiles();
}

const buildOptions = {
  entryPoints,
  bundle: true,
  format: "iife",
  logLevel: "info",
  outbase: "src",
  outdir: "dist/src",
  platform: "browser",
  sourcemap: watchMode,
  target: "chrome120",
};

await prepareDist();

if (watchMode) {
  const ctx = await context(buildOptions);
  await ctx.watch();
  console.log("Watching extension sources...");
} else {
  await build(buildOptions);
}
