import { expect, target, test } from "./fixtures.js";
import { testPuzzleUrl } from "./testpuzzels.js";

/*
 * De huisstijl van mock-up v0.1 met zelf gehoste fonts (spec UI-FONTS, besluiten V43 en V71;
 * story F8): de titel staat in de schreefletter Fraunces en de tekst in Inter, en de browser
 * haalt beide fonts van de eigen site.
 */

/** De fonts van de site (src/ui/fonts.ts), als pad op de site. */
const FONT_PATHS = ["/fonts/fraunces-latin.woff2", "/fonts/inter-latin.woff2"];

const PAGES: Array<[what: string, path: string, title: string]> = [
  ['de pagina van "feest-6x6"', testPuzzleUrl("feest-6x6"), ".puzzle-title"],
  ["de startpagina", "/", "h1"],
  ["de spelregelpagina", "/spelregels/", "h1"],
];

for (const [what, path, title] of PAGES) {
  test(`UI-FONTS: op ${what} staat de titel in het zelf gehoste schreeffont Fraunces en de tekst in Inter, en alle verzoeken gaan naar de eigen herkomst`, async ({
    page,
    baseURL,
  }) => {
    const origin = new URL(baseURL ?? "").origin;
    const fonts: string[] = [];
    const foreign: string[] = [];
    // Op een preview-deploy mag Vercel de Vercel Toolbar toevoegen: alleen de verzoeken van
    // de toolbar tellen daar niet mee (besluit V71). Lokaal geldt die uitzondering niet.
    page.on("request", (request) => {
      const url = request.url();
      if (URL.canParse(url) && new URL(url).origin === origin) {
        if (request.resourceType() === "font") fonts.push(new URL(url).pathname);
      } else if (!target.isToolbarRequest(url)) {
        foreign.push(url);
      }
    });

    await page.goto(path, { waitUntil: "networkidle" });
    const result = await page.evaluate(async (selector) => {
      await document.fonts.ready;
      const heading = document.querySelector(selector);
      const loaded: string[] = [];
      document.fonts.forEach((face) => {
        if (face.status === "loaded") loaded.push(face.family.replaceAll('"', ""));
      });
      return {
        title: heading === null ? "" : getComputedStyle(heading).fontFamily,
        body: getComputedStyle(document.body).fontFamily,
        loaded: loaded.sort(),
        fraunces: document.fonts.check('700 44px "Fraunces"'),
        inter: document.fonts.check('400 16px "Inter"'),
      };
    }, title);

    expect(result.title).toMatch(/^"?Fraunces"?,/);
    expect(result.body).toMatch(/^"?Inter"?,/);
    expect(result.loaded).toEqual(["Fraunces", "Inter"]);
    expect(result.fraunces).toBe(true);
    expect(result.inter).toBe(true);
    expect(fonts.sort()).toEqual(FONT_PATHS);
    expect(foreign).toEqual([]);
  });
}
