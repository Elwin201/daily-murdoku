import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLocalServer } from "./local-server.js";

/*
 * Aanvulling op src/local-server-submap.test.ts (spec §7, rij "Productiecontrole"; UI-BUILD;
 * besluit V83): de lokale server geeft onder de submap niets buiten de submap, ook niet bij een
 * pad dat even lang is als de submap of er alleen op lijkt, en geeft de bestanden onder de
 * submap met het juiste inhoudstype (een module moet als JavaScript komen, anders laadt de
 * browser haar niet).
 */
const BASE = "/daily-murdoku/";
let dir: string;
let server: Server;
let port: number;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "local-server-submap-aanvulling-"));
  await mkdir(join(dir, "public", "spelregels"), { recursive: true });
  await mkdir(join(dir, "public", "js", "ui"), { recursive: true });
  await mkdir(join(dir, "public", "fonts"), { recursive: true });
  await writeFile(join(dir, "public", "index.html"), "<title>Start</title>");
  await writeFile(join(dir, "public", "spelregels", "index.html"), "<title>Regels</title>");
  await writeFile(join(dir, "public", "js", "ui", "daily.js"), "export {};");
  await writeFile(join(dir, "public", "fonts", "inter.woff2"), "font");
  await writeFile(join(dir, "public", "stijl.css"), "body {}");
  server = createLocalServer(join(dir, "public"), BASE);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

after(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(dir, { recursive: true, force: true });
});

function ask(path: string, method = "GET"): Promise<{ status: number; type: string | undefined; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, type: res.headers["content-type"], body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    req.setTimeout(5000, () => req.destroy(new Error(`geen antwoord op ${path} binnen 5 s`)));
    req.end();
  });
}

// De submap is "/daily-murdoku/" (15 tekens). Elk van deze paden is buiten de submap, en na het
// 15e teken staat een pad dat wel bestaat: een server die de submap alleen aan zijn lengte
// herkent, zou ze geven.
for (const path of [
  "/daily-murdokx/spelregels/",
  "/xxxxxxxxxxxxx/spelregels/",
  "/daily-murdoku-/spelregels/",
  "/DAILY-MURDOKU/",
  "/Daily-Murdoku/spelregels/",
  "/daily-murdoku%2Fspelregels%2F",
  "/%64aily-murdoku/spelregels/",
]) {
  test(`UI-BUILD: de lokale server geeft onder een submap niets voor een pad dat de submap alleen nabootst: ${path} is 404 (V83)`, async () => {
    const answer = await ask(path);
    assert.equal(answer.status, 404);
    assert.ok(!answer.body.includes("Regels") && !answer.body.includes("Start"), answer.body);
  });
}

test("UI-BUILD: onder een submap geeft de lokale server elk bestand met het juiste inhoudstype: een module als JavaScript, een font als font, een stijl als CSS (V83)", async () => {
  const types: Array<[string, string]> = [
    ["/daily-murdoku/", "text/html"],
    ["/daily-murdoku/spelregels/", "text/html"],
    ["/daily-murdoku/js/ui/daily.js", "text/javascript"],
    ["/daily-murdoku/fonts/inter.woff2", "font/woff2"],
    ["/daily-murdoku/stijl.css", "text/css"],
  ];
  for (const [path, type] of types) {
    const answer = await ask(path);
    assert.equal(answer.status, 200, path);
    assert.ok(answer.type?.startsWith(type), `${path}: ${answer.type}`);
  }
});

test("UI-BUILD: onder een submap geeft de lokale server voor een andere methode dan GET en HEAD 405, en HEAD geeft geen inhoud", async () => {
  assert.equal((await ask("/daily-murdoku/", "POST")).status, 405);
  const head = await ask("/daily-murdoku/", "HEAD");
  assert.equal(head.status, 200);
  assert.equal(head.body, "");
});
