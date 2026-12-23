import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { extname, resolve, sep } from "node:path";

/*
 * Lokale server voor de E2E-tests (spec §7, rijen "E2E" en "Productiecontrole"): hij serveert
 * de gebouwde site uit één map, zoals Vercel en GitHub Pages dat met public/ doen. Standaard op
 * de root; de productiecontrole serveert hem onder de submap /daily-murdoku/, zoals productie op
 * GitHub Pages (UI-BUILD, besluit V83). Alleen voor tests en lokaal kijken; hij komt niet in de
 * site.
 */

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".woff2": "font/woff2",
};

/**
 * Het bestand in `root` dat bij het pad van een verzoek hoort, of `undefined` als het pad
 * niet te lezen is, niet onder `basePath` valt of buiten `root` uitkomt. Een pad dat op "/"
 * eindigt, wijst naar de index.html van die map.
 */
function fileFor(root: string, basePath: string, requestUrl: string): string | undefined {
  let path: string;
  try {
    const pathname = new URL(requestUrl, "http://localhost").pathname;
    if (!pathname.startsWith(basePath)) return undefined;
    path = decodeURIComponent(pathname.slice(basePath.length - 1));
  } catch {
    return undefined;
  }
  const file = resolve(root, `.${path}${path.endsWith("/") ? "index.html" : ""}`);
  return file.startsWith(root + sep) ? file : undefined;
}

/**
 * Een HTTP-server die alleen de bestanden uit de map `root` geeft, onder het pad `basePath`
 * (standaard "/"), en verder 404. `basePath` begint en eindigt met "/", zoals "/daily-murdoku/".
 */
export function createLocalServer(root: string, basePath = "/"): Server {
  if (!/^\/([^/]+\/)*$/.test(basePath)) {
    throw new Error(`De submap van de lokale server begint en eindigt met "/", zoals "/daily-murdoku/".`);
  }
  const base = resolve(root);
  return createServer(async (req, res) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { allow: "GET, HEAD" }).end();
      return;
    }
    const file = fileFor(base, basePath, req.url ?? "/");
    const body = file === undefined ? undefined : await readFile(file).catch(() => undefined);
    if (file === undefined || body === undefined) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Niet gevonden");
      return;
    }
    const contentType = CONTENT_TYPES[extname(file)] ?? "application/octet-stream";
    res.writeHead(200, { "content-type": contentType }).end(body);
  });
}
