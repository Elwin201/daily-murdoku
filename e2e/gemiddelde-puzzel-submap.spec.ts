import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { createLocalServer } from "../src/local-server.js";
import { expect, test, type Page } from "./fixtures.js";
import { watchPage } from "./paginabewaking.js";

/*
 * De pagina gemiddeld/ onder een submap (story #147; spec UI-BUILD, UI-FONTS, UI-RULES, UI-DAILY;
 * besluiten V83 en V86). Productie staat op GitHub Pages onder /daily-murdoku/, dus gemiddeld/ is
 * er /daily-murdoku/gemiddeld/: één map dieper dan de startpagina. De test serveert de gebouwde
 * site in public/ zelf onder die submap en opent de pagina: elk bestand dat ze laadt, ook het
 * script, de stijl en de fonts, komt onder de submap vandaan met status 200, zonder fout in de
 * pagina, en de link naar de spelregels werkt. De statische controle van alle adressen staat in
 * src/site-relatief.test.ts; deze test bewijst dat de pagina in een browser ook werkt.
 */
const PUBLIC_DIR = fileURLToPath(new URL("../public/", import.meta.url));
const BASE = "/daily-murdoku/";
const MEDIUM = `${BASE}gemiddeld/`;
const SITE_NAME = "Daily Murdoku";

let site: Server;
let origin = "";

test.beforeAll(async () => {
  site = createLocalServer(PUBLIC_DIR, BASE);
  await new Promise<void>((done) => site.listen(0, "127.0.0.1", () => done()));
  origin = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  site.closeAllConnections();
  await new Promise<void>((done) => site.close(() => done()));
});

/** Een datum uit het venster op de pagina zelf, zodat de test niet van de dag van vandaag afhangt. */
async function windowDate(request: Page["request"]): Promise<string> {
  const html = await (await request.get(`${origin}${MEDIUM}`)).text();
  const data = /<script type="application\/json" id="daily-puzzles">([\s\S]*?)<\/script>/.exec(html)?.[1];
  const date = Object.keys(JSON.parse(data ?? "{}") as Record<string, unknown>)[1];
  if (date === undefined) throw new Error("gemiddeld/ heeft geen puzzels van de dag");
  return date;
}

/** Elk verzoek van de pagina onthouden, zodat te zien is waar het vandaan kwam. */
function recordRequests(page: Page): string[] {
  const urls: string[] = [];
  page.on("request", (request) => urls.push(request.url()));
  return urls;
}

async function expectRulesLinkWorks(page: Page): Promise<void> {
  const rules = page.getByRole("banner").getByRole("link", { name: "Spelregels", exact: true });
  await expect(rules).toHaveAttribute("href", "../spelregels/");
  await rules.click();
  await expect(page).toHaveURL(`${origin}${BASE}spelregels/`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Spelregels");
}

test("UI-BUILD: onder /daily-murdoku/ laadt gemiddeld/ met de puzzel van vandaag: elk bestand komt onder de submap vandaan met status 200, de fonts zijn geladen, er is geen fout in de pagina en de link naar de spelregels werkt (UI-FONTS, UI-RULES, UI-DAILY)", async ({ page }) => {
  const date = await windowDate(page.request);
  await page.clock.setFixedTime(new Date(`${date}T11:00:00Z`));
  const watch = watchPage(page, origin, () => false);
  const urls = recordRequests(page);
  const response = await page.goto(`${origin}${MEDIUM}`);
  expect(response?.status()).toBe(200);
  // De pagina is een speelscherm: de browsercode is geladen, dus het script, de modules en de stijl kwamen binnen.
  await expect(page.getByRole("button", { name: /^Rij \d+, kolom \d+,/ })).toHaveCount(36);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Puzzel van /);
  await expect(page).toHaveTitle(/ · Gemiddeld · Daily Murdoku$/);
  // De fonts van de pagina zijn echt geladen, vanaf ../fonts/ (UI-FONTS).
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((font) => font.status === "loaded").length;
  });
  expect(loaded).toBeGreaterThan(0);
  expect(urls.some((url) => url.endsWith(".woff2"))).toBe(true);
  expect(urls.some((url) => url.includes("/js/ui/daily.js"))).toBe(true);
  for (const url of urls) expect(new URL(url).pathname.startsWith(BASE), url).toBe(true);
  expect(watch.problems()).toEqual([]);

  await expectRulesLinkWorks(page);
  expect(watch.problems()).toEqual([]);
  for (const url of urls) expect(new URL(url).pathname.startsWith(BASE), url).toBe(true);
});

test("UI-BUILD: onder /daily-murdoku/ toont gemiddeld/ buiten het venster de kop, de melding en een werkende link naar de spelregels, zonder fout en zonder verzoek buiten de submap (UI-DAILY, UI-RULES)", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2100-01-01T12:00:00Z"));
  const watch = watchPage(page, origin, () => false);
  const urls = recordRequests(page);
  const response = await page.goto(`${origin}${MEDIUM}`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(SITE_NAME);
  await expect(page.getByText("Er is nog geen puzzel voor vandaag.", { exact: true })).toBeVisible();
  await expectRulesLinkWorks(page);
  expect(watch.problems()).toEqual([]);
  for (const url of urls) expect(new URL(url).pathname.startsWith(BASE), url).toBe(true);
});

test.describe("zonder JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("UI-BUILD: onder /daily-murdoku/ toont gemiddeld/ zonder JavaScript de melding en een werkende link naar de spelregels (UI-DAILY, UI-RULES)", async ({ page }) => {
    const watch = watchPage(page, origin, () => false);
    const response = await page.goto(`${origin}${MEDIUM}`);
    expect(response?.status()).toBe(200);
    await expect(page.getByText("Zet JavaScript aan om de puzzel te spelen.", { exact: true })).toBeVisible();
    await expectRulesLinkWorks(page);
    expect(watch.problems()).toEqual([]);
  });
});
