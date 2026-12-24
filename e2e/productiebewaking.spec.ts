import { expect, test, type Page } from "./fixtures.js";
import { watchProductionPage } from "../e2e-productie/bewaking.js";

/*
 * De bewaking van de productiecontrole (e2e-productie/bewaking.ts; spec §7, rij
 * "Productiecontrole"; UI-FONTS, besluiten V71 en V83) kent geen uitzondering: op productie op
 * GitHub Pages bestaat geen Vercel Toolbar, dus elk verzoek naar een andere herkomst is een
 * fout, ook naar vercel.live. Ze meldt ook elk verzoek met een header van Vercel, want de
 * productiecontrole stuurt nooit een geheim mee (V69). Deze tests maken zulke fouten zelf, met
 * `page.route`, op de geteste site. Ze horen bij de volledige suite, niet bij de productiecontrole.
 */
const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

/** Andere herkomsten, ook vercel.live, antwoorden zonder netwerk met een plaatje (200). */
async function fakeOtherOrigins(page: Page): Promise<void> {
  await page.route("https://vercel.live/**", (route) => route.fulfill({ status: 200, contentType: "image/gif", body: GIF }));
  await page.route("https://elders.invalid/**", (route) => route.fulfill({ status: 200, contentType: "image/gif", body: GIF }));
}

/** Zet `images` als extra `<img>` in de HTML van de startpagina. */
async function injectImages(page: Page, url: string, images: string[]): Promise<void> {
  await page.route(url, async (route) => {
    const response = await route.fetch();
    const html = (await response.text()).replace("</body>", `${images.map((src) => `<img alt="" src="${src}">`).join("")}</body>`);
    await route.fulfill({ response, body: html });
  });
}

test("UI-FONTS: de bewaking van de productiecontrole ziet geen probleem op een gewone pagina", async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? "").origin;
  const watch = watchProductionPage(page, origin);
  await page.goto("/", { waitUntil: "networkidle" });
  expect(watch.problems()).toEqual([]);
});

test("UI-FONTS: de bewaking van de productiecontrole telt een verzoek naar de Vercel Toolbar als een verzoek naar een andere herkomst (V83)", async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? "").origin;
  await fakeOtherOrigins(page);
  await injectImages(page, new URL("/", origin).href, ["https://vercel.live/toolbar.gif", "https://elders.invalid/plaatje.gif"]);
  const watch = watchProductionPage(page, origin);
  await page.goto("/", { waitUntil: "networkidle" });
  expect(watch.problems()).toEqual(
    expect.arrayContaining(["andere herkomst: https://vercel.live/toolbar.gif", "andere herkomst: https://elders.invalid/plaatje.gif"]),
  );
});

test("UI-FONTS: de bewaking van de productiecontrole ziet een module die 404 geeft en een fout in de pagina", async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? "").origin;
  let module = "";
  await page.route(`${origin}/js/**`, async (route) => {
    if (module === "") {
      module = route.request().url();
      await route.fulfill({ status: 404, body: "niet gevonden" });
    } else await route.continue();
  });
  const watch = watchProductionPage(page, origin);
  await page.goto("/", { waitUntil: "networkidle" });
  expect(module).not.toBe("");
  expect(watch.problems()).toContain(`status 404: ${module}`);

  const broken = await page.context().newPage();
  let thrown = "";
  await broken.route(`${origin}/js/**`, async (route) => {
    if (thrown === "") {
      thrown = route.request().url();
      await route.fulfill({ status: 200, contentType: "text/javascript", body: 'throw new Error("kapot in de productiecontrole");' });
    } else await route.continue();
  });
  const brokenWatch = watchProductionPage(broken, origin);
  await broken.goto("/", { waitUntil: "networkidle" });
  expect(brokenWatch.problems()).toContain("pageerror: kapot in de productiecontrole");
});

test("ALG: de bewaking van de productiecontrole meldt een verzoek met een header van Vercel, zoals de bypass-header en de header die de Vercel Toolbar uitzet (V69, V83)", async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? "").origin;
  const watch = watchProductionPage(page, origin);
  await page.goto("/", { waitUntil: "networkidle" });
  expect(watch.problems()).toEqual([]);
  // De pagina zelf stuurt een verzoek met de headers; zo is er geen extra header op de hele context nodig.
  await page.evaluate(async () => {
    await fetch("/", { headers: { "x-vercel-protection-bypass": "verzonnen-geheim", "x-vercel-skip-toolbar": "1" } });
  });
  const problems = watch.problems();
  expect(problems.some((problem) => problem.startsWith("header x-vercel-protection-bypass: "))).toBe(true);
  expect(problems.some((problem) => problem.startsWith("header x-vercel-skip-toolbar: "))).toBe(true);
  // De melding noemt de naam van de header en het adres, nooit de waarde.
  expect(problems.join("\n")).not.toContain("verzonnen-geheim");
});
