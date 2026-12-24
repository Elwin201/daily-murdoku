import { test } from "node:test";
import assert from "node:assert/strict";
import { productionTarget } from "./e2e-production-target.js";

/*
 * Aanvulling op src/e2e-production-target.test.ts (spec §7, rij "Productiecontrole"; UI-BUILD;
 * besluit V83): wat een bruikbare E2E_PRODUCTION_URL is, per onderdeel apart. Een URL met alleen
 * een gebruikersnaam, of alleen een wachtwoord, is evengoed onbruikbaar: de productiecontrole
 * stuurt nooit inloggegevens mee.
 */

for (const url of [
  "https://gebruiker@elwin201.github.io/daily-murdoku/",
  "https://:wachtwoord-77@elwin201.github.io/daily-murdoku/",
  "https://gebruiker:@elwin201.github.io/daily-murdoku/",
]) {
  test(`V83: een E2E_PRODUCTION_URL met inloggegevens is onbruikbaar, ook met alleen een gebruikersnaam of alleen een wachtwoord: ${url.replace(/wachtwoord-77/, "…")}`, () => {
    assert.throws(
      () => productionTarget({ E2E_PRODUCTION_URL: url }),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /E2E_PRODUCTION_URL/);
        assert.ok(!error.message.includes("wachtwoord-77") && !error.message.includes("gebruiker"), error.message);
        return true;
      },
    );
  });
}

test("V83: een bruikbare E2E_PRODUCTION_URL is een https-URL met een pad dat op / eindigt; de basis-URL is die URL, en de controle start dan geen lokale server", () => {
  for (const url of [
    "https://elwin201.github.io/daily-murdoku/",
    "https://voorbeeld.test/",
    "https://voorbeeld.test/een/dieper/pad/",
    "https://voorbeeld.test:8443/daily-murdoku/",
  ]) {
    assert.deepEqual(productionTarget({ E2E_PRODUCTION_URL: url }), { baseURL: url, external: true }, url);
  }
});

test("V83: zonder E2E_PRODUCTION_URL, ook als er andere variabelen staan, draait de controle tegen de lokale server onder de submap, nooit tegen een externe URL", () => {
  for (const env of [{}, { E2E_BASE_URL: "https://voorbeeld.test/", VERCEL_AUTOMATION_BYPASS_SECRET: "geheim", E2E_PRODUCTION_URL: undefined }]) {
    assert.deepEqual(productionTarget(env), { baseURL: "http://127.0.0.1:4174/daily-murdoku/", external: false });
  }
});
