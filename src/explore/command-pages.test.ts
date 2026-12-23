import { test } from "node:test";
import assert from "node:assert/strict";
import { previewTarget } from "./command.js";

/*
 * De verkenning draait nooit tegen productie, ook niet nu productie op GitHub Pages staat
 * (spec §7, rij "Exploratief"; besluiten V75 en V83): alleen een preview-deploy van Vercel of een
 * lokaal geserveerde preview-build is een doel.
 */

const PREVIEW = "https://daily-murdoku-abc123-team.vercel.app/";

test("V75: de verkenning weigert productie op GitHub Pages in elke schrijfwijze, en een adres dat er alleen op lijkt (V83)", () => {
  for (const bad of [
    "https://elwin201.github.io/daily-murdoku/",
    "https://elwin201.github.io/daily-murdoku",
    "http://elwin201.github.io/daily-murdoku/",
    "HTTPS://ELWIN201.GITHUB.IO/DAILY-MURDOKU/",
    "https://elwin201.github.io/",
    "https://elwin201.github.io/daily-murdoku/spelregels/",
    "https://elwin201.github.io:443/daily-murdoku/x",
    "https://daily-murdoku-x.github.io/",
    "https://daily-murdoku-x.vercel.app.evil.test/",
    "https://daily-murdoku-x.vercel.app@elwin201.github.io/daily-murdoku/",
    "https://elwin201.github.io/daily-murdoku/?x=1",
    "https://elwin201.github.io/daily-murdoku/#kop",
  ]) {
    assert.throws(() => previewTarget(bad, "geheim"), /EXPLORE_BASE_URL/, bad);
  }
});

test("V75: de verkenning weigert ook productie op Pages zonder geheim met de melding over de URL, en noemt het geheim nooit", () => {
  try {
    previewTarget("https://elwin201.github.io/daily-murdoku/", "zeer-geheim-42");
    assert.fail("productie op Pages is geweigerd");
  } catch (error) {
    assert.match(String(error), /EXPLORE_BASE_URL/);
    assert.doesNotMatch(String(error), /zeer-geheim-42/);
  }
});

test("V75: de verkenning blijft een preview-deploy van Vercel en een lokale preview-build accepteren (V83)", () => {
  assert.equal(previewTarget(PREVIEW, "geheim").baseUrl, PREVIEW);
  assert.equal(previewTarget("http://127.0.0.1:4391/", undefined).origin, "http://127.0.0.1:4391");
  assert.equal(previewTarget("http://localhost:4391/", undefined).origin, "http://localhost:4391");
});
