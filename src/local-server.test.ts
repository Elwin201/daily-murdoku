import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLocalServer } from "./local-server.js";

/*
 * De lokale server serveert de gebouwde site uit public/ voor de E2E-tests (spec §7, rij
 * "E2E"). De tests gebruiken een tijdelijke map met dezelfde opbouw als de repo: een map
 * public/ met de site en daarnaast een package.json die nooit naar buiten mag.
 */
const SECRET = "geheim-buiten-public";

let dir: string;
let server: Server;
let port: number;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "local-server-"));
  await writeFile(join(dir, "package.json"), JSON.stringify({ name: SECRET }));
  await mkdir(join(dir, "public", "regels"), { recursive: true });
  await writeFile(join(dir, "public", "index.html"), "<title>Start</title>");
  await writeFile(join(dir, "public", "regels", "index.html"), "<title>Regels</title>");
  await writeFile(join(dir, "public", "stijl.css"), "body { margin: 0; }");
  await writeFile(join(dir, "public", "onbekend.xyz"), "ruwe bytes");

  server = createLocalServer(join(dir, "public"));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

after(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(dir, { recursive: true, force: true });
});

interface Answer {
  status: number;
  contentType: string;
  body: string;
}

/**
 * Vraagt `path` op precies zoals het er staat. `fetch` en `new URL` halen `..` al uit een
 * pad voordat het verzoek de deur uit gaat; `http.request` stuurt het pad ongewijzigd.
 * Antwoordt de server niet, dan faalt de test in plaats van te blijven hangen.
 */
function ask(path: string, method = "GET"): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () =>
        resolve({
          status: res.statusCode ?? 0,
          contentType: res.headers["content-type"] ?? "",
          body: Buffer.concat(chunks).toString("utf8"),
        }),
      );
    });
    req.on("error", reject);
    req.setTimeout(5000, () => req.destroy(new Error(`geen antwoord op ${method} ${path} binnen 5 s`)));
    req.end();
  });
}

test("ALG: de lokale server geeft op / de startpagina uit public/", async () => {
  const answer = await ask("/");
  assert.equal(answer.status, 200);
  assert.equal(answer.contentType, "text/html; charset=utf-8");
  assert.equal(answer.body, "<title>Start</title>");
});

test("ALG: de lokale server geeft een bestand uit public/ met het inhoudstype van zijn extensie", async () => {
  const css = await ask("/stijl.css");
  assert.equal(css.status, 200);
  assert.equal(css.contentType, "text/css; charset=utf-8");
  assert.equal(css.body, "body { margin: 0; }");

  const html = await ask("/index.html");
  assert.equal(html.status, 200);
  assert.equal(html.contentType, "text/html; charset=utf-8");

  const unknown = await ask("/onbekend.xyz");
  assert.equal(unknown.status, 200);
  assert.equal(unknown.contentType, "application/octet-stream");
});

test("ALG: de lokale server geeft bij een map met een slash erachter haar index.html", async () => {
  const answer = await ask("/regels/");
  assert.equal(answer.status, 200);
  assert.equal(answer.body, "<title>Regels</title>");
});

test("ALG: de lokale server negeert de querystring", async () => {
  const answer = await ask("/?puzzel=1");
  assert.equal(answer.status, 200);
  assert.equal(answer.body, "<title>Start</title>");
});

const NOT_FOUND = [
  "/../package.json",
  "/%2e%2e/package.json",
  "/..%2fpackage.json",
  "/%2e%2e%2fpackage.json",
  "/regels/../../package.json",
  "/regels/..%2f..%2fpackage.json",
  "/package.json",
  "/bestaat-niet/",
  "/bestaat-niet.html",
  "/regels",
  "/%zz",
  "/index.html%00",
];

for (const path of NOT_FOUND) {
  test(`ALG: de lokale server geeft niets buiten public/: ${path} is 404`, async () => {
    const answer = await ask(path);
    assert.equal(answer.status, 404);
    assert.ok(!answer.body.includes(SECRET), "het antwoord bevat de inhoud van package.json");
  });
}

test("ALG: de lokale server weigert andere methoden dan GET en HEAD met 405", async () => {
  const post = await ask("/", "POST");
  assert.equal(post.status, 405);
  assert.ok(!post.body.includes("Start"));

  const head = await ask("/", "HEAD");
  assert.equal(head.status, 200);
  assert.equal(head.body, "");
});
