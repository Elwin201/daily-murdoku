import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { parsePuzzle } from "./model/puzzle.js";
import { browserModules } from "./site-builder.js";
import { renderMediumPage, renderPage } from "./site.js";

/*
 * Hoe groot de tekeningen zijn (story #178): de browsercode van bord, meubels en portretten. De
 * maat van de HTML van het bord staat in src/ui/board.test.ts.
 */

test("ALG: de browsercode van bord, meubels en portretten is samen, per module met gzip, hoogstens 60 kB (UI-FONTS)", async () => {
  const dist = fileURLToPath(new URL("./", import.meta.url));
  const modules = new Map([...(await browserModules(dist, "ui/board.js")), ...(await browserModules(dist, "ui/portrait.js"))]);
  const names = [...modules.keys()];
  // De meubels en de portretten zitten erbij; anders meet de test niets.
  assert.ok(names.filter((name) => name.startsWith("ui/furniture/")).length >= 18, names.join(", "));
  assert.ok(names.includes("ui/portrait-drawing.js"), names.join(", "));
  const bytes = [...modules.values()].reduce((sum, source) => sum + gzipSync(source).length, 0);
  assert.ok(bytes <= 60_000, `${bytes} bytes`);
});

test("UI-DAILY: de pagina van de puzzels van de dag heeft geen getekend bord: de browser tekent alleen de puzzel van vandaag, met een bord dat hij zelf maakt (G-4)", () => {
  const parsed = parsePuzzle(readFileSync(new URL("../src/fixtures/golden/feest-6x6.puzzle.json", import.meta.url), "utf8"));
  assert.ok(parsed.ok);
  const daily = Array.from({ length: 30 }, (_, index) => ({ date: `2027-01-${String(index + 1).padStart(2, "0")}`, puzzle: parsed.value }));
  for (const page of [renderPage(daily), renderMediumPage(daily)]) {
    assert.doesNotMatch(page, /data-furniture|<svg|<button/);
    // 30 puzzels als gegevens: hoogstens 3 kB per puzzel, en de stijl.
    assert.ok(Buffer.byteLength(page) <= 120_000, `${Buffer.byteLength(page)} bytes`);
  }
});
