import { test } from "node:test";
import assert from "node:assert/strict";
import { inspect } from "node:util";
import { PRODUCTION_BASE_PATH, PRODUCTION_LOCAL_PORT, productionTarget } from "./e2e-production-target.js";

/*
 * Waar de productiecontrole tegen draait (spec §7, rij "Productiecontrole"; UI-BUILD; besluit
 * V83): in CI tegen de URL die de deploy naar GitHub Pages teruggeeft (`E2E_PRODUCTION_URL`),
 * lokaal tegen een productiebuild in public/, geserveerd onder /daily-murdoku/. Productie staat
 * niet achter een login: de controle stuurt nooit een geheim mee. De waarden hieronder zijn
 * verzonnen.
 */
const PRODUCTION = "https://elwin201.github.io/daily-murdoku/";
const SECRET = "verzonnen-geheim-0123456789";

test("V83: zonder E2E_PRODUCTION_URL draait de productiecontrole tegen de lokale server, onder de submap /daily-murdoku/", () => {
  const target = productionTarget({});
  assert.equal(target.external, false);
  assert.equal(PRODUCTION_BASE_PATH, "/daily-murdoku/");
  assert.equal(target.baseURL, `http://127.0.0.1:${PRODUCTION_LOCAL_PORT}/daily-murdoku/`);
  // Een eigen poort: de volledige suite en de productiecontrole kunnen naast elkaar draaien.
  assert.notEqual(PRODUCTION_LOCAL_PORT, 4173);
});

test("V83: met E2E_PRODUCTION_URL draait de productiecontrole tegen die URL", () => {
  for (const url of [PRODUCTION, "https://elwin201.github.io/", "https://voorbeeld.test/a/b/"]) {
    const target = productionTarget({ E2E_PRODUCTION_URL: url });
    assert.equal(target.external, true, url);
    assert.equal(target.baseURL, url);
  }
});

test("V83: de productiecontrole leest het geheim van de Vercel-login niet: met of zonder geheim in de omgeving hetzelfde doel, zonder headers (V69)", () => {
  for (const base of [{}, { E2E_PRODUCTION_URL: PRODUCTION }]) {
    const without = productionTarget(base);
    const withSecret = productionTarget({ ...base, VERCEL_AUTOMATION_BYPASS_SECRET: SECRET, E2E_BASE_URL: "https://daily-murdoku-abc.vercel.app/" });
    assert.deepEqual(withSecret, without);
    assert.deepEqual(Object.keys(withSecret).sort(), ["baseURL", "external"]);
    assert.ok(!inspect(withSecret, { depth: 5 }).includes(SECRET));
  }
});

test("V83: een onbruikbare E2E_PRODUCTION_URL stopt met een fout die de variabele noemt en niet de waarde", () => {
  for (const url of [
    "",
    " ",
    "geen-url",
    "http://elwin201.github.io/daily-murdoku/",
    "ftp://elwin201.github.io/daily-murdoku/",
    "https://gebruiker:wachtwoord-123@elwin201.github.io/daily-murdoku/",
    "https://elwin201.github.io/daily-murdoku/?x=query-123",
    "https://elwin201.github.io/daily-murdoku/?",
    "https://elwin201.github.io/daily-murdoku/#fragment-123",
    "https://elwin201.github.io/daily-murdoku/#",
    "https://elwin201.github.io/daily-murdoku",
    "https://elwin201.github.io/daily-murdoku/index.html",
  ]) {
    assert.throws(
      () => productionTarget({ E2E_PRODUCTION_URL: url }),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /E2E_PRODUCTION_URL/);
        for (const part of ["wachtwoord-123", "query-123", "fragment-123", "geen-url", "elwin201", "index.html"]) {
          assert.ok(!error.message.includes(part), `de melding noemt de waarde: ${error.message}`);
        }
        return true;
      },
      JSON.stringify(url),
    );
  }
});
