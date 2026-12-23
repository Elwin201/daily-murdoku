import { e2eTarget } from "../src/e2e-target.js";
import { expect, test, type Page } from "./fixtures.js";
import { watchPage } from "./paginabewaking.js";
import { testPuzzleUrl } from "./testpuzzels.js";

/*
 * De bewaking van de rooktest (e2e/paginabewaking.ts; spec §7, rij "E2E"; besluit V82) valt om
 * bij een fout op de deploy: een module die 404 geeft, een fout in de pagina, of een verzoek
 * naar een andere herkomst dat niet van de Vercel Toolbar is (UI-FONTS, besluit V71). Deze tests
 * maken zo'n fout zelf, met `page.route`, op een echte testpuzzel van de geteste site. Ze horen
 * bij de volledige suite, niet bij de rooktest.
 */
const PUZZLE = testPuzzleUrl("tuinhuis-4x4");
const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
const NO_TOOLBAR = (): boolean => false;

/** Zet `images` als extra `<img>` in de HTML van de pagina van de testpuzzel. */
async function injectImages(page: Page, origin: string, images: string[]): Promise<void> {
  await page.route(new URL(PUZZLE, origin).href, async (route) => {
    const response = await route.fetch();
    const html = (await response.text()).replace("</body>", `${images.map((src) => `<img alt="" src="${src}">`).join("")}</body>`);
    await route.fulfill({ response, body: html });
  });
}

/** Andere herkomsten antwoorden zonder netwerk: een plaatje, of 404 voor de Vercel Toolbar. */
async function fakeOtherOrigins(page: Page): Promise<void> {
  await page.route("https://elders.invalid/**", (route) => route.fulfill({ status: 200, contentType: "image/gif", body: GIF }));
  await page.route("https://vercel.live/**", (route) => route.fulfill({ status: 404, body: "" }));
  await page.route("https://vercel.live.elders.invalid/**", (route) => route.fulfill({ status: 200, contentType: "image/gif", body: GIF }));
}

test("UI-FONTS: de bewaking van de rooktest ziet geen probleem op een gewone testpuzzel, en ziet een module die 404 geeft (V82)", async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? "").origin;
  const clean = watchPage(page, origin, NO_TOOLBAR);
  await page.goto(PUZZLE, { waitUntil: "networkidle" });
  expect(clean.problems()).toEqual([]);

  const broken = await page.context().newPage();
  let module = "";
  await broken.route(`${origin}/js/**`, async (route) => {
    if (module === "") {
      module = route.request().url();
      await route.fulfill({ status: 404, body: "niet gevonden" });
    } else await route.continue();
  });
  const watch = watchPage(broken, origin, NO_TOOLBAR);
  await broken.goto(PUZZLE, { waitUntil: "networkidle" });

  expect(module).not.toBe("");
  expect(watch.problems()).toContain(`status 404: ${module}`);
});

test("UI-FONTS: de bewaking van de rooktest ziet een fout in de pagina (pageerror) (V82)", async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? "").origin;
  let module = "";
  await page.route(`${origin}/js/**`, async (route) => {
    if (module === "") {
      module = route.request().url();
      await route.fulfill({ status: 200, contentType: "text/javascript", body: 'throw new Error("kapot in de rooktest");' });
    } else await route.continue();
  });
  const watch = watchPage(page, origin, NO_TOOLBAR);
  await page.goto(PUZZLE, { waitUntil: "networkidle" });

  expect(module).not.toBe("");
  expect(watch.problems()).toContain("pageerror: kapot in de rooktest");
});

test("UI-FONTS: de bewaking van de rooktest ziet een verzoek naar een andere herkomst (V82)", async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? "").origin;
  await fakeOtherOrigins(page);
  await injectImages(page, origin, ["https://elders.invalid/x.gif"]);
  const watch = watchPage(page, origin, NO_TOOLBAR);
  const response = await page.goto(PUZZLE, { waitUntil: "networkidle" });

  expect(response?.status()).toBe(200);
  expect(watch.problems()).toEqual(["andere herkomst: https://elders.invalid/x.gif"]);
});

test("UI-FONTS: de bewaking van de rooktest laat alleen de Vercel Toolbar door, en alleen op een preview-deploy (V71, V82)", async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? "").origin;
  // Zo beslist de rooktest tegen een preview-deploy wat een verzoek van de toolbar is. Het geheim is verzonnen.
  const preview = e2eTarget({ E2E_BASE_URL: `${origin}/`, VERCEL_AUTOMATION_BYPASS_SECRET: "verzonnen-geheim" });
  await fakeOtherOrigins(page);
  await injectImages(page, origin, ["https://vercel.live/x.gif", "https://vercel.live.elders.invalid/y.gif"]);
  const onPreview = watchPage(page, origin, preview.isToolbarRequest);
  const local = watchPage(page, origin, NO_TOOLBAR);
  await page.goto(PUZZLE, { waitUntil: "networkidle" });

  // Op een preview-deploy telt de toolbar niet mee, ook niet met een 404; een host die er alleen op lijkt wel.
  expect(onPreview.problems()).toEqual(["andere herkomst: https://vercel.live.elders.invalid/y.gif"]);
  // Zonder uitzondering (lokaal, en op productie) telt elk verzoek naar een andere herkomst.
  expect(local.problems()).toEqual(
    expect.arrayContaining([
      "andere herkomst: https://vercel.live/x.gif",
      "status 404: https://vercel.live/x.gif",
      "andere herkomst: https://vercel.live.elders.invalid/y.gif",
    ]),
  );
});

test("UI-FONTS: de bewaking van de rooktest ziet een verzoek dat mislukt zonder antwoord, maar niet een verzoek dat wordt afgebroken omdat de pagina weggaat (V82)", async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? "").origin;
  // Een netwerkfout naar de eigen herkomst geeft geen antwoord, dus ook geen status van 400 of hoger.
  await page.route(`${origin}/mislukt.gif`, (route) => route.abort("failed"));
  await injectImages(page, origin, ["/mislukt.gif"]);
  const watch = watchPage(page, origin, NO_TOOLBAR);
  await page.goto(PUZZLE, { waitUntil: "networkidle" });
  expect(watch.problems()).toEqual([`verzoek mislukt (net::ERR_FAILED): ${origin}/mislukt.gif`]);

  // Een verzoek dat nog loopt als de speler naar een andere pagina gaat, breekt de browser af
  // (net::ERR_ABORTED). Dat is geen fout van de deploy.
  const leaving = await page.context().newPage();
  let started: () => void = () => {};
  const pending = new Promise<void>((resolve) => (started = resolve));
  await leaving.route(`${origin}/traag.gif`, () => started());
  await injectImages(leaving, origin, ["/traag.gif"]);
  const aborted: string[] = [];
  leaving.on("requestfailed", (request) => aborted.push(`${request.failure()?.errorText}: ${request.url()}`));
  const quiet = watchPage(leaving, origin, NO_TOOLBAR);
  await leaving.goto(PUZZLE, { waitUntil: "commit" });
  await pending;
  await leaving.goto("/", { waitUntil: "networkidle" });
  // Ook andere verzoeken die nog liepen (de pagina zelf, een module) kunnen zo worden afgebroken.
  expect(aborted).toContain(`net::ERR_ABORTED: ${origin}/traag.gif`);
  for (const failed of aborted) expect(failed).toMatch(/^net::ERR_ABORTED: /);
  expect(quiet.problems()).toEqual([]);
});

test("UI-FONTS: de bewaking van de rooktest negeert een mislukt verzoek van de Vercel Toolbar, alleen op een preview-deploy (V71, V82)", async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? "").origin;
  const preview = e2eTarget({ E2E_BASE_URL: `${origin}/`, VERCEL_AUTOMATION_BYPASS_SECRET: "verzonnen-geheim" });
  await page.route("https://vercel.live/**", (route) => route.abort("failed"));
  await injectImages(page, origin, ["https://vercel.live/x.gif"]);
  const onPreview = watchPage(page, origin, preview.isToolbarRequest);
  const local = watchPage(page, origin, NO_TOOLBAR);
  await page.goto(PUZZLE, { waitUntil: "networkidle" });

  expect(onPreview.problems()).toEqual([]);
  expect(local.problems()).toEqual(["andere herkomst: https://vercel.live/x.gif", "verzoek mislukt (net::ERR_FAILED): https://vercel.live/x.gif"]);
});
