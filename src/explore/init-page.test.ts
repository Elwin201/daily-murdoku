import { test } from "node:test";
import assert from "node:assert/strict";
import { installPreviewAccess, type RoutablePage } from "./init-page.js";

/*
 * De toegang van Playwright-MCP tot de preview achter de Vercel-login (story F9, besluit V75,
 * net als de gescripte E2E in e2e/fixtures.ts, V69): het geheim gaat alleen als header mee,
 * alleen naar de herkomst van de preview, en volgt geen redirect. Met een nagemaakte pagina,
 * zonder browser.
 */

const PREVIEW = "https://daily-murdoku-abc123-team.vercel.app/";
const SECRET = "verzonnen-geheim-0123456789";

interface Recorded {
  matcher?: (url: URL) => boolean;
  handler?: (route: FakeRoute) => Promise<void>;
}

interface FakeRoute {
  request(): { url(): string; headers(): Record<string, string> };
  fetch(options: { headers: Record<string, string>; maxRedirects: number }): Promise<unknown>;
  fulfill(options: { response: unknown }): Promise<void>;
  abort(): Promise<void>;
}

function fakePage(): { page: RoutablePage; recorded: Recorded } {
  const recorded: Recorded = {};
  const page = {
    route: async (matcher: (url: URL) => boolean, handler: (route: FakeRoute) => Promise<void>) => {
      recorded.matcher = matcher;
      recorded.handler = handler;
    },
  } as unknown as RoutablePage;
  return { page, recorded };
}

function fakeRoute(url: string, fail = false) {
  const calls: { fetched?: { headers: Record<string, string>; maxRedirects: number }; fulfilled?: unknown; aborted: boolean } = { aborted: false };
  const route: FakeRoute = {
    request: () => ({ url: () => url, headers: () => ({ accept: "text/html" }) }),
    fetch: async (options) => {
      calls.fetched = options;
      if (fail) throw new Error(`mislukt met headers ${JSON.stringify(options.headers)}`);
      return "antwoord";
    },
    fulfill: async (options) => {
      calls.fulfilled = options.response;
    },
    abort: async () => {
      calls.aborted = true;
    },
  };
  return { route, calls };
}

test("ALG: alleen verzoeken naar de herkomst van de preview krijgen de bypass-header en x-vercel-skip-toolbar, zonder redirect te volgen", async () => {
  const { page, recorded } = fakePage();
  await installPreviewAccess(page, { EXPLORE_BASE_URL: PREVIEW, VERCEL_AUTOMATION_BYPASS_SECRET: SECRET });
  assert.ok(recorded.matcher && recorded.handler);
  assert.equal(recorded.matcher(new URL(`${PREVIEW}testpuzzels/landhuis-6x6.html`)), true);
  for (const other of ["https://vercel.live/x", "https://daily-murdoku.vercel.app/", "https://example.com/", "http://daily-murdoku-abc123-team.vercel.app/"]) {
    assert.equal(recorded.matcher(new URL(other)), false, other);
  }
  const { route, calls } = fakeRoute(`${PREVIEW}index.html`);
  await recorded.handler(route);
  assert.deepEqual(calls.fetched, {
    headers: { accept: "text/html", "x-vercel-protection-bypass": SECRET, "x-vercel-skip-toolbar": "1" },
    maxRedirects: 0,
  });
  assert.equal(calls.fulfilled, "antwoord");
});

test("ALG: mislukt het ophalen, dan wordt het verzoek afgebroken en gaat de fout (met de headers) niet door", async () => {
  const { page, recorded } = fakePage();
  await installPreviewAccess(page, { EXPLORE_BASE_URL: PREVIEW, VERCEL_AUTOMATION_BYPASS_SECRET: SECRET });
  const { route, calls } = fakeRoute(`${PREVIEW}index.html`, true);
  await recorded.handler!(route);
  assert.equal(calls.aborted, true);
});

test("ALG: zonder geheim (lokaal) of zonder URL registreert de pagina niets", async () => {
  for (const env of [{ EXPLORE_BASE_URL: "http://127.0.0.1:4391/" }, { VERCEL_AUTOMATION_BYPASS_SECRET: SECRET }, {}]) {
    const { page, recorded } = fakePage();
    await installPreviewAccess(page, env);
    assert.equal(recorded.handler, undefined, JSON.stringify(Object.keys(env)));
  }
});
