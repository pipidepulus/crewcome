import { createRequire } from "node:module";
import { copyFile, mkdir, readdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const packageJsonPath = require.resolve("maplibre-gl/package.json");
const distributionDirectory = resolve(dirname(packageJsonPath), "dist");
const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const publicDirectory = resolve(projectRoot, "public", "maplibre");
const distributionFiles = await readdir(distributionDirectory);
const requiredFiles = ["maplibre-gl-worker.mjs"];
const optionalFiles = ["maplibre-gl-shared.mjs"];

for (const filename of requiredFiles) {
  if (!distributionFiles.includes(filename)) {
    throw new Error(`Required MapLibre worker file is missing: ${filename}`);
  }
}

const filesToCopy = [
  ...requiredFiles,
  ...optionalFiles.filter((filename) => distributionFiles.includes(filename)),
];

await mkdir(publicDirectory, { recursive: true });
await Promise.all(
  filesToCopy.map((filename) =>
    copyFile(
      join(distributionDirectory, filename),
      join(publicDirectory, filename),
    ),
  ),
);

console.info(`Copied MapLibre worker files: ${filesToCopy.join(", ")}`);
