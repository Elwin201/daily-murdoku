import { test } from "node:test";
import assert from "node:assert/strict";
import { inspect } from "node:util";
import { FETCH_ATTEMPTS, e2eTarget, withRetries } from "./e2e-target.js";

/*
 * Waar de E2E-tests tegen draaien (spec §7, rij "E2E"; UI-BUILD; besluiten V69 en V71):
 * lokaal tegen public/, in CI tegen de preview-deploy op Vercel. De waarden hieronder zijn
 * verzonnen; het echte geheim staat alleen als GitHub-secret.
 */
const PREVIEW = "https://daily-murdoku-abc123.vercel.app";
const SECRET = "verzonnen-geheim-0123456789";
const EXTERNAL = { E2E_BASE_URL: PREVIEW, VERCEL_AUTOMATION_BYPASS_SECRET: SECRET };

// --- Lokaal ---------------------------------------------------------------------------

test("UI-BUILD: zonder E2E_BASE_URL draait de E2E tegen de lokale server, zonder secret", () => {
  const target = e2eTarget({});
  assert.equal(target.external, false);
  assert.equal(target.baseURL, "http://127.0.0.1:4173/");
});

test("UI-BUILD: lokaal krijgt geen enkel verzoek een extra header, ook niet als het secret in de omgeving staat", () => {
  for (const env of [{}, { VERCEL_AUTOMATION_BYPASS_SECRET: SECRET }]) {
    const target = e2eTarget(env);
    assert.equal(target.external, false);
    for (const url of [target.baseURL, `${target.baseURL}puzzel/`, `${PREVIEW}/`, "https://vercel.live/x.js"]) {
      assert.equal(target.headersFor(url), undefined, url);
    }
  }
});

test("UI-FONTS: lokaal geldt de uitzondering voor de Vercel Toolbar niet (V71)", () => {
  const target = e2eTarget({});
  for (const url of ["https://vercel.live/_next-live/feedback/feedback.js", "https://vercel.live/", "wss://vercel.live/x"]) {
    assert.equal(target.isToolbarRequest(url), false, url);
  }
});

// --- Tegen de preview-deploy ------------------------------------------------------------

test("UI-BUILD: met E2E_BASE_URL draait de E2E tegen die URL en niet tegen de lokale server", () => {
  const target = e2eTarget(EXTERNAL);
  assert.equal(target.external, true);
  assert.equal(target.baseURL, `${PREVIEW}/`);
});

test("UI-BUILD: de herkomst van de preview krijgt de bypass-header en x-vercel-skip-toolbar: 1 (V69, V71)", () => {
  const target = e2eTarget(EXTERNAL);
  for (const url of [`${PREVIEW}/`, `${PREVIEW}/puzzel/landhuis-6x6/`, `${PREVIEW}/fonts/x.woff2?v=1`, `${PREVIEW}:443/`]) {
    assert.deepEqual(
      target.headersFor(url),
      { "x-vercel-protection-bypass": SECRET, "x-vercel-skip-toolbar": "1" },
      url,
    );
  }
});

test("UI-BUILD: een andere herkomst dan de preview krijgt de bypass-header nooit (V69)", () => {
  const target = e2eTarget(EXTERNAL);
  const others = [
    "https://vercel.live/_next-live/feedback/feedback.js",
    "https://vercel.com/login",
    "https://daily-murdoku.vercel.app/", // productie
    "https://daily-murdoku-abc124.vercel.app/", // een andere deploy
    "https://daily-murdoku-abc123.vercel.app.example.com/", // begint met de naam van de preview
    "https://x.daily-murdoku-abc123.vercel.app/", // subdomein
    "http://daily-murdoku-abc123.vercel.app/", // ander schema
    "https://daily-murdoku-abc123.vercel.app:8443/", // andere poort
    `https://example.com/?next=${encodeURIComponent(PREVIEW)}`,
    `https://example.com/${PREVIEW}/`,
    "data:text/plain,hoi",
    "about:blank",
    "geen url",
    "",
  ];
  for (const url of others) assert.equal(target.headersFor(url), undefined, url);
});

test("UI-BUILD: het geheim komt nooit in een URL: de basis-URL blijft zonder query (V69)", () => {
  const target = e2eTarget(EXTERNAL);
  assert.equal(new URL(target.baseURL).search, "");
  assert.ok(!target.baseURL.includes(SECRET));
});

test("UI-BUILD: het doel van de E2E laat het geheim niet zien als het wordt afgedrukt (V69)", () => {
  const target = e2eTarget(EXTERNAL);
  for (const printed of [JSON.stringify(target), inspect(target, { depth: 5, showHidden: true }), String(target)]) {
    assert.ok(!printed.includes(SECRET), printed);
  }
});

test("UI-BUILD: een externe basis-URL zonder secret stopt met een fout die de variabele noemt (V69)", () => {
  for (const env of [
    { E2E_BASE_URL: PREVIEW },
    { E2E_BASE_URL: PREVIEW, VERCEL_AUTOMATION_BYPASS_SECRET: "" },
    { E2E_BASE_URL: PREVIEW, VERCEL_AUTOMATION_BYPASS_SECRET: "   " },
  ]) {
    assert.throws(() => e2eTarget(env), /VERCEL_AUTOMATION_BYPASS_SECRET/);
  }
});

test("UI-BUILD: een lege of ongeldige E2E_BASE_URL valt niet terug op de lokale server maar stopt met een fout", () => {
  const invalid = [
    "",
    "   ",
    "geen url",
    "daily-murdoku-abc123.vercel.app",
    "ftp://daily-murdoku-abc123.vercel.app/",
    `${PREVIEW}/?x-vercel-protection-bypass=${SECRET}`,
    `${PREVIEW}/?a=b`,
    `${PREVIEW}/#deel`,
    `https://gebruiker:${SECRET}@daily-murdoku-abc123.vercel.app/`,
  ];
  for (const url of invalid) {
    assert.throws(
      () => e2eTarget({ E2E_BASE_URL: url, VERCEL_AUTOMATION_BYPASS_SECRET: SECRET }),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /E2E_BASE_URL/, url);
        // De melding herhaalt geen waarde: in een verkeerde URL kan een geheim staan.
        assert.ok(!error.message.includes(SECRET), url);
        return true;
      },
    );
  }
});

test("UI-BUILD: geen enkele foutmelding bevat de waarde van het secret (V69)", () => {
  const messages: string[] = [];
  for (const env of [
    { E2E_BASE_URL: "", VERCEL_AUTOMATION_BYPASS_SECRET: SECRET },
    { E2E_BASE_URL: `${PREVIEW}/?geheim=${SECRET}`, VERCEL_AUTOMATION_BYPASS_SECRET: SECRET },
    { E2E_BASE_URL: PREVIEW },
  ]) {
    try {
      e2eTarget(env);
      assert.fail("er kwam geen fout");
    } catch (error) {
      messages.push(String(error instanceof Error ? (error.stack ?? error.message) : error));
    }
  }
  assert.equal(messages.length, 3);
  for (const message of messages) assert.ok(!message.includes(SECRET), message);
});

// --- De Vercel Toolbar (V71) ---------------------------------------------------------------

test("UI-FONTS: op een preview-deploy is een verzoek van de Vercel Toolbar toegestaan (V71)", () => {
  const target = e2eTarget(EXTERNAL);
  for (const url of [
    "https://vercel.live/_next-live/feedback/feedback.js",
    "https://vercel.live/",
    "https://VERCEL.LIVE/x",
    "https://x.vercel.live/y",
    "https://vercel.live:443/z",
  ]) {
    assert.equal(target.isToolbarRequest(url), true, url);
  }
});

test("UI-FONTS: elk ander verzoek naar een andere herkomst blijft een probleem, ook op een preview-deploy (V71)", () => {
  const target = e2eTarget(EXTERNAL);
  for (const url of [
    `${PREVIEW}/`,
    `${PREVIEW}/vercel.live/x.js`,
    "https://fonts.googleapis.com/css2?family=Inter",
    "https://example.com/?van=vercel.live",
    "https://vercel.live.example.com/x.js",
    "https://nietvercel.live/x.js",
    "https://vercel.com/x.js",
    "https://daily-murdoku.vercel.app/",
    "http://vercel.live/x.js", // alleen https telt
    "wss://vercel.live/socket",
    "https://vercel.live:8443/x.js", // andere poort, dus een andere herkomst
    "geen url",
    "",
  ]) {
    assert.equal(target.isToolbarRequest(url), false, url);
  }
});

// --- Een verzoek naar de preview opnieuw proberen ----------------------------------------

test("ALG: withRetries geeft het eerste gelukte antwoord, ook na mislukte pogingen, en probeert daarna niet meer", async () => {
  let calls = 0;
  const answer = await withRetries(async () => {
    calls += 1;
    if (calls < FETCH_ATTEMPTS) throw new Error("socket hang up");
    return "antwoord";
  });
  assert.equal(answer, "antwoord");
  assert.equal(calls, FETCH_ATTEMPTS);

  let once = 0;
  assert.equal(await withRetries(async () => ++once), 1);
  assert.equal(once, 1, "een gelukte poging wordt niet herhaald");
});

test("ALG: withRetries probeert hoogstens FETCH_ATTEMPTS keer en gooit dan de fout van de laatste poging", async () => {
  assert.ok(FETCH_ATTEMPTS >= 2 && FETCH_ATTEMPTS <= 5, "een paar pogingen, niet één en niet eindeloos");
  let calls = 0;
  await assert.rejects(
    withRetries(async () => {
      calls += 1;
      throw new Error(`poging ${calls}`);
    }),
    new RegExp(`^Error: poging ${FETCH_ATTEMPTS}$`),
  );
  assert.equal(calls, FETCH_ATTEMPTS);
});
