import { mkdir, writeFile } from "node:fs/promises";
import { renderPage } from "./site.js";

const outDir = new URL("../public/", import.meta.url);

await mkdir(outDir, { recursive: true });
await writeFile(new URL("index.html", outDir), renderPage());
console.log(`Site gebouwd in ${outDir.pathname}`);
