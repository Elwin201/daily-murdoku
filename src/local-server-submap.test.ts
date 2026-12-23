import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createLocalServer } from "./local-server.js";

/*
 * De lokale server onder een submap (spec §7, rij "Productiecontrole"; UI-BUILD; besluit V83):
 * lokaal draait de productiecontrole tegen een productiebuild in public/, geserveerd onder het
 * pad /daily-murdoku/, zoals GitHub Pages de site serveert. Zonder submap blijft de server op de
 * root (src/local-server.test.ts).
 */
const SECRET = "geheim-buiten-public";
const BASE = "/daily-murdoku/";

let dir: string;
let server: Server;
let port: number;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "local-server-submap-"));
  await writeFile(join(dir, "package.json"), JSON.stringify({ name: SECRET }));
  await mkdir(join(dir, "public", "spelregels"), { recursive: true });
  await writeFile(join(dir, "public", "index.html"), "<title>Start</title>");
  await writeFile(join(dir, "public", "spelregels", "index.html"), "<title>Regels</title>");
  await writeFile(join(dir, "public", "stijl.css"), "body { margin: 0; }");
  server = createLocalServer(join(dir, "public"), BASE);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

after(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(dir, { recursive: true, force: true });
});

function ask(path: string, at = port): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: at, path }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    req.setTimeout(5000, () => req.destroy(new Error(`geen antwoord op ${path} binnen 5 s`)));
    req.end();
  });
}

test("UI-BUILD: onder een submap geeft de lokale server de startpagina, de spelregels en een bestand uit public/ (V83)", async () => {
  assert.deepEqual(await ask("/daily-murdoku/"), { status: 200, body: "<title>Start</title>" });
  assert.deepEqual(await ask("/daily-murdoku/spelregels/"), { status: 200, body: "<title>Regels</title>" });
  assert.deepEqual(await ask("/daily-murdoku/stijl.css"), { status: 200, body: "body { margin: 0; }" });
  assert.deepEqual(await ask("/daily-murdoku/index.html?x=1"), { status: 200, body: "<title>Start</title>" });
});

for (const path of [
  "/",
  "/index.html",
  "/spelregels/",
  "/stijl.css",
  "/daily-murdoku",
  "/daily-murdokux/",
  "/anders/daily-murdoku/",
  "/daily-murdoku/../package.json",
  "/daily-murdoku/%2e%2e/package.json",
  "/daily-murdoku/..%2fpackage.json",
  "/daily-murdoku/spelregels/..%2f..%2fpackage.json",
  "/daily-murdoku/bestaat-niet.html",
]) {
  test(`UI-BUILD: onder een submap geeft de lokale server niets buiten die submap of buiten public/: ${path} is 404 (V83)`, async () => {
    const answer = await ask(path);
    assert.equal(answer.status, 404);
    assert.ok(!answer.body.includes("Start") && !answer.body.includes(SECRET), answer.body);
  });
}

test("ALG: de lokale server weigert een submap die niet met / begint en eindigt", () => {
  for (const base of ["daily-murdoku/", "/daily-murdoku", "", "//", "/a//b/"]) {
    assert.throws(() => createLocalServer(dir, base), /submap/, base);
  }
});

// --- npm run serve met BASE_PATH ----------------------------------------------------------------

const SERVE = fileURLToPath(new URL("./serve-site.js", import.meta.url));

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const address = probe.address() as AddressInfo;
  await new Promise((resolve) => probe.close(resolve));
  return address.port;
}

/** Start `npm run serve` (dist/serve-site.js) met `env` en geeft de eerste regel op stdout, of de fout. */
async function serve(env: Record<string, string>): Promise<{ line: string; stderr: () => string; at: number; stop: () => Promise<void> }> {
  const at = await freePort();
  const child = spawn(process.execPath, [SERVE], { env: { ...process.env, PORT: String(at), ...env }, stdio: ["ignore", "pipe", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf8");
  });
  // "close" en niet "exit": dan is ook alle uitvoer op stderr binnen.
  const exited = new Promise<number | null>((resolve) => child.on("close", (code) => resolve(code)));
  const line = await Promise.race([
    new Promise<string>((resolve) => child.stdout.once("data", (chunk: Buffer) => resolve(chunk.toString("utf8")))),
    exited.then(() => ""),
    new Promise<string>((_, reject) => setTimeout(() => reject(new Error("serve-site antwoordt niet binnen 10 s")), 10_000).unref()),
  ]);
  const stop = async (): Promise<void> => {
    child.kill("SIGKILL");
    await exited;
  };
  return { line, stderr: () => stderr, at, stop };
}

test("UI-BUILD: npm run serve met BASE_PATH=/daily-murdoku/ serveert public/ onder die submap en meldt dat adres (V83)", async () => {
  const running = await serve({ BASE_PATH: "/daily-murdoku/" });
  try {
    assert.match(running.line, new RegExp(`http://127\\.0\\.0\\.1:${running.at}/daily-murdoku/`));
    // Buiten de submap is er niets, ook niet de startpagina; of public/ er al staat, hangt af van een eerdere build.
    assert.equal((await ask("/", running.at)).status, 404);
    assert.equal((await ask("/package.json", running.at)).status, 404);
  } finally {
    await running.stop();
  }
});

test("ALG: npm run serve met een ongeldige BASE_PATH stopt met een melding die de variabele noemt", async () => {
  const running = await serve({ BASE_PATH: "daily-murdoku" });
  await running.stop();
  assert.equal(running.line, "");
  assert.match(running.stderr(), /BASE_PATH/);
});
